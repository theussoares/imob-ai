import { agora, type Estado, type Resultado } from '~~/layers/gestao/domain/acoes'
import { hojeDe } from '~~/layers/gestao/domain/acoes-locacao'
import { enviarComprovanteCliente, pedirSegundaVia } from '~~/layers/gestao/domain/acoes-cobranca-cliente'
import { cobrancaDe } from '~~/layers/gestao/domain/cobranca'
import { documentoServeAoPapel } from '~~/layers/gestao/domain/documentos'
import type { Locacao } from '~~/layers/gestao/domain/types'
import type { LocacaoInquilino } from '~~/shared/models/portal-gestao'
import { ehUuid, type LocacaoVersionada } from '~~/server/mappers/gestao-locacao'
import {
  confirmarVersao,
  criarDocumentoPendente,
  descartarEnviado,
  descartarPendente,
  listarPendentesDoAutor,
  obterDocumento,
  type DocumentoComCaminho,
} from '~~/server/repositories/gestao-documento.repository'
import { registrarEvento } from '~~/server/repositories/gestao-evento.repository'
import { buscarLocacao, gravarLocacao } from '~~/server/repositories/gestao-locacao.repository'
import {
  BUCKET_GESTAO_DOCS,
  VALIDADE_DOWNLOAD_SEGUNDOS,
  caminhoDoDocumento,
  caminhoPertenceAoTenant,
  inspecionarBytes,
  validarEnvio,
} from '~~/server/utils/gestao-documento-regras'
import { assertSubmitRateLimit } from '~~/server/utils/rate-limit'
import { exigirVinculo, MSG_LOCACAO_NAO_ENCONTRADA, recortarLocacao, type CtxPortal } from '~~/server/utils/portal-gestao'

/**
 * Boleto, documentos, comprovante e segunda via da Área do Cliente.
 *
 * É o único lugar em que o portal mexe no Storage e grava no gestão, e o client é a service_role: não há RLS
 * nem policy de bucket por baixo. Por isso TODA ação começa por `exigirVinculo` (tenant, cliente, locação e
 * papel) e o que vem do corpo é só o que o cliente QUER: o `documentoId` de um boleto ou de um comprovante
 * baixado sai da cobrança gravada, nunca do corpo, e o caminho do objeto é calculado aqui. Boleto,
 * comprovante e segunda via são do INQUILINO (o papel é fixo no código, não vem do pedido); só o documento
 * liberado pelo painel serve a qualquer papel, menos o laudo de vistoria ao fiador (`documentoServeAoPapel`).
 *
 * Alternativa descartada: assinar a URL com o token do cliente, como o portal antigo fazia com `portal-docs`.
 * As tabelas do gestão não têm policy de portal por decisão da 0065 e o bucket `gestao-docs` não tem policy
 * nenhuma (0061), então a segunda barreira não existe aqui; as conferências deste arquivo são a barreira,
 * `test/server/portal-acoes.test.ts` as exercita e `test/server/portal-payload-guardrail.test.ts` prende a
 * ordem (vínculo antes de assinar, subir ou gravar).
 */

type Corpo = Record<string, unknown>

/** Corpo que não é objeto vira `{}`: cada campo é conferido pela função que o usa. */
export const corpoDe = (v: unknown): Corpo => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Corpo) : {})

const MSG_FALHA = 'Não foi possível concluir agora. Tente de novo.'
const MSG_GRAVACAO = 'Não foi possível registrar agora. Tente de novo.'
const MAX_TENTATIVAS = 3

/** Boleto e comprovante: `cb-AAAA-MM`, que é como `abrirLocacao`/`gerarCobranca` nomeiam a cobrança. */
const ID_COBRANCA = /^cb-\d{4}-(0[1-9]|1[0-2])$/
/** `cc-N`: o domínio numera por posição e o teto é `MAX_COMPROVANTES_CLIENTE` (20). */
const ID_COMPROVANTE = /^cc-\d{1,3}$/

