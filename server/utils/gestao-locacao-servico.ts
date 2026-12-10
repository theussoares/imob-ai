import { z } from 'zod'
import { abrirLocacao, abrirLocacaoVigente, type NovaLocacaoVigente } from '~~/layers/gestao/domain/acoes-locacao'
import { agora, type Estado } from '~~/layers/gestao/domain/acoes'
import { filtrarLocacoes } from '~~/layers/gestao/domain/filtro-locacao'
import { STATUS_LOCACAO } from '~~/layers/gestao/domain/locacao-status'
import { contarPorStatus, paginar, POR_PAGINA, totalDePaginas, type PaginaComContagens } from '~~/layers/gestao/domain/paginacao'
import { capacidades } from '~~/layers/gestao/domain/permissions'
import { listBrokerNames } from '~~/server/repositories/broker.repository'
import { avisosLocacao, hojeISO, type AvisoLocacao } from '~~/layers/gestao/domain/avisos-locacao'
import type { Documento, Locacao } from '~~/layers/gestao/domain/types'
import { ehIdDeLocacao, ehUuid, paraPerfil, pessoaSchema, type LocacaoCobrancas, type LocacaoSemValores, type LocacaoVersionada } from '~~/server/mappers/gestao-locacao'
import {
  buscarLocacao,
  contarLocacoesPorStatus,
  corretorDoTenant,
  gravarLocacao,
  imovelDoTenant,
  inserirLocacao,
  listarLocacoes,
  listarLocacoesPagina,
  listarTodasLocacoes,
  ultimoIdDoAno,
} from '~~/server/repositories/gestao-locacao.repository'
import { registrarEvento } from '~~/server/repositories/gestao-evento.repository'
import { listarDocumentosDoAlvo, obterDocumento } from '~~/server/repositories/gestao-documento.repository'
import { ACOES_LOCACAO, contratoEntrada, corpoAcaoSchema, garantiaEntrada, permitidoNaLocacao } from '~~/server/utils/gestao-locacao-acoes'
import { amarrar, executarAcao } from '~~/server/utils/gestao-acoes'
import { exigirPermissao, type ContextoGestao } from '~~/server/utils/gestao-auth'
import { agoraBrasil } from '~~/server/utils/gestao-tempo'
import { encargosDaConfig } from '~~/layers/gestao/domain/configuracoes'
import { lerSettings } from '~~/server/repositories/gestao-settings.repository'
import { avisarCliente } from '~~/server/utils/portal-avisos'

/**
 * Casos de uso de locação do gestão: o que os endpoints de `server/api/gestao/locacoes*`
 * chamam. Os endpoints ficam finos (ler corpo, devolver resposta) e a regra — escopo
 * do corretor, 404 sem vazar existência, 409 de versão, recorte de valores — mora
 * aqui, onde dá para testar sem subir o Nitro.
 *
 * `tenant_id` sai SEMPRE de `ctx.membro.tenantId` (CLAUDE.md, invariante 1): nenhum
 * caso de uso aceita tenant, perfil ou corretor vindos do corpo.
 */

const MSG_VERSAO = 'Esta locação foi alterada por outra pessoa. Recarregue.'

/**
 * O id da locação é o código `L-AAAA-NNNN` do domínio, não um uuid: não passa por
 * `idDeRota` (validate.ts). Mesmo contrato dele — 400 para id malformado, para o
 * texto nunca chegar ao banco sem forma conferida (varredura em `id-de-rota.test.ts`).
 */
export function idDeLocacao(valor: string | null | undefined): string {
  const id = (valor || '').trim()
  if (!ehIdDeLocacao(id)) throw createError({ statusCode: 400, statusMessage: 'ID da locação inválido.' })
  return id
}

export interface RespostaLocacao {
  locacao: Locacao | LocacaoSemValores | LocacaoCobrancas
  /** número a devolver em `versao` na próxima ação */
  versao: number
  avisos: AvisoLocacao[]
}

