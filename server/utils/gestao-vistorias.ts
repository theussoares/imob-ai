import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { agora as agoraTexto } from '~~/layers/gestao/domain/acoes'
import { marcarVistoriaPublicada } from '~~/layers/gestao/domain/acoes-locacao'
import { locacaoFinal } from '~~/layers/gestao/domain/locacao-status'
import type { AdendoVistoria, CorrecaoItem, LaudoVistoria, Locacao, OcorrenciaVistoria, VistoriaModulo } from '~~/layers/gestao/domain/types'
import { estadoEfetivo, podeGravarLaudo, transicionar, type AcaoVistoria, type AtorVistoria } from '~~/layers/gestao/domain/vistoria-estados'
import { erroNasCorrecoes, laudoVigente, type LaudoVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import {
  laudoDaNovaVistoria,
  MSG_ORIGEM_NAO_CONTESTADA,
  MSG_VINCULADA_EM_ANDAMENTO,
  regraDaNovaVistoria,
  rotuloTipoVistoria as rotuloTipo,
  ENTRADA_VALIDA,
  VISTORIA_EM_CAMPO as EDITAVEIS,
} from '~~/layers/gestao/domain/vistoria-criacao'
import {
  permissoesNaVistoria,
  type OcorrenciaDaGestao,
  type ResumoVistoria,
  type VistoriaDaGestao,
  type VistoriaDoVistoriador,
} from '~~/layers/gestao/domain/vistoria-respostas'
import { ehIdDeLocacao, ehUuid } from '~~/server/mappers/gestao-locacao'
import type { VistoriaVersionada } from '~~/server/mappers/gestao-vistoria'
import { correcaoSchema, laudoSchema, MAX_ADENDOS } from '~~/server/mappers/gestao-vistoria'
import { registrarEvento as auditarNoPainel } from '~~/server/repositories/gestao-evento.repository'
import { buscarLocacao, buscarLocacoesPorIds, gravarLocacao } from '~~/server/repositories/gestao-locacao.repository'
import { buscarRegistroMembro, listarMembros } from '~~/server/repositories/gestao-member.repository'
import { listarClientesPorIds, listarVinculosDaLocacao } from '~~/server/repositories/gestao-portal-vinculo.repository'
import {
  buscarOcorrencia,
  buscarVistoria,
  gravarLaudoDaVistoria,
  inserirVistoria,
  listarEventos,
  listarMidiasDasOcorrencias,
  listarOcorrencias,
  listarVistorias,
  marcarOcorrenciaVista,
  registrarEvento,
  transicionarComEvento,
} from '~~/server/repositories/gestao-vistoria.repository'
import { obterDocumento } from '~~/server/repositories/gestao-documento.repository'
import type { ContextoGestao } from '~~/server/utils/gestao-auth'
import { escopo } from '~~/server/utils/gestao-locacao-servico'
import { vistoriasAtiva } from '~~/server/utils/entitlement'
import { avisarPublicacao } from '~~/server/utils/vistoria-avisos'

/**
 * Casos de uso do módulo de vistorias no `/gestao` (spec 2026-12-02). Os endpoints de
 * `server/api/gestao/vistorias*` só leem o corpo e chamam daqui.
 *
 * Duas visões, e a fronteira entre elas é a ameaça principal do módulo:
 * - **gestão** (`vistorias = sim` na matriz): todas as vistorias das locações que o membro enxerga;
 * - **atribuído** (qualquer outro, na prática o vistoriador): só as com `vistoriador_member_id = ele`, e a
 *   resposta leva endereço, tipo, código e laudo — nunca as partes, valores ou contrato. O vistoriador pode ser
 *   terceiro contratado; um campo a mais aqui é dado pessoal do inquilino na mão de quem não assinou nada.
 *
 * `tenant_id` sai de `ctx.membro.tenantId` e o ator de `ctx.membro` (invariante 1): nada do corpo.
 */

export type CtxVistorias = ContextoGestao

/**
 * Flag `vistorias`, conferida pelo endpoint logo depois de `requireGestaoMember(event)` (o guardrail da
 * 0059 exige essa chamada literal em todo endpoint do gestão; por isso não há um `contextoVistorias(event)`
 * que a esconda). Sem a flag, 404 como rota que não existe: recurso novo vai à produção desligado (develop e
 * produção dividem o banco), e 403 diria que o módulo existe.
 */
export async function exigirModuloVistorias(ctx: ContextoGestao): Promise<CtxVistorias> {
  if (!(await vistoriasAtiva(ctx.membro.tenantId))) throw createError({ statusCode: 404, statusMessage: 'Página não encontrada.' })
  return ctx
}

const MSG_NAO_ENCONTRADA = 'Vistoria não encontrada.'
const MSG_PUBLICADA = 'Vistoria publicada não pode ser editada.'
const MSG_VERSAO = 'Esta vistoria foi alterada em outro lugar. Recarregue.'
const MSG_SEM_GESTAO = 'Você não tem permissão para revisar vistorias.'
const MSG_INQUILINO = 'O inquilino precisa ativar a Área do Cliente antes da publicação.'
const MSG_VISTORIADOR = 'Escolha um vistoriador desta imobiliária.'
const MSG_ESTADO = 'Esta ação não vale para a vistoria no estado atual.'

// `EDITAVEIS` (de `vistoria-criacao`): estados em que o laudo ainda é rascunho de alguém. Fora deles o laudo é
// prova e só muda por adendo.

const naoEncontrada = () => createError({ statusCode: 404, statusMessage: MSG_NAO_ENCONTRADA })
const MSG_LOCACAO_FECHADA = 'A locação desta vistoria está encerrada ou arquivada.'
const erro = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })
const definitiva = (statusCode: number, statusMessage: string, motivo: 'publicada' | 'locacao_encerrada' | 'sem_direito') =>
  createError({ statusCode, statusMessage, data: { motivo } })
const locacaoFechada = (l: Locacao) => locacaoFinal(l.status) || l.arquivado

/** `vistoriador` fica de fora mesmo com a chave: `valorFixo` já trava em `nao`, isto é a segunda tranca. */
export const gereVistorias = (ctx: CtxVistorias) => ctx.membro.perfil !== 'vistoriador' && ctx.matriz.vistorias?.[ctx.membro.perfil] === 'sim'