export const ehIdDeCobranca = (v: unknown): v is string => typeof v === 'string' && ID_COBRANCA.test(v)
export const ehIdDeComprovante = (v: unknown): v is string => typeof v === 'string' && ID_COMPROVANTE.test(v)
const ehIdDeDocumento = (v: unknown): v is string => typeof v === 'string' && ehUuid(v)

/** Mesma frase para tudo o que o cliente não pode ver (ver `MSG_LOCACAO_NAO_ENCONTRADA`). */
const naoEncontrada = () => createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
const recusa = (statusMessage: string, statusCode = 422) => createError({ statusCode, statusMessage })

/** Quem agiu, no histórico da locação e no registro de documento. O painel lê isto, então diz de onde veio. */
const nomeDoAtor = (ctx: CtxPortal) => `${ctx.nome} (Área do Cliente)`

/**
 * Casca de toda ida ao banco ou ao Storage. Os repositories lançam `createError({ message: error.message })`
 * ou o erro cru do PostgREST, e o portal é lido por quem não é da casa: nome de tabela, de constraint e de
 * bucket não podem chegar à resposta nem em `statusMessage` nem em `message`. O detalhe vai para o log.
 * Só envolve o que fala com o banco: as recusas deste arquivo (404, 422, 409) passam direto.
 */
async function doBanco<T>(operacao: string, ctx: CtxPortal, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    logError('portal.arquivos.falha', { tenant: ctx.tenant.id, operacao, reason: errMessage(e) })
    throw createError({ statusCode: 500, statusMessage: MSG_FALHA })
  }
}

/**
 * `exigirVinculo` no papel de inquilino, com a mesma casca: a leitura da locação dele passa por
 * `buscarLocacao`, cuja falha leva o texto do banco em `message`. O 404 de «não é seu» sobe intacto.
 */
async function comVinculo(ctx: CtxPortal, locacaoId: string, papel: unknown) {
  try {
    return await exigirVinculo(ctx, locacaoId, papel)
  } catch (e) {
    if ((e as { statusCode?: number }).statusCode === 404) throw e
    logError('portal.arquivos.vinculo', { tenant: ctx.tenant.id, reason: errMessage(e) })
    throw createError({ statusCode: 500, statusMessage: MSG_FALHA })
  }
}

const comoInquilino = (ctx: CtxPortal, locacaoId: string) => comVinculo(ctx, locacaoId, 'inquilino')

const estadoDe = (l: Locacao): Estado => ({ processos: [], documentos: [], locacoes: [l] })

/**
 * O documento existe, é desta locação e está entregável: confirmado, fora da lixeira, no tenant (a query já
 * filtra) e na categoria certa. `visivel` = liberado pelo painel e NÃO financeiro (`financeiro` nunca é
 * liberável: chega pela cobrança); `financeiro` = o arquivo do boleto ou do comprovante, que não tem chave
 * de visibilidade nenhuma, porque quem o aponta é a cobrança que o cliente já provou ser dele.
 */
async function documentoEntregavel(
  ctx: CtxPortal,
  locacaoId: string,
  docId: unknown,
  tipo: 'visivel' | 'financeiro',
): Promise<DocumentoComCaminho> {
  if (!ehIdDeDocumento(docId)) throw naoEncontrada()
  const achado = await doBanco('documento', ctx, () => obterDocumento(ctx.db, ctx.tenant.id, docId))
  const d = achado?.doc
  const serve =
    !!d &&
    d.alvoTipo === 'locacao' &&
    d.processoId === locacaoId &&
    d.estado !== 'pendente' &&
    !d.apagado &&
    (tipo === 'financeiro' ? d.categoria === 'financeiro' : d.categoria !== 'financeiro' && d.visivelCliente)
  if (!achado || !serve) throw naoEncontrada()
  return achado
}