const naoEncontrada = () => createError({ statusCode: 404, statusMessage: 'Locação não encontrada.' })

const verValores = (ctx: ContextoGestao) => ctx.matriz.valores?.[ctx.membro.perfil] === 'sim'

/**
 * Corretor com `verTodos = proprio` só enxerga as suas. Devolve `undefined` (sem
 * filtro) só para quem vê todas; `null` = corretor sem vínculo, que não vê nenhuma.
 */
export function escopo(ctx: ContextoGestao): { corretorId?: string | null } {
  return ctx.matriz.verTodos?.[ctx.membro.perfil] === 'sim' ? {} : { corretorId: ctx.membro.brokerId }
}

/** Arquivadas são da tela «Arquivados», que o menu mostra a quem arquiva ou apaga documento. */
function veArquivadas(ctx: ContextoGestao): boolean {
  const m = ctx.matriz
  const p = ctx.membro.perfil
  return m.arquivar?.[p] === 'sim' || m.apagarDocs?.[p] === 'sim'
}

function resposta(ctx: ContextoGestao, { locacao, versao }: LocacaoVersionada): RespostaLocacao {
  // «Hoje» é o do servidor em Brasília: o cliente não escolhe a data dos avisos.
  const avisos = avisosLocacao(locacao, hojeISO(agoraBrasil()))
  const c = capacidades(ctx.matriz, { perfil: ctx.membro.perfil, nome: ctx.membro.nome, corretorId: ctx.membro.brokerId }, locacao)
  return { locacao: paraPerfil(locacao, verValores(ctx), c.verFinanceiro, c.cobrancasAluguel), versao, avisos }
}

export async function listar(ctx: ContextoGestao, arquivadas: boolean): Promise<RespostaLocacao[]> {
  if (arquivadas && !veArquivadas(ctx)) throw createError({ statusCode: 403, statusMessage: 'Sem permissão para ver os arquivados.' })
  const itens = await listarLocacoes(ctx.db, ctx.membro.tenantId, { arquivadas, ...escopo(ctx) })
  return itens.map((i) => resposta(ctx, i))
}

export interface FiltroPaginaLocacoes {
  arquivadas: boolean
  pagina: number
  q: string
  /** Vazio = todos. Já validado pelo endpoint contra `STATUS_LOCACAO`. */
  status: string
}

export type PaginaLocacoes = PaginaComContagens<RespostaLocacao> & { truncado: boolean }

/**
 * Mesma estratégia de `listarVendasPaginaDoMembro`: banco pagina sem busca; com busca, a `filtrarLocacoes` da
 * tela casa o texto. `contagens` (abas por status) segue o mesmo escopo (tenant, arquivadas, corretor) e a
 * busca, mas não o status escolhido.
 */
export async function listarPagina(ctx: ContextoGestao, filtro: FiltroPaginaLocacoes): Promise<PaginaLocacoes> {
  if (filtro.arquivadas && !veArquivadas(ctx)) throw createError({ statusCode: 403, statusMessage: 'Sem permissão para ver os arquivados.' })
  const tenantId = ctx.membro.tenantId
  const escopoBase = { arquivadas: filtro.arquivadas, ...escopo(ctx) }

  if (!filtro.q.trim()) {
    const [{ locacoes, total }, contagens] = await Promise.all([
      listarLocacoesPagina(ctx.db, tenantId, { ...escopoBase, ...(filtro.status ? { status: filtro.status } : {}) }, filtro.pagina, POR_PAGINA),
      contarLocacoesPorStatus(ctx.db, tenantId, escopoBase, STATUS_LOCACAO),
    ])
    return { itens: locacoes.map((i) => resposta(ctx, i)), total, pagina: filtro.pagina, porPagina: POR_PAGINA, paginas: totalDePaginas(total), truncado: false, contagens }
  }

  // Com busca o status fica fora do banco: as abas contam todos os status entre as linhas que casam o texto.
  const [{ locacoes, truncado }, corretores] = await Promise.all([listarTodasLocacoes(ctx.db, tenantId, escopoBase), listBrokerNames(ctx.db, tenantId)])
  const casadas = filtrarLocacoes(locacoes.map((i) => i.locacao), { q: filtro.q, status: '' }, corretores)
  const achadas = new Set(casadas.filter((l) => !filtro.status || l.status === filtro.status).map((l) => l.id))
  const pag = paginar(locacoes.filter((i) => achadas.has(i.locacao.id)), filtro.pagina)
  return { ...pag, itens: pag.itens.map((i) => resposta(ctx, i)), truncado, contagens: contarPorStatus(casadas, STATUS_LOCACAO) }
}