function ator(ctx: CtxVistorias): AtorVistoria {
  return {
    tipo: 'membro',
    id: ctx.membro.id,
    podeGerir: gereVistorias(ctx),
    podePublicarDireto: ctx.matriz.publicarVistoria?.[ctx.membro.perfil] === 'sim',
  }
}

const atorEvento = (ctx: CtxVistorias) => ({ tipo: 'membro' as const, id: ctx.membro.id, nome: ctx.membro.nome })

function corpoInvalido(e: z.ZodError): never {
  throw createError({ statusCode: 422, statusMessage: e.issues[0]?.message ?? 'Dados inválidos.' })
}

// ---- Respostas ---------------------------------------------------------------
// Os tipos moram em `layers/gestao/domain/vistoria-respostas.ts`, que a tela também importa.

export type { ResumoVistoria, VistoriaDaGestao, VistoriaDoVistoriador } from '~~/layers/gestao/domain/vistoria-respostas'

// ---- Leitura -----------------------------------------------------------------

/**
 * A vistoria, se esta sessão a enxerga. Gestão: a locação precisa estar no escopo do membro (corretor com
 * `verTodos = proprio` e a chave ligada não vê vistoria de locação alheia). Atribuído: só a dele. Fora disso,
 * 404 igual a id inexistente, para não confirmar que a vistoria existe.
 */
export async function carregarVistoriaDaSessao(ctx: CtxVistorias, id: string): Promise<VistoriaVersionada & { locacao: Locacao }> {
  const t = ctx.membro.tenantId
  const achada = await buscarVistoria(ctx.db, t, id)
  if (!achada) throw naoEncontrada()
  const atribuida = achada.vistoria.vistoriadorId === ctx.membro.id
  if (!gereVistorias(ctx) && !atribuida) throw naoEncontrada()
  // O escopo de corretor recorta a visão de gestão, não o trabalho atribuído: a recepção «só os meus» que se
  // atribuiu uma vistoria de locação alheia não pode ficar sem abri-la.
  const loc = await buscarLocacao(ctx.db, t, achada.vistoria.locacaoId, gereVistorias(ctx) && !atribuida ? escopo(ctx) : {})
  if (!loc) throw naoEncontrada()
  return { ...achada, locacao: loc.locacao }
}

/**
 * Quem já teve a vistoria: criada para ele, ou reatribuída a partir dele. É quem merece o 403 `sem_direito` em
 * vez do 404: a fila do aparelho dele só retém (e oferece «Baixar») o que volta com motivo, e um 404 seco seria
 * tentado de novo para sempre. Para quem nunca a teve, o 404 continua, para não confirmar que ela existe.
 */
export async function foiVistoriador(ctx: CtxVistorias, v: VistoriaModulo): Promise<boolean> {
  const eu = ctx.membro.id
  const eventos = await listarEventos(ctx.db, ctx.membro.tenantId, v.id)
  return eventos.some((e) => (e.tipo === 'criada' && e.dados.vistoriadorId === eu) || (e.tipo === 'reatribuida' && e.dados.de === eu))
}

async function entradaVigenteDe(ctx: CtxVistorias, v: VistoriaModulo): Promise<LaudoVigente | undefined> {
  if (v.tipo !== 'saida' || !v.entradaId) return undefined
  const e = await buscarVistoria(ctx.db, ctx.membro.tenantId, v.entradaId)
  return e ? laudoVigente(e.vistoria.laudo, e.vistoria.adendos) : undefined
}

async function nomesDosMembros(ctx: CtxVistorias): Promise<Map<string, string>> {
  const membros = await listarMembros(ctx.db, ctx.membro.tenantId, Date.now())
  return new Map(membros.map((x) => [x.id, x.nome]))
}

async function paraSessao(ctx: CtxVistorias, c: VistoriaVersionada & { locacao: Locacao }): Promise<VistoriaDoVistoriador | VistoriaDaGestao> {
  const v = c.vistoria
  const agora = new Date()
  // O ciclo com o estado EFETIVO: publicada de prazo vencido já não oferece nada, como na ação.
  const permissoes = permissoesNaVistoria({ ...v, estado: estadoEfetivo(v, agora) }, ator(ctx), agora, locacaoFechada(c.locacao))
  const base: VistoriaDoVistoriador = {
    id: v.id,
    tipo: v.tipo,
    estado: estadoEfetivo(v, agora),
    locacaoId: v.locacaoId,
    imovel: { endereco: c.locacao.imovel },
    laudo: v.laudo,
    versao: c.versao,
    ...permissoes,
  }
  const entrada = await entradaVigenteDe(ctx, v)
  if (entrada) base.entradaVigente = entrada
  const eventos = await listarEventos(ctx.db, ctx.membro.tenantId, v.id)
  if (!gereVistorias(ctx)) {
    // Só o motivo da última devolução: os outros eventos trazem nomes e o que o inquilino respondeu.
    if (v.estado === 'devolvida') {
      const motivo = eventos.filter((e) => e.tipo === 'devolvida').at(-1)?.dados.motivo
      if (typeof motivo === 'string') base.motivoDevolucao = motivo
    }
    return base
  }
  const nomes = await nomesDosMembros(ctx)
  // A saída lista os relatos da locação como referência (spec, «Saída»). Só aqui, no ramo da gestão.
  const ocorrencias =
    v.tipo === 'saida'
      ? { ocorrencias: (await ocorrenciasParaGestao(ctx, await listarOcorrencias(ctx.db, ctx.membro.tenantId, { locacaoId: v.locacaoId }), nomes)).reverse() }
      : {}
  return {
    ...base,
    ...ocorrencias,
    origemId: v.origemId,
    entradaId: v.entradaId,
    vinculadaId: (await vinculadaEmCurso(ctx, v))?.id ?? null,
    vistoriadorId: v.vistoriadorId,
    vistoriadorNome: v.vistoriadorId ? (nomes.get(v.vistoriadorId) ?? null) : null,
    publicadaEm: v.publicadaEm,
    emailEnviadoEm: v.emailEnviadoEm,
    prazoAte: v.prazoAte,
    adendos: v.adendos,
    criadaEm: v.criadaEm,
    eventos,
  }
}