/** URL assinada de `VALIDADE_DOWNLOAD_SEGUNDOS`. O caminho vem da linha e é conferido contra a pasta do tenant antes de assinar. */
async function assinar(ctx: CtxPortal, { doc, storagePath }: DocumentoComCaminho, acao: 'baixarBoleto' | 'baixarDocumento' | 'baixarComprovante'): Promise<{ url: string }> {
  if (!caminhoPertenceAoTenant(storagePath, ctx.tenant.id)) {
    logError('portal.arquivos.caminho_fora_do_tenant', { tenant: ctx.tenant.id, documentoId: doc.id })
    throw naoEncontrada()
  }
  // 30 por minuto por cliente, contados em `gestao_eventos` (os downloads gravam lá, logo abaixo). Conta também
  // as outras ações do mesmo cliente no minuto: é um teto de abuso, e as outras são raras. Falha da contagem
  // deixa passar (o helper registra o aviso).
  await assertSubmitRateLimit(ctx.db, {
    table: 'gestao_eventos',
    tenantId: ctx.tenant.id,
    column: 'ator_user_id',
    value: ctx.portalUserId,
    timeColumn: 'quando',
    windowMs: 60_000,
    max: 30,
    message: 'Muitos downloads em pouco tempo. Aguarde um minuto e tente de novo.',
  })
  const { data, error } = await doBanco('url_assinada', ctx, () =>
    ctx.db.storage.from(BUCKET_GESTAO_DOCS).createSignedUrl(storagePath!, VALIDADE_DOWNLOAD_SEGUNDOS, { download: doc.nome }),
  )
  if (error || !data) {
    logError('portal.arquivos.url_assinada', { tenant: ctx.tenant.id, documentoId: doc.id, reason: errMessage(error) })
    throw recusa('Não foi possível abrir o arquivo. Tente de novo.', 502)
  }
  await auditar(ctx, acao, doc.id, 'documento')
  return { url: data.signedUrl }
}

export async function urlDoBoleto(ctx: CtxPortal, locacaoId: string, cobrancaId: unknown): Promise<{ url: string }> {
  if (!ehIdDeCobranca(cobrancaId)) throw naoEncontrada()
  const { item } = await comoInquilino(ctx, locacaoId)
  const boleto = cobrancaDe(item.locacao, cobrancaId)?.boleto
  if (!boleto) throw naoEncontrada()
  return assinar(ctx, await documentoEntregavel(ctx, item.locacao.id, boleto.documentoId, 'financeiro'), 'baixarBoleto')
}

/**
 * O papel vem do pedido (a mesma pessoa pode ser inquilina e fiadora), mas só vale o que o vínculo no banco confirma.
 * O laudo de vistoria pedido pelo fiador é o mesmo 404 de documento inexistente, ANTES de assinar e de registrar o
 * download: a lista dele já não traz o laudo, mas o id pode ser adivinhado ou reaproveitado de outro papel, e uma
 * resposta diferente contaria ao fiador que o laudo existe.
 */
export async function urlDoDocumento(ctx: CtxPortal, locacaoId: string, papel: unknown, docId: unknown): Promise<{ url: string }> {
  if (!ehIdDeDocumento(docId)) throw naoEncontrada()
  const { vinculo, item } = await comVinculo(ctx, locacaoId, papel)
  const achado = await documentoEntregavel(ctx, item.locacao.id, docId, 'visivel')
  if (!documentoServeAoPapel(achado.doc.categoria, vinculo.papel)) throw naoEncontrada()
  return assinar(ctx, achado, 'baixarDocumento')
}

export async function urlDoComprovante(ctx: CtxPortal, locacaoId: string, cobrancaId: unknown, comprovanteId: unknown): Promise<{ url: string }> {
  if (!ehIdDeCobranca(cobrancaId) || !ehIdDeComprovante(comprovanteId)) throw naoEncontrada()
  const { item } = await comoInquilino(ctx, locacaoId)
  const comprovante = cobrancaDe(item.locacao, cobrancaId)?.comprovantesCliente?.find((x) => x.id === comprovanteId)
  if (!comprovante) throw naoEncontrada()
  return assinar(ctx, await documentoEntregavel(ctx, item.locacao.id, comprovante.documentoId, 'financeiro'), 'baixarComprovante')
}