export async function ler(ctx: ContextoGestao, id: string): Promise<RespostaLocacao> {
  if (!ehIdDeLocacao(id)) throw naoEncontrada()
  const item = await buscarLocacao(ctx.db, ctx.membro.tenantId, id, escopo(ctx))
  // Arquivada some para quem não vê arquivados, igual à lista: ainda é 404, não 403.
  if (!item || (item.locacao.arquivado && !veArquivadas(ctx))) throw naoEncontrada()
  return resposta(ctx, item)
}

const aberturaSchema = z.object({
  locador: z.string().max(200),
  locatario: z.string().max(200),
  imovelId: z.string().max(80),
  imovel: z.string().max(300),
  /** Ignorado para corretor: ele só abre locação em seu nome. */
  corretorId: z.string().max(80).optional(),
})

function corpoInvalido(erro: z.ZodError): never {
  // Só mensagem NOSSA (`custom`) sobe para a tela; a do próprio Zod («Invalid input: expected number…») é inglês
  // e técnica: virava o erro que o usuário via no modal de pagamento.
  const i = erro.issues[0]
  throw createError({ statusCode: 422, statusMessage: i?.code === 'custom' && i.message ? i.message : 'Dados inválidos. Confira os campos e tente de novo.' })
}

const MAX_TENTATIVAS_NUMERO = 3

const veTodosCorretores = (ctx: ContextoGestao): boolean => ctx.matriz.verTodos?.[ctx.membro.perfil] === 'sim'

/**
 * Corretor e imóvel vêm do corpo e viram vínculo com outras tabelas: as duas portas de abertura
 * (`abrir` e `abrirVigente`) passam por aqui para a regra de «só do meu tenant» não divergir.
 */
async function resolverCorretorEImovel(ctx: ContextoGestao, d: { corretorId?: string; imovelId: string }): Promise<string> {
  const tenantId = ctx.membro.tenantId
  let corretorId: string
  // Pela matriz, como a venda (`verTodos`): o Dono pode restringir Recepção/Jurídico a «os meus»,
  // e checar o nome do perfil deixaria essa pessoa abrir locação em nome de outro corretor.
  if (!veTodosCorretores(ctx)) {
    if (!ctx.membro.brokerId) throw createError({ statusCode: 403, statusMessage: 'Seu usuário não está ligado a um corretor.' })
    corretorId = ctx.membro.brokerId
  } else {
    if (!d.corretorId || !ehUuid(d.corretorId) || !(await corretorDoTenant(ctx.db, tenantId, d.corretorId))) {
      throw createError({ statusCode: 422, statusMessage: 'Escolha um corretor desta imobiliária.' })
    }
    corretorId = d.corretorId
  }
  if (!ehUuid(d.imovelId) || !(await imovelDoTenant(ctx.db, tenantId, d.imovelId))) {
    throw createError({ statusCode: 422, statusMessage: 'Escolha um imóvel desta imobiliária.' })
  }
  return corretorId
}