/**
 * A nova vistoria vinculada a esta que ainda não foi substituída por outra. Uma consulta a mais na resposta da
 * gestão (as vistorias da locação, poucas): guardar o id na original seria uma segunda escrita na criação, e a
 * original poderia ficar apontando para uma vinculada que nunca chegou a ser gravada.
 */
async function vinculadaEmCurso(ctx: CtxVistorias, v: VistoriaModulo): Promise<VistoriaModulo | null> {
  const daLocacao = await listarVistorias(ctx.db, ctx.membro.tenantId, { locacaoId: v.locacaoId })
  return daLocacao.map((x) => x.vistoria).find((x) => x.origemId === v.id && x.estado !== 'substituida') ?? null
}

export async function obterParaSessao(ctx: CtxVistorias, id: string): Promise<VistoriaDoVistoriador | VistoriaDaGestao> {
  const c = await carregarVistoriaDaSessao(ctx, id)
  // Publicada não volta a «publicar»: se a marca na locação falhou na hora (conflito duas vezes, banco fora),
  // é aqui que ela se refaz, na próxima vez que a gestão abrir. Só preenche a marca AUSENTE — uma que já
  // aponta para outra vistoria foi decisão de alguém e não é sobrescrita por leitura.
  const ref = c.vistoria.tipo === 'entrada' ? c.locacao.vistoriaEntradaPublicada : c.locacao.vistoriaSaidaPublicada
  if (gereVistorias(ctx) && !ref && ENTRADA_VALIDA.includes(c.vistoria.estado) && c.vistoria.publicadaEm) await marcarNaLocacao(ctx, c.vistoria)
  return paraSessao(ctx, c)
}

const ESTADOS = ['rascunho', 'em_revisao', 'devolvida', 'publicada', 'aceita', 'contestada', 'aprovada_por_decurso', 'substituida'] as const
const filtroSchema = z.object({
  estado: z.enum(ESTADOS).optional(),
  locacaoId: z.string().refine(ehIdDeLocacao, 'Locação inválida.').optional(),
})

export async function listarParaSessao(ctx: CtxVistorias, filtro: unknown): Promise<ResumoVistoria[]> {
  const f = filtroSchema.safeParse(filtro ?? {})
  if (!f.success) corpoInvalido(f.error)
  const t = ctx.membro.tenantId
  const gestao = gereVistorias(ctx)
  // O recorte do atribuído vai ao banco (`vistoriador_member_id = ele`), não a um filtro depois da leitura.
  const achadas = await listarVistorias(ctx.db, t, { ...f.data, ...(gestao ? {} : { vistoriadorId: ctx.membro.id }) })
  if (!achadas.length) return []
  const locacoes = new Map((await buscarLocacoesPorIds(ctx.db, t, [...new Set(achadas.map((a) => a.vistoria.locacaoId))])).map((l) => [l.locacao.id, l.locacao]))
  const corretor = gestao ? escopo(ctx).corretorId : undefined
  const nomes = gestao ? await nomesDosMembros(ctx) : new Map<string, string>()
  const agora = new Date()
  return achadas.flatMap(({ vistoria: v, versao }) => {
    const l = locacoes.get(v.locacaoId)
    if (!l) return []
    if (corretor !== undefined && l.corretorId !== corretor && v.vistoriadorId !== ctx.membro.id) return []
    const r: ResumoVistoria = { id: v.id, tipo: v.tipo, estado: estadoEfetivo(v, agora), locacaoId: v.locacaoId, imovel: { endereco: l.imovel }, versao }
    if (!gestao) return [r]
    return [{
      ...r,
      vistoriadorId: v.vistoriadorId,
      vistoriadorNome: v.vistoriadorId ? (nomes.get(v.vistoriadorId) ?? null) : null,
      publicadaEm: v.publicadaEm,
      prazoAte: v.prazoAte,
      criadaEm: v.criadaEm,
    }]
  })
}

/** Quem pode receber uma vistoria: perfil vistoriador ou quem gere o módulo («ou a si mesmo», spec). */
function podeSerVistoriador(ctx: CtxVistorias, perfil: string): boolean {
  return perfil === 'vistoriador' || (perfil !== 'vistoriador' && ctx.matriz.vistorias?.[perfil as keyof typeof ctx.matriz.vistorias] === 'sim')
}

/** Opções do seletor de vistoriador. Só id, nome e perfil: a lista de membros carrega e-mail. */
export async function listarVistoriadores(ctx: CtxVistorias): Promise<{ id: string; nome: string; perfil: string }[]> {
  if (!gereVistorias(ctx)) throw erro(403, MSG_SEM_GESTAO)
  const membros = await listarMembros(ctx.db, ctx.membro.tenantId, Date.now())
  // Convite pendente ou expirado fica de fora: a vistoria pararia na mão de quem ainda não tem conta.
  return membros.filter((x) => x.status === 'ativo' && podeSerVistoriador(ctx, x.perfil)).map((x) => ({ id: x.id, nome: x.nome, perfil: x.perfil }))
}

async function exigirVistoriador(ctx: CtxVistorias, id: string): Promise<void> {
  if (!ehUuid(id)) throw erro(422, MSG_VISTORIADOR)
  const r = await buscarRegistroMembro(ctx.db, ctx.membro.tenantId, id)
  if (!r || !r.userId || !podeSerVistoriador(ctx, r.perfil)) throw erro(422, MSG_VISTORIADOR)
}

// ---- Escrita -----------------------------------------------------------------

/**
 * Auditoria do painel (`gestao_eventos`, alvo locação), além do evento da vistoria. Como em
 * `gestao-locacao-servico`, falhar aqui depois de gravar não devolve erro: a pessoa repetiria uma ação
 * que já valeu. A lacuna fica no log.
 */
async function auditar(ctx: CtxVistorias, acao: string, locacaoId: string): Promise<void> {
  try {
    await auditarNoPainel(ctx.db, ctx.membro.tenantId, { atorUserId: ctx.membro.userId, atorNome: ctx.membro.nome, acao, alvoTipo: 'locacao', alvoId: locacaoId })
  } catch (e) {
    logError('gestao.vistoria.auditoria', { acao, locacaoId, erro: errMessage(e) })
  }
}