/**
 * Aplica a regra do domínio exatamente como a gravação a aplicaria, sem gravar. Serve para recusar o
 * comprovante (cobrança paga, locação encerrada, já há um em conferência, valor ou data inválidos) ANTES de
 * emitir URL de upload e antes de confirmar o arquivo: a regra continua uma só, a do domínio, e o cliente
 * não sobe 15 MB para ouvir que a cobrança já estava paga. Alternativa descartada: repetir aqui as quatro
 * checagens, que divergiriam na primeira regra nova do domínio.
 */
function conferirComprovante(ctx: CtxPortal, l: Locacao, cobrancaId: string, d: { documentoId: string; nome: string; valor: unknown; data: unknown }): void {
  const quando = agora()
  const r = enviarComprovanteCliente(estadoDe(l), l.id, cobrancaId, { ...d, data: typeof d.data === 'string' ? d.data : '' }, { nome: nomeDoAtor(ctx) }, quando)
  if (!r.ok) throw recusa(r.erro)
}

/**
 * Um envio em andamento por cliente e locação. Pendente não aparece em lista nenhuma do painel e nada o
 * expurga, e cada `iniciarComprovante` abre uma URL de upload de até 15 MB: sem este descarte, quem chama o
 * passo 1 em laço (ou desiste no meio) encheria o bucket sem ninguém ver. Alternativa descartada: contar e
 * recusar com 429 acima de N, que travaria o cliente de boa-fé por lixo que ele não alcança. Só descarta o
 * que ESTE cliente iniciou (o pendente que o painel sobe é de outro autor) e nunca o confirmado.
 */
async function descartarEnviosAnteriores(ctx: CtxPortal, locacaoId: string): Promise<void> {
  const tenantId = ctx.tenant.id
  const ids = await doBanco('listar_pendentes', ctx, () => listarPendentesDoAutor(ctx.db, tenantId, locacaoId, nomeDoAtor(ctx)))
  for (const documentoId of ids) {
    await doBanco('descartar_anterior', ctx, async () => {
      // Linha primeiro, objeto só se a linha saiu (o envio pode ter sido confirmado no meio).
      if (!(await descartarPendente(ctx.db, tenantId, documentoId))) return
      const { error } = await ctx.db.storage.from(BUCKET_GESTAO_DOCS).remove([caminhoDoDocumento({ tenantId, alvoTipo: 'locacao', alvoId: locacaoId, documentoId, versao: 1 })])
      if (error) logError('portal.arquivos.remover_anterior', { tenant: tenantId, documentoId, reason: errMessage(error) })
    })
  }
}

/**
 * Passo 1 do envio: o cliente declara o arquivo, o servidor confere regra e formato, cria o documento
 * `pendente` (financeiro, nunca visível) e devolve a URL de upload. O cliente sobe direto ao Storage (o
 * limite de corpo da função é 4,5 MB) e chama `confirmarComprovante`.
 */