/** Numera (`L-AAAA-NNNN`), insere e audita; outro request com o mesmo número gera nova tentativa. */
async function numerarEInserir(ctx: ContextoGestao, acao: string, criar: (estado: Estado) => ReturnType<typeof abrirLocacao>): Promise<RespostaLocacao> {
  const tenantId = ctx.membro.tenantId
  const ano = new Date().getFullYear() // o mesmo ano que `proximoIdLocacao` usa por padrão
  for (let i = 0; i < MAX_TENTATIVAS_NUMERO; i++) {
    const ultimo = await ultimoIdDoAno(ctx.db, tenantId, ano)
    // `proximoIdLocacao` olha só os ids: um esqueleto com o último basta para numerar.
    const estado: Estado = { processos: [], documentos: [], locacoes: ultimo ? [{ id: ultimo } as Locacao] : [] }
    const r = criar(estado)
    if (!r.ok) throw createError({ statusCode: 422, statusMessage: r.erro })
    const nova = r.estado.locacoes[0]!
    if ((await inserirLocacao(ctx.db, tenantId, nova)) === 'ok') {
      await auditar(ctx, acao, nova.id)
      return resposta(ctx, { locacao: nova, versao: 1 })
    }
  }
  throw createError({ statusCode: 409, statusMessage: 'Outra locação foi aberta ao mesmo tempo. Tente de novo.' })
}

export async function abrir(ctx: ContextoGestao, corpo: unknown): Promise<RespostaLocacao> {
  exigirPermissao(ctx, 'criar')
  const parsed = aberturaSchema.safeParse(corpo)
  if (!parsed.success) corpoInvalido(parsed.error)
  const d = parsed.data
  const corretorId = await resolverCorretorEImovel(ctx, d)
  const ator = { nome: ctx.membro.nome }
  // Quem não tem `valores` abre com o contrato em rascunho: o que preencher passa pela análise.
  return numerarEInserir(ctx, 'abrirLocacao', (estado) =>
    abrirLocacao(estado, { locador: d.locador, locatario: d.locatario, imovelId: d.imovelId, imovel: d.imovel, corretorId, comAnaliseFin: !verValores(ctx) }, ator, agora()))
}

const vigenteSchema = z.object({
  locador: pessoaSchema,
  locatario: pessoaSchema,
  imovelId: z.string().max(80),
  imovel: z.string().max(300),
  /** Ignorado para quem não vê todos os corretores. */
  corretorId: z.string().max(80).optional(),
  contrato: contratoEntrada,
  garantia: garantiaEntrada.optional(),
})

/**
 * Cadastra contrato que já estava em vigor. Exige `criar` E `valores`: o contrato nasce Ativa, sem passar
 * pela análise financeira (`abrirLocacaoVigente` não cria `analiseFin`), então quem só preenche o financeiro
 * «livre» não pode usar esta porta para pular a conferência de valor e taxa.
 */
export async function abrirVigente(ctx: ContextoGestao, corpo: unknown): Promise<RespostaLocacao> {
  exigirPermissao(ctx, 'criar')
  exigirPermissao(ctx, 'valores')
  const parsed = vigenteSchema.safeParse(corpo)
  if (!parsed.success) corpoInvalido(parsed.error)
  const d = parsed.data
  const corretorId = await resolverCorretorEImovel(ctx, d)
  const ator = { nome: ctx.membro.nome }
  // Os números do contrato entram `unknown` (frase certa vinda do domínio) e são validados por `abrirLocacaoVigente`.
  const nova = { locador: d.locador, locatario: d.locatario, imovelId: d.imovelId, imovel: d.imovel, corretorId, contrato: d.contrato, ...(d.garantia && { garantia: d.garantia }) } as NovaLocacaoVigente
  return numerarEInserir(ctx, 'abrirLocacaoVigente', (estado) => abrirLocacaoVigente(estado, nova, ator, agora()))
}

/**
 * `gestao_eventos` é append-only e a auditoria da tela lê `hist`: se o evento falhar
 * DEPOIS de a locação já estar gravada, devolver 500 faria o cliente repetir uma ação
 * que já valeu (e tomar 409). Registra o erro e segue; o `hist` do agregado guarda a ação.
 */