/**
 * Evento da vistoria que não acompanha mudança de estado (a criação). Mesma regra da auditoria: depois de gravada
 * a vistoria, falha vai ao log. Evento que acompanha estado vai junto, em `transicionarComEvento`.
 */
async function evento(ctx: CtxVistorias, v: VistoriaModulo, tipo: string, dados: Record<string, unknown> = {}): Promise<void> {
  try {
    await registrarEvento(ctx.db, ctx.membro.tenantId, { vistoriaId: v.id, locacaoId: v.locacaoId, tipo, ator: atorEvento(ctx), dados })
  } catch (e) {
    logError('gestao.vistoria.evento', { tipo, vistoria: v.id, erro: errMessage(e) })
  }
}

const criarSchema = z.object({
  locacaoId: z.string().refine(ehIdDeLocacao, 'Locação inválida.'),
  tipo: z.enum(['entrada', 'saida']),
  vistoriadorId: z.string(),
  // Sem `.uuid()`: id malformado é «origem não encontrada» (404), como o de outra locação, em vez de um 422 que
  // separaria «não existe» de «existe e não é sua».
  origemId: z.string().max(64).optional(),
})

export async function criarVistoria(ctx: CtxVistorias, corpo: unknown): Promise<VistoriaDoVistoriador | VistoriaDaGestao> {
  // 403 pela matriz antes do banco: não depende de a locação existir, então não revela nada.
  if (!gereVistorias(ctx)) throw erro(403, MSG_SEM_GESTAO)
  const c = criarSchema.safeParse(corpo)
  if (!c.success) corpoInvalido(c.error)
  const { locacaoId, tipo, vistoriadorId, origemId } = c.data
  const t = ctx.membro.tenantId
  const loc = await buscarLocacao(ctx.db, t, locacaoId, escopo(ctx))
  if (!loc || loc.locacao.arquivado) throw createError({ statusCode: 404, statusMessage: 'Locação não encontrada.' })
  if (locacaoFinal(loc.locacao.status)) throw erro(409, 'Esta locação está encerrada e só aceita consulta.')
  if (tipo === 'saida' && !loc.locacao.concluidas[6]) throw erro(422, 'A vistoria de saída só vale depois do contrato.')
  await exigirVistoriador(ctx, vistoriadorId)
  // A lista é desta locação e deste tenant: a origem procurada só nela é o escopo da vinculada. Uma por tipo, a
  // exceção da vinculada e a espera pela entrada moram em `regraDaNovaVistoria`, que o demo usa também.
  const daLocacao = (await listarVistorias(ctx.db, t, { locacaoId })).map((x) => x.vistoria)
  const regra = regraDaNovaVistoria(daLocacao, { tipo, origemId })
  if (!regra.ok) throw erro(regra.status, regra.erro)
  const { origem, entrada } = regra
  const laudo = laudoDaNovaVistoria(origem, entrada, randomUUID)
  const nova: VistoriaModulo = {
    id: randomUUID(),
    locacaoId,
    tipo,
    estado: 'rascunho',
    vistoriadorId,
    publicadaEm: null,
    emailEnviadoEm: null,
    prazoAte: null,
    origemId: origem?.id ?? null,
    // A vinculada herda a entrada da original: a saída refeita é comparada com a mesma entrada.
    entradaId: origem ? origem.entradaId : (entrada?.id ?? null),
    laudo,
    adendos: [],
    criadaEm: new Date().toISOString(),
  }
  const gravada = await inserirVistoria(ctx.db, t, nova, ctx.membro.id)
  await evento(ctx, nova, 'criada', origem ? { tipo, vistoriadorId, origemId: origem.id } : { tipo, vistoriadorId })
  await auditar(ctx, origem ? `Criou nova vistoria ${rotuloTipo(tipo)} vinculada à contestada` : `Criou a vistoria ${rotuloTipo(tipo)}`, locacaoId)
  return paraSessao(ctx, { ...gravada, locacao: loc.locacao })
}

export async function gravarLaudo(ctx: CtxVistorias, id: string, laudo: unknown, versao: unknown): Promise<VistoriaDoVistoriador | VistoriaDaGestao> {
  const l = laudoSchema.safeParse(laudo)
  if (!l.success) corpoInvalido(l.error)
  if (typeof versao !== 'number' || !Number.isInteger(versao)) throw erro(422, 'Versão inválida.')
  const c = await carregarVistoriaDaSessao(ctx, id).catch(async (e: unknown) => {
    // A leitura dá 404 a quem não enxerga a vistoria, e o vistoriador reatribuído é um deles. O laudo dele
    // ainda está na fila do aparelho: aqui ele recebe o mesmo `sem_direito` das mídias. Conferir antes da
    // leitura foi descartado: pagaria a busca de eventos em todo PUT, e não só no caminho do 404.
    if ((e as { statusCode?: number })?.statusCode === 404 && !gereVistorias(ctx)) {
      const achada = await buscarVistoria(ctx.db, ctx.membro.tenantId, id)
      if (achada && (await foiVistoriador(ctx, achada.vistoria))) throw definitiva(403, 'Esta vistoria não está mais com você.', 'sem_direito')
    }
    throw e
  })
  const v = c.vistoria
  // Antes do «escritor certo»: publicada ninguém escreve, e a mensagem precisa dizer isso, não «sem permissão».
  // `data.motivo` é para a fila do aparelho (mesma convenção das mídias): recusa que não muda com reenvio.
  // Sem ele a fila trataria todo 409 como conflito de versão e ofereceria «manter a minha», que voltaria ao
  // mesmo 409. O de versão fica SEM motivo de propósito: esse é o conflito que o vistoriador resolve.
  if (!EDITAVEIS.includes(v.estado)) throw definitiva(409, MSG_PUBLICADA, 'publicada')
  if (locacaoFechada(c.locacao)) throw definitiva(409, MSG_LOCACAO_FECHADA, 'locacao_encerrada')
  if (!podeGravarLaudo(v, ator(ctx))) throw definitiva(403, 'Você não pode editar o laudo nesta etapa da vistoria.', 'sem_direito')
  if (c.versao !== versao) throw erro(409, MSG_VERSAO)
  const nova = { ...v, laudo: l.data as LaudoVistoria }
  if ((await gravarLaudoDaVistoria(ctx.db, ctx.membro.tenantId, v.id, nova.laudo, versao)) === 'conflito') throw erro(409, MSG_VERSAO)
  return paraSessao(ctx, { vistoria: nova, versao: versao + 1, locacao: c.locacao })
}