export async function iniciarComprovante(ctx: CtxPortal, locacaoId: string, b: Corpo): Promise<{ documentoId: string; uploadUrl: string; token: string }> {
  if (!ehIdDeCobranca(b.cobrancaId)) throw naoEncontrada()
  const { item } = await comoInquilino(ctx, locacaoId)
  const l = item.locacao
  if (!cobrancaDe(l, b.cobrancaId)) throw naoEncontrada()
  const envio = validarEnvio({ nome: b.nome, tamanho: b.tamanho, mime: b.mime })
  if (!envio.ok) throw recusa(envio.erro)
  // Valor e data só chegam no passo 2: aqui vale um valor qualquer válido, para a regra do domínio responder pelo resto.
  conferirComprovante(ctx, l, b.cobrancaId, { documentoId: 'pendente', nome: envio.nome, valor: 1, data: hojeDe(agora()) })

  const tenantId = ctx.tenant.id
  // O descarte abaixo cobre as LINHAS, não os objetos: cada URL de upload vale 2 h (o `createSignedUploadUrl`
  // desta versão do SDK não aceita `expiresIn`), então quem chama o passo 1 em laço e só depois sobe os
  // arquivos deixaria objetos de 15 MB sem linha e sem ninguém que os alcance. O teto é por janela e conta o
  // evento `iniciarComprovante` (não as linhas, que o descarte apaga), por cliente e locação. Expira sozinho,
  // então não trava o cliente de boa-fé que só tenta de novo.
  await assertSubmitRateLimit(ctx.db, {
    table: 'gestao_eventos',
    tenantId,
    column: 'ator_user_id',
    value: ctx.portalUserId,
    where: { acao: 'iniciarComprovante', alvo_id: l.id },
    timeColumn: 'quando',
    windowMs: 10 * 60_000,
    max: 5,
    message: 'Muitos envios iniciados em pouco tempo. Aguarde alguns minutos e tente de novo.',
  })
  await auditar(ctx, 'iniciarComprovante', l.id)
  await descartarEnviosAnteriores(ctx, l.id)
  const documentoId = await doBanco('criar_pendente', ctx, () =>
    criarDocumentoPendente(ctx.db, tenantId, {
      alvoTipo: 'locacao',
      alvoId: l.id,
      nome: envio.nome,
      categoria: 'financeiro',
      requisito: null,
      // Quem enviou vem da sessão, nunca do corpo; é também o que `confirmarComprovante` confere.
      enviadoPor: nomeDoAtor(ctx),
    }),
  )
  const caminho = caminhoDoDocumento({ tenantId, alvoTipo: 'locacao', alvoId: l.id, documentoId, versao: 1 })
  let url: { data: { signedUrl: string; token: string } | null; error: unknown }
  try {
    // Sem `upsert`: caminho já ocupado é erro, não sobrescrita silenciosa.
    url = await ctx.db.storage.from(BUCKET_GESTAO_DOCS).createSignedUploadUrl(caminho)
  } catch (e) {
    url = { data: null, error: e }
  }
  if (url.error || !url.data) {
    logError('portal.arquivos.upload_url', { tenant: tenantId, documentoId, reason: errMessage(url.error) })
    // Sem URL não há upload e a linha nunca seria confirmada: sai agora, em vez de ficar `pendente` para sempre.
    await descartarPendente(ctx.db, tenantId, documentoId).catch((e: unknown) => logError('portal.arquivos.descartar', { tenant: tenantId, documentoId, reason: errMessage(e) }))
    throw recusa('Não foi possível preparar o envio. Tente de novo.', 502)
  }
  return { documentoId, uploadUrl: url.data.signedUrl, token: url.data.token }
}

/**
 * Aplica `agir` à locação e grava com a mesma concorrência otimista do painel (`gravarLocacao`, `versao` no
 * where). Versão defasada: relê (`buscarLocacao`) e aplica a regra de novo sobre o que o painel gravou, em
 * vez de regravar o que o cliente leu, que apagaria a edição dele. `agir` devolvendo o MESMO estado (pedido
 * repetido) é sucesso sem escrita. A regra pode passar a recusar na releitura (cobrança quitada no meio): é 422.
 */
async function aplicarNaLocacao(
  ctx: CtxPortal,
  inicial: LocacaoVersionada,
  agir: (estado: Estado, quando: string) => Resultado,
): Promise<{ locacao: Locacao; gravou: boolean }> {
  let atual = inicial
  for (let tentativa = 0; tentativa < MAX_TENTATIVAS; tentativa++) {
    if (tentativa > 0) {
      const lida = await doBanco('reler_locacao', ctx, () => buscarLocacao(ctx.db, ctx.tenant.id, inicial.locacao.id))
      if (!lida) throw naoEncontrada()
      atual = lida
    }
    const estado = estadoDe(atual.locacao)
    const r = agir(estado, agora())
    if (!r.ok) throw recusa(r.erro)
    if (r.estado === estado) return { locacao: atual.locacao, gravou: false }
    const nova = r.estado.locacoes.find((x) => x.id === atual.locacao.id)!
    const versaoLida = atual.versao
    const g = await doBanco('gravar_locacao', ctx, () => gravarLocacao(ctx.db, ctx.tenant.id, nova, versaoLida))
    if (g === 'ok') return { locacao: nova, gravou: true }
  }
  throw recusa(MSG_GRAVACAO, 409)
}