async function auditar(ctx: ContextoGestao, acao: string, alvoId: string): Promise<void> {
  try {
    await registrarEvento(ctx.db, ctx.membro.tenantId, {
      atorUserId: ctx.membro.userId,
      atorNome: ctx.membro.nome,
      acao,
      alvoTipo: 'locacao',
      alvoId,
    })
  } catch (e) {
    logError('gestao.locacao.evento', { acao, alvoId, erro: errMessage(e) })
  }
}

/** Mesmo agregado que `executarAcao` carrega, grava e devolve: a locação mais o que a regra lê. */
interface Agregado {
  id: string
  versao: number
  locacao: Locacao
  documentos: Documento[]
}

export async function agir(ctx: ContextoGestao, id: string, corpo: unknown): Promise<RespostaLocacao> {
  if (!ehIdDeLocacao(id)) throw naoEncontrada()
  const c = corpoAcaoSchema.safeParse(corpo)
  if (!c.success) corpoInvalido(c.error)
  const def = ACOES_LOCACAO[c.data.acao]
  // `in` olharia o protótipo: `__proto__`/`constructor` viriam como ação.
  if (!def || !Object.hasOwn(ACOES_LOCACAO, c.data.acao)) throw createError({ statusCode: 422, statusMessage: 'Ação desconhecida.' })
  const d = def.schema.safeParse(c.data.dados ?? {})
  if (!d.success) corpoInvalido(d.error)
  let dados: unknown = d.data

  // 403 só pela matriz, antes de tocar no banco: não depende de a locação existir,
  // então não revela nada. O `proprio` (precisa da locação) é conferido ao carregar.
  const chaves = def.permissao(dados)
  const { matriz, membro } = ctx
  if (!chaves.some((k) => (matriz[k]?.[membro.perfil] ?? 'nao') !== 'nao')) {
    throw createError({ statusCode: 403, statusMessage: 'Você não tem permissão para esta ação.' })
  }

  const tenantId = membro.tenantId
  let versaoLida = 0
  let antes: Locacao | undefined
  // Multa e juros em vigor só pesam ao dar baixa (registrar pagamento, aceitar comprovante do cliente: valor atualizado na data): nas outras ações a leitura seria à toa.
  const encargos = c.data.acao === 'registrarPagamento' || c.data.acao === 'aceitarComprovanteCliente' ? encargosDaConfig((await lerSettings(ctx.db, tenantId)).config) : undefined

  const novo = await executarAcao<Agregado>({
    carregar: async () => {
      const item = await buscarLocacao(ctx.db, tenantId, id, escopo(ctx))
      if (!item || (item.locacao.arquivado && !veArquivadas(ctx))) return null
      const pode = def.permitido
        ? def.permitido(capacidades(matriz, { perfil: membro.perfil, nome: membro.nome, corretorId: membro.brokerId }, item.locacao), dados)
        : permitidoNaLocacao(matriz, membro.perfil, membro.brokerId, chaves, item.locacao)
      if (!pode) {
        throw createError({ statusCode: 403, statusMessage: 'Você não tem permissão para esta ação.' })
      }
      // Depois da permissão (como na venda): o 409 diria a quem não pode agir que a locação existe e mudou.
      if (item.versao !== c.data.versao) throw createError({ statusCode: 409, statusMessage: MSG_VERSAO })
      if (def.documento) dados = await comNomeDoDocumento(ctx, id, dados as { documentoId: string })
      if (def.tocaVinculos) dados = await validarVinculos(ctx, dados as Vinculos, item.locacao)
      versaoLida = item.versao
      antes = item.locacao
      // Os documentos só pesam em «concluir etapa» (checklist): nas outras ações a leitura seria à toa.
      const documentos = c.data.acao === 'concluirEtapaLocacao' ? await listarDocumentosDoAlvo(ctx.db, tenantId, { tipo: 'locacao', id }) : []
      return { id, versao: item.versao, locacao: item.locacao, documentos }
    },
    paraEstado: (a) => ({ processos: [], documentos: a.documentos, locacoes: [a.locacao], ...(encargos && { encargos }) }),
    doEstado: (e, antes) => ({ ...antes, locacao: e.locacoes.find((l) => l.id === antes.id)! }),
    gravar: (n, versaoAnterior) => gravarLocacao(ctx.db, tenantId, n.locacao, versaoAnterior, { semMovimento: def.semMovimento }),
    // Ator e data vêm do servidor, amarrados aqui: `executarAcao` chama a ação com ator e data vazios
    // (como na venda). Sem o `amarrar`, o histórico da locação saía sem «quem» e sem «quando» — achado
    // no teste de navegador, que o teste de API não via por não ler o `hist`.
    acao: amarrar((estado, ator, quando) => def.fn(estado, id, dados, ator, quando), { nome: membro.nome }, agora()),
  })

  await auditar(ctx, c.data.acao, id)
  // Depois de gravar e fora de qualquer nova tentativa: o e-mail não pode sair de uma gravação que não valeu.
  // `avisarCliente` não lança (falha vai ao log), então a resposta da ação não depende do provedor.
  if (antes) await avisarCliente(ctx, c.data.acao, antes, novo.locacao, dados)
  // O agregado devolvido é o estado novo; a versão gravada é a lida + 1 (é o que o `update` escreve).
  return resposta(ctx, { locacao: novo.locacao, versao: versaoLida + 1 })
}