const acaoSchema = z.object({
  acao: z.string(),
  versao: z.number().int(),
  dados: z.unknown().optional(),
})

/** Ações do gestão. */
const DADOS: Record<string, z.ZodTypeAny> = {
  enviarRevisao: z.object({}).passthrough(),
  reenviarEmail: z.object({}).passthrough(),
  devolver: z.object({ motivo: z.string().trim().min(1, 'Diga o que precisa ser refeito.').max(1000) }),
  publicar: z.object({}).passthrough(),
  reatribuir: z.object({ vistoriadorId: z.string() }),
  publicarAdendo: z.object({ correcoes: z.array(correcaoSchema).max(200) }),
  registrarContestacao: z.object({
    recebidaEm: z.string().datetime({ offset: true, message: 'Informe quando a contestação foi recebida.' }),
    meio: z.enum(['presencial', 'escrito', 'email', 'outro'], { message: 'Informe como a contestação chegou.' }),
    itens: z
      .array(
        z.object({
          itemId: z.string().min(1).max(64),
          texto: z.string().trim().min(1, 'Descreva o que foi contestado em cada item.').max(2000, 'Texto acima de 2000 caracteres.'),
        }),
      )
      .min(1, 'Escolha ao menos um item contestado.')
      .max(200),
    // O papel ou o e-mail do inquilino, digitalizado nos documentos da locação. Opcional: a entrega no balcão pode
    // não deixar papel, e exigir um faria a imobiliária desistir de lançar.
    documentoId: z.string().uuid('Documento inválido.').optional(),
  }),
}

const TIPO_EVENTO: Record<string, string> = {
  enviarRevisao: 'enviada_revisao',
  devolver: 'devolvida',
  publicar: 'publicada',
  reatribuir: 'reatribuida',
  publicarAdendo: 'adendo_publicado',
  // O mesmo evento da contestação pela Área do Cliente: a tela de revisão, o adendo e a vinculada leem `contestada`
  // e não precisam saber por onde ela chegou. O ator (membro) e `recebidaEm` dizem isso a quem lê o histórico.
  registrarContestacao: 'contestada',
}

/** Até 5 minutos à frente do relógio do servidor: o do navegador pode estar adiantado. */
const FOLGA_RELOGIO_MS = 5 * 60 * 1000

/**
 * Itens, data e documento da contestação lançada pela gestão. O documento precisa ser DESTA locação e estar
 * enviado: o id de um documento de outra locação viraria prova de uma contestação que não é dela.
 */
async function conferirContestacaoExterna(ctx: CtxVistorias, v: VistoriaModulo, dados: Record<string, unknown>): Promise<Date> {
  const recebidaEm = new Date(dados.recebidaEm as string)
  if (v.publicadaEm && recebidaEm.getTime() < new Date(v.publicadaEm).getTime()) throw erro(422, 'A contestação não pode ser anterior à publicação do laudo.')
  const itens = dados.itens as { itemId: string }[]
  if (new Set(itens.map((i) => i.itemId)).size !== itens.length) throw erro(422, 'Cada item aparece uma vez só na contestação.')
  const doLaudo = new Set(laudoVigente(v.laudo, v.adendos).ambientes.flatMap((a) => a.itens.map((i) => i.id)))
  if (itens.some((i) => !doLaudo.has(i.itemId))) throw erro(422, 'Um dos itens não está no laudo.')
  if (dados.documentoId) {
    const d = await obterDocumento(ctx.db, ctx.membro.tenantId, dados.documentoId as string)
    if (!d || d.doc.alvoTipo !== 'locacao' || d.doc.processoId !== v.locacaoId || d.doc.estado === 'pendente' || d.doc.apagado) {
      throw erro(422, 'O documento escolhido não está nos documentos desta locação.')
    }
  }
  return recebidaEm
}

/**
 * Publicar exige o inquilino com a Área do Cliente ativa: é por ela que ele recebe o laudo e conta o prazo de
 * ciência. Publicar sem isso abriria um prazo que ninguém consegue cumprir, e o decurso viraria aceite falso.
 */
async function exigirInquilinoAtivo(ctx: CtxVistorias, locacaoId: string): Promise<void> {
  const t = ctx.membro.tenantId
  const ids = (await listarVinculosDaLocacao(ctx.db, t, locacaoId)).filter((x) => x.papel === 'inquilino').map((x) => x.portalUserId)
  const clientes = await listarClientesPorIds(ctx.db, t, ids)
  if (!clientes.some((x) => x.active && x.hasLoggedIn)) throw erro(409, MSG_INQUILINO)
}

/**
 * A locação passa a apontar para a vistoria publicada (etapa 6 e encerramento). A vistoria já está gravada
 * quando isto roda; um conflito de versão aqui é quem edita a locação no escritório ao mesmo tempo, então
 * tenta uma segunda vez com a linha relida. Se ainda falhar (ou o banco der erro), não desfaz a publicação
 * nem devolve 500 — o inquilino já pode ter recebido, e repetir daria 409: fica no log e `obterParaSessao`
 * refaz a marca quando a gestão abrir a vistoria.
 */
async function marcarNaLocacao(ctx: CtxVistorias, v: VistoriaModulo): Promise<void> {
  try {
    await tentarMarcar(ctx, v)
  } catch (e) {
    logError('gestao.vistoria.locacao_nao_marcada', { vistoria: v.id, erro: errMessage(e) })
  }
}