/**
 * Como `auditar` do painel: a ação já valeu, então falhar o registro não pode virar erro (o cliente repetiria
 * o que já foi feito); fica o `logError`. Nos downloads o registro também É o contador do limite por minuto,
 * então é gravado ANTES de responder, e sem registro o limite deixa de contar (a falha fica no log).
 *
 * `ator_user_id` leva o id do cliente do portal (`portal_users`), não o de um membro do painel: a coluna não
 * tem FK, mas quem juntar com `tenant_members` atribuiria a ação à pessoa errada. O nome do ator termina em
 * «(Área do Cliente)» justamente para o histórico dizer de onde veio. Download grava `alvo_tipo = documento` e
 * o id do documento; as ações sobre a cobrança gravam a locação.
 */
async function auditar(ctx: CtxPortal, acao: string, alvoId: string, alvoTipo: 'locacao' | 'documento' = 'locacao'): Promise<void> {
  try {
    await registrarEvento(ctx.db, ctx.tenant.id, { atorUserId: ctx.portalUserId, atorNome: nomeDoAtor(ctx), acao, alvoTipo, alvoId })
  } catch (e) {
    logError('portal.arquivos.evento', { tenant: ctx.tenant.id, acao, alvoId, reason: errMessage(e) })
  }
}

/** Melhor esforço: a falha original é a que o cliente recebe, a desta limpeza vai para o log. */
async function compensarEnvio(ctx: CtxPortal, documentoId: string, caminho: string): Promise<void> {
  const tenantId = ctx.tenant.id
  try {
    // Linha primeiro: se ela não sai (banco fora, ou o painel já conferiu), o objeto fica, e nunca sobra um
    // documento visível ao painel sem arquivo.
    if (!(await descartarEnviado(ctx.db, tenantId, documentoId, nomeDoAtor(ctx)))) return
    const { error } = await ctx.db.storage.from(BUCKET_GESTAO_DOCS).remove([caminho])
    if (error) logError('portal.arquivos.compensar_objeto', { tenant: tenantId, documentoId, reason: errMessage(error) })
  } catch (e) {
    logError('portal.arquivos.compensar', { tenant: tenantId, documentoId, reason: errMessage(e) })
  }
}

/**
 * Passo 2: o arquivo chegou? Abre o objeto no caminho que O SERVIDOR calculou, confere o formato pelos
 * primeiros bytes e o tamanho real, confirma o documento e só então registra o comprovante `pendente` na
 * cobrança. Devolve a locação já no recorte do inquilino.
 *
 * Bytes que não batem: o objeto é apagado do bucket e a linha pendente descartada, porque sem linha apontando
 * para ele ninguém mais o alcançaria. Valor/data inválidos NÃO apagam nada: o envio fica de pé e o cliente
 * corrige o campo. Conflito ao confirmar o documento também não apaga (outra aba pode ter acabado de confirmar
 * o mesmo caminho).
 */