/**
 * Boleto: o `documentoId` do corpo tem de ser um arquivo financeiro confirmado desta locação, no tenant,
 * fora da lixeira. Sem a checagem, um id de outra locação (ou de outra imobiliária) colaria o arquivo
 * alheio na cobrança e o cliente baixaria um documento que não é dele. O `nome` gravado é o do banco.
 */
async function comNomeDoDocumento<D extends { documentoId: string }>(ctx: ContextoGestao, locacaoId: string, d: D): Promise<D & { nome: string }> {
  const achado = await obterDocumento(ctx.db, ctx.membro.tenantId, d.documentoId)
  const doc = achado?.doc
  if (!doc || doc.alvoTipo !== 'locacao' || doc.processoId !== locacaoId || doc.categoria !== 'financeiro' || doc.estado === 'pendente' || doc.apagado) {
    throw createError({ statusCode: 422, statusMessage: 'Envie o arquivo do boleto antes de anexar.' })
  }
  return { ...d, nome: doc.nome }
}

interface Vinculos {
  corretorId: string
  imovelId: string
}

/**
 * `corretorId` e `imovelId` vêm do corpo e viram vínculo com outras tabelas: sem
 * esta checagem, um usuário aponta a locação para o corretor ou o imóvel de OUTRA
 * imobiliária (invariante 1). Só confere o que mudou, para não reprovar uma locação
 * antiga cujo imóvel já saiu do catálogo. Corretor não reatribui: o campo é travado
 * na tela (`corretor-travado`) e aqui o servidor faz valer.
 */
async function validarVinculos(ctx: ContextoGestao, d: Vinculos, atual: Locacao): Promise<Vinculos> {
  const tenantId = ctx.membro.tenantId
  const out = { ...d }
  if (!veTodosCorretores(ctx)) out.corretorId = atual.corretorId
  else if (d.corretorId !== atual.corretorId && !(ehUuid(d.corretorId) && (await corretorDoTenant(ctx.db, tenantId, d.corretorId)))) {
    throw createError({ statusCode: 422, statusMessage: 'Escolha um corretor desta imobiliária.' })
  }
  if (d.imovelId !== atual.imovelId && !(ehUuid(d.imovelId) && (await imovelDoTenant(ctx.db, tenantId, d.imovelId)))) {
    throw createError({ statusCode: 422, statusMessage: 'Escolha um imóvel desta imobiliária.' })
  }
  return out
}