async function tentarMarcar(ctx: CtxVistorias, v: VistoriaModulo): Promise<void> {
  const t = ctx.membro.tenantId
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const loc = await buscarLocacao(ctx.db, t, v.locacaoId)
    if (!loc) break
    const r = marcarVistoriaPublicada(
      { processos: [], documentos: [], locacoes: [loc.locacao] },
      v.locacaoId,
      { tipo: v.tipo, vistoriaId: v.id, publicadaEm: v.publicadaEm! },
      { nome: ctx.membro.nome },
      agoraTexto(),
    )
    if (!r.ok) {
      logError('gestao.vistoria.locacao_nao_marcada', { vistoria: v.id, erro: r.erro })
      return
    }
    const nova = r.estado.locacoes.find((x) => x.id === v.locacaoId)!
    if ((await gravarLocacao(ctx.db, t, nova, loc.versao)) === 'ok') return
  }
  logError('gestao.vistoria.locacao_nao_marcada', { vistoria: v.id, erro: 'conflito de versão' })
}

export async function agirNaVistoria(ctx: CtxVistorias, id: string, corpo: unknown): Promise<VistoriaDoVistoriador | VistoriaDaGestao> {
  const c = acaoSchema.safeParse(corpo)
  if (!c.success) corpoInvalido(c.error)
  const nome = c.data.acao
  // `in` olharia o protótipo: `__proto__` viraria ação.
  if (!Object.hasOwn(DADOS, nome)) throw erro(422, 'Ação desconhecida.')
  const d = DADOS[nome]!.safeParse(c.data.dados ?? {})
  if (!d.success) corpoInvalido(d.error)
  const dados = d.data as Record<string, unknown>
  if (nome === 'reatribuir' && !gereVistorias(ctx)) throw erro(403, MSG_SEM_GESTAO)

  const atual = await carregarVistoriaDaSessao(ctx, id)
  const v = atual.vistoria
  // Depois do 404: só quem enxerga a vistoria fica sabendo do estado da locação. Publicar sobre contrato
  // encerrado abriria prazo de ciência para um inquilino que já saiu.
  if (locacaoFechada(atual.locacao)) throw erro(409, MSG_LOCACAO_FECHADA)
  const agora = new Date()
  if (nome === 'reenviarEmail') return reenviarEmail(ctx, atual, c.data.versao, agora)
  let nova: VistoriaModulo
  let dadosEvento: Record<string, unknown> = {}
  let origem: VersionadaComTransicao | null = null
  if (nome === 'reatribuir') {
    if (!EDITAVEIS.includes(v.estado)) throw erro(409, MSG_ESTADO)
    if (atual.versao !== c.data.versao) throw erro(409, MSG_VERSAO)
    await exigirVistoriador(ctx, dados.vistoriadorId as string)
    nova = { ...v, vistoriadorId: dados.vistoriadorId as string }
    dadosEvento = { de: v.vistoriadorId, para: nova.vistoriadorId }
  } else {
    // Permissão e estado antes da versão e do inquilino: quem não pode agir não descobre mais nada. A contestação
    // lançada pela gestão é julgada no instante em que foi RECEBIDA (`registrarContestacao`, na máquina de estados).
    const quando = nome === 'registrarContestacao' ? new Date(dados.recebidaEm as string) : agora
    // A data no futuro antes da máquina: julgada por ela, viraria «fora do prazo», que é falso e confunde.
    // Não revela nada a quem não pode agir: só compara com o relógio.
    if (quando.getTime() > agora.getTime() + FOLGA_RELOGIO_MS) throw erro(422, 'A data de recebimento não pode estar no futuro.')
    const r = transicionar(v, nome as AcaoVistoria, ator(ctx), quando)
    if (!r.ok) throw erro(r.status, r.erro)
    if (atual.versao !== c.data.versao) throw erro(409, MSG_VERSAO)
    if (nome === 'publicarAdendo') {
      // Com a vinculada em campo, o adendo corrigiria um laudo que a nova vai substituir ao ser publicada, e o
      // inquilino tomaria ciência de uma correção que dura até a outra sair. A gestão escolhe uma das respostas.
      if (await vinculadaEmCurso(ctx, v)) throw erro(409, MSG_VINCULADA_EM_ANDAMENTO)
      const correcoes = dados.correcoes as CorrecaoItem[]
      const problema = erroNasCorrecoes(v.laudo, correcoes)
      if (problema) throw erro(422, problema)
      // O mapper recusaria o 51º na gravação, e a recusa chegaria como 500.
      if (v.adendos.length >= MAX_ADENDOS) throw erro(409, 'Esta vistoria chegou ao limite de adendos. Faça uma nova vistoria vinculada.')
    }
    // O adendo reabre o prazo de ciência, com a mesma exigência da publicação: sem inquilino com acesso ativo, o
    // prazo novo correria para quem não consegue ler a correção.
    if (nome === 'publicar' && v.origemId) origem = await origemAindaContestada(ctx, v)
    if (nome === 'publicar' || nome === 'publicarAdendo') await exigirInquilinoAtivo(ctx, v.locacaoId)
    nova = { ...v, ...r.ciclo }
    if (nome === 'devolver') dadosEvento = { motivo: dados.motivo }
    if (nome === 'registrarContestacao') {
      const recebidaEm = await conferirContestacaoExterna(ctx, v, dados)
      const itens = (dados.itens as { itemId: string; texto: string }[]).map((i) => ({ itemId: i.itemId, texto: i.texto, midiaIds: [] }))
      dadosEvento = { itens, meio: dados.meio, recebidaEm: recebidaEm.toISOString(), ...(dados.documentoId ? { documentoId: dados.documentoId } : {}) }
    }
    if (nome === 'publicarAdendo') {
      // À parte do laudo, que fica como foi publicado: o vigente é original + adendos (`laudoVigente`). O número
      // segue o maior gravado, e não o tamanho da lista, para um adendo malformado descartado não repetir número.
      const adendo: AdendoVistoria = {
        id: randomUUID(),
        numero: Math.max(0, ...v.adendos.map((a) => a.numero)) + 1,
        publicadoEm: agora.toISOString(),
        correcoes: dados.correcoes as CorrecaoItem[],
      }
      nova = { ...nova, adendos: [...v.adendos, adendo] }
      // Só o número: as correções moram na coluna `adendos`, e o evento é a prova de quem publicou e quando.
      dadosEvento = { numero: adendo.numero }
    }
  }
  const gravou = await transicionarComEvento(ctx.db, ctx.membro.tenantId, {
    id: v.id,
    versaoEsperada: atual.versao,
    ciclo: cicloDe(nova),
    ...(nome === 'publicarAdendo' ? { adendos: nova.adendos } : {}),
    evento: { tipo: TIPO_EVENTO[nome]!, ator: atorEvento(ctx), dados: dadosEvento },
  })
  if (gravou === 'conflito') throw erro(409, MSG_VERSAO)
  const rotulo: Record<string, string> = {
    enviarRevisao: `Enviou a vistoria ${rotuloTipo(v.tipo)} para revisão`,
    devolver: `Devolveu a vistoria ${rotuloTipo(v.tipo)} ao vistoriador`,
    publicar: `Publicou a vistoria ${rotuloTipo(v.tipo)}`,
    reatribuir: `Reatribuiu a vistoria ${rotuloTipo(v.tipo)}`,
    publicarAdendo: `Publicou o adendo ${String(dadosEvento.numero)} da vistoria ${rotuloTipo(v.tipo)}`,
    registrarContestacao: `Registrou a contestação da vistoria ${rotuloTipo(v.tipo)} recebida fora da Área do Cliente`,
  }
  await auditar(ctx, rotulo[nome]!, v.locacaoId)
  if (nome === 'publicarAdendo') {
    // A locação já aponta para esta vistoria desde a publicação; só o e-mail abre o prazo novo, como lá.
    await avisarPublicacao(ctx, nova)
    return obterParaSessao(ctx, id)
  }
  if (nome === 'publicar') {
    if (origem) await substituirOrigem(ctx, origem, nova)
    await marcarNaLocacao(ctx, nova)
    // O e-mail abre o prazo e grava a vistoria de novo (versão + 1): a resposta sai relida. Falha de e-mail não
    // desfaz a publicação; vira evento `email_falhou`, e a gestão reenvia.
    await avisarPublicacao(ctx, nova)
    return obterParaSessao(ctx, id)
  }
  // Depois de reatribuir, quem agiu pode ter deixado de enxergar a vistoria (o vistoriador não reatribui, mas
  // a gestão sempre enxerga): a resposta é montada com a linha já gravada, sem reler pelo escopo.
  return paraSessao(ctx, { vistoria: nova, versao: atual.versao + 1, locacao: atual.locacao })
}