export async function confirmarComprovante(ctx: CtxPortal, locacaoId: string, b: Corpo): Promise<LocacaoInquilino> {
  if (!ehIdDeCobranca(b.cobrancaId) || !ehIdDeDocumento(b.documentoId)) throw naoEncontrada()
  const cobrancaId = b.cobrancaId
  const { item } = await comoInquilino(ctx, locacaoId)
  const l = item.locacao
  if (!cobrancaDe(l, cobrancaId)) throw naoEncontrada()

  const tenantId = ctx.tenant.id
  const achado = await doBanco('documento', ctx, () => obterDocumento(ctx.db, tenantId, b.documentoId as string))
  const doc = achado?.doc
  // Só o pendente que ESTE cliente iniciou nesta locação: sem isto, o id de um documento qualquer (o boleto,
  // o contrato, o pendente que o painel está subindo) viraria «comprovante» e o cliente o baixaria depois.
  if (!doc || doc.alvoTipo !== 'locacao' || doc.processoId !== l.id || doc.categoria !== 'financeiro' || doc.estado !== 'pendente' || doc.versoes !== 0 || doc.apagado || doc.enviadoPor !== nomeDoAtor(ctx)) {
    throw naoEncontrada()
  }

  const dados = { documentoId: doc.id, nome: doc.nome, valor: b.valor, data: b.data }
  conferirComprovante(ctx, l, cobrancaId, dados)

  const caminho = caminhoDoDocumento({ tenantId, alvoTipo: 'locacao', alvoId: l.id, documentoId: doc.id, versao: 1 })
  const bucket = ctx.db.storage.from(BUCKET_GESTAO_DOCS)
  const { data: blob, error } = await doBanco('baixar_objeto', ctx, () => bucket.download(caminho))
  if (error || !blob) throw recusa('O arquivo não chegou ao servidor. Envie de novo.')

  const veredito = inspecionarBytes(new Uint8Array(await blob.slice(0, 16).arrayBuffer()), blob.size)
  if (!veredito.ok) {
    await doBanco('remover_objeto', ctx, async () => {
      if (!(await descartarPendente(ctx.db, tenantId, doc.id))) return
      const { error: erroRemocao } = await bucket.remove([caminho])
      if (erroRemocao) logError('portal.arquivos.remover_invalido', { tenant: tenantId, documentoId: doc.id, reason: errMessage(erroRemocao) })
    })
    throw recusa(veredito.erro)
  }

  const r = await doBanco('confirmar_documento', ctx, () => confirmarVersao(ctx.db, tenantId, doc.id, 0, { tamanho: blob.size, mime: veredito.mime, storagePath: caminho }))
  if (r === 'conflito') throw recusa(MSG_GRAVACAO, 409)

  let locacao: Locacao
  try {
    ;({ locacao } = await aplicarNaLocacao(ctx, item, (estado, quando) =>
      enviarComprovanteCliente(estado, l.id, cobrancaId, dados as Parameters<typeof enviarComprovanteCliente>[3], { nome: nomeDoAtor(ctx) }, quando),
    ))
  } catch (e) {
    // O arquivo já foi confirmado e o comprovante não entrou (3 conflitos, cobrança quitada no meio, banco):
    // sem isto sobraria um documento financeiro `enviado` que nenhuma cobrança aponta e que o painel listaria.
    // Compensa apagando linha e objeto, e o cliente refaz pelo passo 1. Alternativa descartada: aceitar de
    // novo um `enviado` v1 que nenhum comprovante aponta («retomar»): o órfão ficaria visível ao painel até
    // alguém retomar, e o passo 2 passaria a aceitar arquivo já confirmado, sem repetir a conferência de bytes.
    await compensarEnvio(ctx, doc.id, caminho)
    throw e
  }
  await auditar(ctx, 'enviarComprovanteCliente', l.id)
  // O recorte do inquilino é o único que traz comprovantes; o papel é literal, então o cast só diz o que já é.
  return (await doBanco('recortar', ctx, () => recortarLocacao(ctx, locacao, 'inquilino'))) as LocacaoInquilino
}

/**
 * Pede a segunda via do boleto. Repetido, devolve o `pedidoEm` do primeiro pedido sem gravar nem auditar de
 * novo (o domínio devolve o mesmo estado). A mensagem é o pedido em si: nada de CPF, telefone ou e-mail do
 * cliente vai para o histórico, que o painel inteiro lê.
 */
export async function pedirSegundaViaPortal(ctx: CtxPortal, locacaoId: string, cobrancaId: unknown): Promise<{ pedidoEm: string }> {
  if (!ehIdDeCobranca(cobrancaId)) throw naoEncontrada()
  const { item } = await comoInquilino(ctx, locacaoId)
  const l = item.locacao
  if (!cobrancaDe(l, cobrancaId)) throw naoEncontrada()

  const { locacao, gravou } = await aplicarNaLocacao(ctx, item, (estado, quando) => pedirSegundaVia(estado, l.id, cobrancaId, { nome: nomeDoAtor(ctx) }, quando))
  if (gravou) await auditar(ctx, 'pedirSegundaVia', l.id)
  const pedidoEm = cobrancaDe(locacao, cobrancaId)?.segundaVia?.pedidoEm
  if (!pedidoEm) throw createError({ statusCode: 500, statusMessage: MSG_FALHA })
  return { pedidoEm }
}