/** As colunas do ciclo que a transição grava. O laudo fica de fora: só o vistoriador o escreve, no campo. */
const cicloDe = (v: VistoriaModulo) => ({
  estado: v.estado,
  vistoriadorId: v.vistoriadorId,
  publicadaEm: v.publicadaEm,
  emailEnviadoEm: v.emailEnviadoEm,
  prazoAte: v.prazoAte,
})

type VersionadaComTransicao = { vistoria: VistoriaModulo; versao: number; substituida: VistoriaModulo }

/**
 * A original da vinculada, conferida ANTES de a nova ser gravada como publicada: se um adendo a tirou de
 * `contestada` (o inquilino recebeu a correção), publicar a nova poria duas vistorias do mesmo tipo valendo.
 * Recusar aqui deixa as duas como estavam; conferir depois exigiria desfazer uma publicação.
 *
 * Trocar o laudo que o inquilino contestou é decisão da gestão (`substituir` só aceita quem gere): o vistoriador
 * que publica direto recebe o 403 aqui, antes de qualquer gravação, e não com a nova já publicada.
 */
async function origemAindaContestada(ctx: CtxVistorias, v: VistoriaModulo): Promise<VersionadaComTransicao> {
  const achada = await buscarVistoria(ctx.db, ctx.membro.tenantId, v.origemId!)
  if (!achada || achada.vistoria.locacaoId !== v.locacaoId) throw erro(409, MSG_ORIGEM_NAO_CONTESTADA)
  const r = transicionar(achada.vistoria, 'substituir', ator(ctx), new Date())
  if (!r.ok) throw erro(r.status, r.status === 403 ? r.erro : MSG_ORIGEM_NAO_CONTESTADA)
  return { ...achada, substituida: { ...achada.vistoria, ...r.ciclo } }
}

/**
 * Depois da nova publicada. Falha aqui não desfaz a publicação (o e-mail ao inquilino vem logo depois): fica no
 * log, e a original segue `contestada` ao lado de uma `vinculadaId` já publicada, que a tela mostra. Gravar as
 * duas vistorias numa transação pediria uma RPC só para isto; o conflito de versão é a gestão agindo na original
 * no mesmo segundo, e a recusa do adendo com vinculada em campo já fecha o caminho comum. Estado e evento da
 * original, esses sim, vão juntos.
 */
async function substituirOrigem(ctx: CtxVistorias, origem: VersionadaComTransicao, nova: VistoriaModulo): Promise<void> {
  try {
    const gravou = await transicionarComEvento(ctx.db, ctx.membro.tenantId, {
      id: origem.vistoria.id,
      versaoEsperada: origem.versao,
      ciclo: { estado: origem.substituida.estado },
      evento: { tipo: 'substituida', ator: atorEvento(ctx), dados: { por: nova.id } },
    })
    if (gravou === 'conflito') {
      logError('gestao.vistoria.origem_nao_substituida', { vistoria: origem.vistoria.id, por: nova.id, erro: 'conflito de versão' })
      return
    }
  } catch (e) {
    logError('gestao.vistoria.origem_nao_substituida', { vistoria: origem.vistoria.id, por: nova.id, erro: errMessage(e) })
    return
  }
  await auditar(ctx, `Substituiu a vistoria ${rotuloTipo(nova.tipo)} contestada pela nova vinculada`, nova.locacaoId)
}

/**
 * Só com o prazo ainda fechado (`registrarEmail` recusa com prazo aberto): reenviar depois esticaria o prazo do
 * inquilino sem ninguém decidir isso. A regra roda aqui também, antes do envio, para a recusa não gastar e-mail.
 */
async function reenviarEmail(
  ctx: CtxVistorias,
  atual: VistoriaVersionada & { locacao: Locacao },
  versao: number,
  agora: Date,
): Promise<VistoriaDoVistoriador | VistoriaDaGestao> {
  const v = atual.vistoria
  const r = transicionar(v, 'registrarEmail', ator(ctx), agora)
  if (!r.ok) throw erro(r.status, r.erro)
  if (atual.versao !== versao) throw erro(409, MSG_VERSAO)
  const { enviado } = await avisarPublicacao(ctx, v)
  if (!enviado) throw erro(502, 'O e-mail não saiu. Tente de novo em alguns minutos.')
  await auditar(ctx, `Reenviou o e-mail da vistoria ${rotuloTipo(v.tipo)}`, v.locacaoId)
  return obterParaSessao(ctx, v.id)
}

// ---- Problema relatado (ocorrência) ------------------------------------------

/**
 * Fila «Problemas não vistos», selo da locação, «Marcar como visto» e a lista da saída (spec, «Problema
 * relatado»). Só quem gere vistorias: o relato traz foto de dentro de casa e o nome do inquilino, e o
 * vistoriador pode ser terceiro contratado. Dentro da gestão, o escopo de corretor (`verTodos`) recorta como
 * recorta as vistorias: perfil com a chave ligada que só vê as próprias locações só vê os relatos delas.
 */

const MSG_OCORRENCIA_NAO_ENCONTRADA = 'Problema relatado não encontrado.'

/** Relatos das locações que esta sessão enxerga, com imóvel, autor, quem viu e as fotos confirmadas. */
async function ocorrenciasParaGestao(ctx: CtxVistorias, ocs: OcorrenciaVistoria[], nomes?: Map<string, string>): Promise<OcorrenciaDaGestao[]> {
  if (!ocs.length) return []
  const t = ctx.membro.tenantId
  const { corretorId } = escopo(ctx)
  const locacoes = (await buscarLocacoesPorIds(ctx.db, t, [...new Set(ocs.map((o) => o.locacaoId))])).filter(
    (x) => corretorId === undefined || (corretorId !== null && x.locacao.corretorId === corretorId),
  )
  const imovel = new Map(locacoes.map((x) => [x.locacao.id, x.locacao.imovel]))
  const visiveis = ocs.filter((o) => imovel.has(o.locacaoId))
  if (!visiveis.length) return []
  const [midias, autores, membros] = await Promise.all([
    listarMidiasDasOcorrencias(ctx.db, t, visiveis.map((o) => o.id)),
    listarClientesPorIds(ctx.db, t, [...new Set(visiveis.map((o) => o.portalUserId))]),
    nomes ?? nomesDosMembros(ctx),
  ])
  const autor = new Map(autores.map((c) => [c.id, c.name]))
  return visiveis.map((o) => ({
    id: o.id,
    locacaoId: o.locacaoId,
    imovel: { endereco: imovel.get(o.locacaoId)! },
    texto: o.texto,
    autorNome: autor.get(o.portalUserId) ?? null,
    criadaEm: o.criadaEm,
    vistoEm: o.vistoEm,
    vistoPorNome: o.vistoPor ? (membros.get(o.vistoPor) ?? null) : null,
    // Só as do próprio autor: o check da 0067 não amarra o remetente ao relato, e a foto de outro cliente com o
    // mesmo `alvo_id` não é prova dele.
    midias: midias
      .filter((m) => m.alvoId === o.id && m.confirmada && m.enviadoPor.tipo === 'portal_user' && m.enviadoPor.id === o.portalUserId)
      .map((m) => ({ id: m.id, tipo: m.tipo, capturadaEm: m.capturadaEm })),
  }))
}

const filtroOcorrenciasSchema = z.object({
  locacaoId: z.string().refine(ehIdDeLocacao).optional().catch(undefined),
  naoVistas: z
    .union([z.literal('1'), z.literal('true'), z.literal(true)])
    .optional()
    .catch(undefined)
    .transform((x) => x !== undefined),
})

/** Do mais novo ao mais antigo (até `LIMITE_LISTA_VISTORIAS`): a fila mostra primeiro o que acabou de chegar. */
export async function listarOcorrenciasDaSessao(ctx: CtxVistorias, filtro: unknown): Promise<OcorrenciaDaGestao[]> {
  if (!gereVistorias(ctx)) throw erro(403, MSG_SEM_GESTAO)
  const f = filtroOcorrenciasSchema.parse(filtro ?? {})
  return ocorrenciasParaGestao(ctx, await listarOcorrencias(ctx.db, ctx.membro.tenantId, f))
}

/** O relato, se a sessão o enxerga. Fora do tenant ou do escopo, 404 igual a id inexistente. */
export async function carregarOcorrenciaDaSessao(ctx: CtxVistorias, id: string): Promise<OcorrenciaDaGestao> {
  if (!gereVistorias(ctx)) throw erro(403, MSG_SEM_GESTAO)
  if (!ehUuid(id)) throw erro(404, MSG_OCORRENCIA_NAO_ENCONTRADA)
  const o = await buscarOcorrencia(ctx.db, ctx.membro.tenantId, id)
  const [vista] = o ? await ocorrenciasParaGestao(ctx, [o]) : []
  if (!vista) throw erro(404, MSG_OCORRENCIA_NAO_ENCONTRADA)
  return vista
}

/**
 * Marca visto, uma vez: quem viu primeiro e quando é a data em que a imobiliária soube do problema, e é o que a
 * saída mostra. O segundo clique (outra aba, outra pessoa) devolve o relato como está, sem erro, e não troca a
 * prova; por isso o evento e a auditoria só saem quando a gravação aconteceu.
 */
export async function marcarOcorrenciaVistaDaSessao(ctx: CtxVistorias, id: string): Promise<OcorrenciaDaGestao> {
  const antes = await carregarOcorrenciaDaSessao(ctx, id)
  if (antes.vistoEm) return antes
  if ((await marcarOcorrenciaVista(ctx.db, ctx.membro.tenantId, id, ctx.membro.id)) === 'ok') {
    try {
      await registrarEvento(ctx.db, ctx.membro.tenantId, { vistoriaId: null, locacaoId: antes.locacaoId, tipo: 'ocorrencia_vista', ator: atorEvento(ctx), dados: { ocorrenciaId: id } })
    } catch (e) {
      logError('gestao.ocorrencia.evento', { ocorrenciaId: id, erro: errMessage(e) })
    }
    await auditar(ctx, 'Marcou como visto o problema relatado pelo inquilino', antes.locacaoId)
  }
  return carregarOcorrenciaDaSessao(ctx, id)
}
