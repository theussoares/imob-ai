import { z } from 'zod'
import { locacaoFinal } from '~~/layers/gestao/domain/locacao-status'
import type { MidiaVistoria, OcorrenciaVistoria, VistoriaModulo } from '~~/layers/gestao/domain/types'
import { eventosDoCiclo, transicionar, type AcaoVistoria, type AtorVistoria } from '~~/layers/gestao/domain/vistoria-estados'
import { laudoVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import { ehUuid, type LocacaoVersionada } from '~~/server/mappers/gestao-locacao'
import type { VinculoPortal } from '~~/server/mappers/gestao-portal-vinculo'
import {
  midiaParaPortal,
  midiasAnexadas,
  midiaVisivelNoPortal,
  resumoVistoriaParaPortal,
  vistoriaParaPortal,
} from '~~/server/mappers/portal-vistoria.mapper'
import {
  buscarMidia,
  buscarOcorrencia,
  buscarVistoria,
  confirmarMidia as confirmarNoBanco,
  gravarVistoria,
  inserirOcorrencia,
  listarEventos,
  listarMidias,
  listarMidiasDasOcorrencias,
  listarOcorrencias,
  listarVistorias,
  registrarEvento,
  upsertMidiaPendente,
} from '~~/server/repositories/gestao-vistoria.repository'
import { vistoriasAtiva } from '~~/server/utils/entitlement'
import {
  BUCKET_GESTAO_VISTORIAS,
  capturaPlausivel,
  conferirObjeto,
  MIMES,
  TAMANHO_MAX_MIDIA,
  URL_LEITURA_SEGUNDOS,
  type InicioDeMidia,
  type MimeDeMidia,
} from '~~/server/utils/gestao-vistoria-midias'
import { errMessage, logError } from '~~/server/utils/log'
import { exigirVinculo, MSG_LOCACAO_NAO_ENCONTRADA, type CtxPortal } from '~~/server/utils/portal-gestao'
import { avisarImobiliaria } from '~~/server/utils/vistoria-avisos'
import {
  MAX_FOTOS_POR_ITEM,
  MAX_RESERVAS_POR_ITEM,
  MAX_RESERVAS_POR_VISTORIA,
  OCORRENCIA_FOTOS_MAX,
  OCORRENCIA_RESERVAS_MAX,
  OCORRENCIAS_POR_DIA,
  type MidiaVistoriaPortal,
  type OcorrenciaPortal,
  type PapelVistoriaPortal,
  type ResumoVistoriaPortal,
  type VistoriaPortal,
} from '~~/shared/models/portal-vistoria'

/**
 * Vistorias na Área do Cliente (spec 2026-12-02, Fase 4): o inquilino lê o laudo, aceita ou contesta por item;
 * o proprietário só lê o laudo e a situação; o fiador não vê nada.
 *
 * Como em `portal-gestao.ts`, o client é a service_role e a autorização inteira é este arquivo: o tenant sai de
 * `requirePortalUser`, o cliente do token, e a vistoria só é lida depois de `exigirVinculo` achar o vínculo
 * (tenant, cliente, locação, papel) — e só é devolvida se for DAQUELA locação. Aceitar e contestar pedem o
 * vínculo `inquilino` por conta própria, ignorando o `?papel=`: o proprietário nem chega a ler a vistoria.
 *
 * Todo «não pode» é o mesmo 404 de locação inexistente, inclusive a flag desligada: um 403 diria que a
 * vistoria (ou o módulo) existe.
 */

const naoEncontrada = () => createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
const recusa = (statusMessage: string, statusCode = 422) => createError({ statusCode, statusMessage })

/**
 * Estados que o cliente enxerga. Rascunho, revisão e devolvida são trabalho da imobiliária: mostrar daria ao
 * inquilino o laudo que ainda vai mudar, e a resposta dele seria sobre um texto que não é o publicado.
 */
const VISIVEIS = new Set<VistoriaModulo['estado']>(['publicada', 'aceita', 'contestada', 'aprovada_por_decurso', 'substituida'])

/**
 * A flag `vistorias`, conferida DEPOIS do vínculo: `portal-payload-guardrail.test.ts` exige que toda entrada do
 * portal confira o vínculo antes da primeira ida ao banco, e a leitura de `tenant_features` conta como uma. A
 * ordem inversa pouparia uma consulta a quem tem a flag desligada, ao custo de uma exceção naquela regra.
 */
async function exigirModulo(ctx: CtxPortal): Promise<void> {
  if (!(await vistoriasAtiva(ctx.tenant.id))) throw naoEncontrada()
}

type Achado = { vinculo: VinculoPortal; item: LocacaoVersionada }
type Carregada = Achado & { v: VistoriaModulo; versao: number; papel: PapelVistoriaPortal }

/**
 * Com o vínculo já conferido pelo chamador: a flag, o fiador (que para antes de ler a vistoria), e a vistoria
 * só se for DESTA locação e já publicada. Cada exportado chama `exigirVinculo` com as próprias mãos, e não por
 * um embrulho, para o teste de ordem do guardrail enxergar a conferência no corpo de cada entrada.
 */
async function vistoriaDoVinculo(ctx: CtxPortal, { vinculo, item }: Achado, vistoriaId: string): Promise<Carregada> {
  await exigirModulo(ctx)
  if (vinculo.papel === 'fiador') throw naoEncontrada()
  const achada = await buscarVistoria(ctx.db, ctx.tenant.id, vistoriaId)
  if (!achada) throw naoEncontrada()
  const v = achada.vistoria
  if (v.locacaoId !== vinculo.locacaoId || !VISIVEIS.has(v.estado) || !v.publicadaEm) throw naoEncontrada()
  return { v, versao: achada.versao, vinculo, item, papel: vinculo.papel }
}

const atorInquilino = (ctx: CtxPortal): AtorVistoria => ({ tipo: 'inquilino', portalUserId: ctx.portalUserId })
const atorEvento = (ctx: CtxPortal) => ({ tipo: 'portal_user' as const, id: ctx.portalUserId, nome: ctx.nome })
const pode = (ctx: CtxPortal, v: VistoriaModulo, acao: AcaoVistoria, agora: Date) => transicionar(v, acao, atorInquilino(ctx), agora).ok

/** A vistoria e, na saída, a entrada da comparação: as fotos dela aparecem ao lado. */
const idsLegiveis = (v: VistoriaModulo) => (v.tipo === 'saida' && v.entradaId ? [v.id, v.entradaId] : [v.id])

async function montar(ctx: CtxPortal, c: Carregada, agora: Date): Promise<VistoriaPortal> {
  const t = ctx.tenant.id
  const v = c.v
  const entradaP = v.tipo === 'saida' && v.entradaId ? buscarVistoria(ctx.db, t, v.entradaId) : Promise.resolve(null)
  const [eventos, listas, entrada] = await Promise.all([
    listarEventos(ctx.db, t, v.id),
    Promise.all(idsLegiveis(v).map((id) => listarMidias(ctx.db, t, id))),
    entradaP,
  ])
  return vistoriaParaPortal(v, c.papel, {
    endereco: c.item.locacao.imovel,
    entrada: entrada ? laudoVigente(entrada.vistoria.laudo, entrada.vistoria.adendos) : undefined,
    midias: listas.flat(),
    eventos,
    portalUserId: ctx.portalUserId,
    podeResponder: c.papel === 'inquilino' && pode(ctx, v, 'aceitar', agora),
    agora,
  })
}

/**
 * Evento de auditoria depois de a vistoria já ter mudado. Falha aqui vai ao log e não ao inquilino: devolver
 * erro de um aceite que FOI gravado faria a tela pedir de novo, e o segundo pedido daria 409 «não vale no
 * estado atual» para quem fez tudo certo. O custo é o desfecho sem data até alguém olhar o log. Não serve à
 * contestação, em que o evento É o conteúdo (ver `contestarVistoria`).
 */
async function eventoDoInquilino(ctx: CtxPortal, v: VistoriaModulo, tipo: string, dados: Record<string, unknown> = {}): Promise<void> {
  try {
    await registrarEvento(ctx.db, ctx.tenant.id, { vistoriaId: v.id, locacaoId: v.locacaoId, tipo, ator: atorEvento(ctx), dados })
  } catch (e) {
    logError('portal.vistoria.evento', { tenantId: ctx.tenant.id, vistoriaId: v.id, tipo, motivo: errMessage(e) })
  }
}

// ---- Leitura -----------------------------------------------------------------

/** Fiador recebe lista vazia, e não 404: a locação é dele, só o módulo de vistorias é que não. */
export async function listarVistoriasPortal(ctx: CtxPortal, locacaoId: string, papel: unknown): Promise<ResumoVistoriaPortal[]> {
  const { vinculo } = await exigirVinculo(ctx, locacaoId, papel)
  await exigirModulo(ctx)
  if (vinculo.papel === 'fiador') return []
  const agora = new Date()
  return (await listarVistorias(ctx.db, ctx.tenant.id, { locacaoId: vinculo.locacaoId }))
    .map((x) => x.vistoria)
    .filter((v) => VISIVEIS.has(v.estado) && v.publicadaEm)
    .sort((a, b) => (b.publicadaEm ?? '').localeCompare(a.publicadaEm ?? ''))
    .map((v) => resumoVistoriaParaPortal(v, agora))
}

/**
 * O detalhe. A primeira leitura de cada inquilino grava `aberta_pelo_inquilino`: é a prova de que o laudo foi
 * visto, que a imobiliária usa se o decurso for questionado. Uma vez por cliente, para o histórico não virar um
 * registro de cada F5; o proprietário abrindo não conta.
 */
export async function detalheVistoriaPortal(ctx: CtxPortal, locacaoId: string, papel: unknown, vistoriaId: string): Promise<VistoriaPortal> {
  if (!ehUuid(vistoriaId)) throw naoEncontrada()
  const achado = await exigirVinculo(ctx, locacaoId, papel)
  const c = await vistoriaDoVinculo(ctx, achado, vistoriaId)
  const agora = new Date()
  if (c.papel === 'inquilino') {
    const eventos = await listarEventos(ctx.db, ctx.tenant.id, c.v.id)
    // Por ciclo: depois de um adendo, abrir o laudo corrigido é ciência nova, e a abertura antiga não a prova.
    const jaAbriu = eventosDoCiclo(eventos).some((e) => e.tipo === 'aberta_pelo_inquilino' && e.ator.tipo === 'portal_user' && e.ator.id === ctx.portalUserId)
    if (!jaAbriu) await eventoDoInquilino(ctx, c.v, 'aberta_pelo_inquilino')
  }
  return montar(ctx, c, agora)
}

// ---- Resposta do inquilino ---------------------------------------------------

/** O ciclo decide (inquilino, publicada, dentro do prazo); a gravação só passa se ninguém gravou no meio. */
async function aplicar(ctx: CtxPortal, c: Carregada, acao: 'aceitar' | 'contestar', agora: Date): Promise<VistoriaModulo> {
  const r = transicionar(c.v, acao, atorInquilino(ctx), agora)
  if (!r.ok) throw recusa(r.erro, r.status)
  const nova: VistoriaModulo = { ...c.v, ...r.ciclo }
  if ((await gravarVistoria(ctx.db, ctx.tenant.id, nova, c.versao)) === 'conflito') {
    throw recusa('A vistoria mudou enquanto você respondia. Recarregue a página.', 409)
  }
  return nova
}

export async function aceitarVistoria(ctx: CtxPortal, locacaoId: string, vistoriaId: string): Promise<VistoriaPortal> {
  if (!ehUuid(vistoriaId)) throw naoEncontrada()
  const achado = await exigirVinculo(ctx, locacaoId, 'inquilino')
  const c = await vistoriaDoVinculo(ctx, achado, vistoriaId)
  const agora = new Date()
  const nova = await aplicar(ctx, c, 'aceitar', agora)
  await eventoDoInquilino(ctx, nova, 'aceita')
  return montar(ctx, { ...c, v: nova }, agora)
}


const contestacaoSchema = z.object({
  itens: z
    .array(
      z.object({
        itemId: z.string().min(1).max(64),
        texto: z.string().trim().min(1, 'Descreva o que você contesta em cada item.').max(2000, 'Texto acima de 2000 caracteres.'),
        // Deduplicado aqui, e não recusado: a tela reenvia a fila da foto que falhou e pode mandar o mesmo id duas
        // vezes sem culpa do inquilino. Gravado repetido, o laudo contestado contaria a prova em dobro no painel.
        midiaIds: z
          .array(z.string().uuid())
          .max(MAX_FOTOS_POR_ITEM, `Até ${MAX_FOTOS_POR_ITEM} fotos por item.`)
          .default([])
          .transform((ids) => [...new Set(ids)]),
      }),
    )
    .min(1, 'Escolha ao menos um item para contestar.')
    .max(200),
})

/**
 * Contestação por item, de uma vez (a tela acumula os itens e envia junto). Cada foto anexada precisa ser do
 * próprio inquilino, desta vistoria, de alvo `contestacao` e daquele item, e já confirmada pelo servidor: sem
 * isso, o id de uma foto do laudo ou de outro cliente viraria «prova» do inquilino. Tudo é conferido ANTES de
 * gravar o estado, para uma recusa não deixar a vistoria contestada sem itens.
 *
 * Os itens moram só no `dados` do evento `contestada`, gravado depois do estado (são duas tabelas, sem
 * transação pelo PostgREST). Por isso, ao contrário do aceite, a falha desse evento NÃO é engolida: o inquilino
 * recebe 503 e reenvia, e o reenvio de uma contestada sem evento grava só o evento. Engolir daria 200 com
 * `contestacao: null` e o reenvio seria 409 (contestada não contesta de novo): o inquilino perderia a prova
 * dentro do prazo e a imobiliária receberia um aviso sem nada para revisar. A RPC que gravasse os dois numa
 * transação fecharia a janela de vez, ao custo de uma migration (e de o laudo passar a ser gravado por SQL);
 * fica para quando o caso aparecer no log `portal.vistoria.contestacao_sem_itens`.
 *
 * O aviso à imobiliária leva locação e imóvel lidos do banco pelo vínculo, nunca do corpo: o texto vai no
 * assunto do e-mail. E só sai com os itens gravados.
 */
export async function contestarVistoria(ctx: CtxPortal, locacaoId: string, vistoriaId: string, corpo: unknown): Promise<VistoriaPortal> {
  if (!ehUuid(vistoriaId)) throw naoEncontrada()
  const achado = await exigirVinculo(ctx, locacaoId, 'inquilino')
  const c = await vistoriaDoVinculo(ctx, achado, vistoriaId)
  const lido = contestacaoSchema.safeParse(corpo)
  if (!lido.success) throw recusa(lido.error.issues[0]?.message ?? 'Dados inválidos.')
  const itens = lido.data.itens
  const agora = new Date()
  // Reenvio da contestação cujo evento falhou. Vale para qualquer inquilino da locação (o estado não guarda quem
  // contestou), e o horário do evento mostra à imobiliária que ele chegou depois do estado.
  // Só o ciclo atual conta: a contestação que um adendo já respondeu não é o evento desta.
  const reenvio = c.v.estado === 'contestada' && !eventosDoCiclo(await listarEventos(ctx.db, ctx.tenant.id, c.v.id)).some((e) => e.tipo === 'contestada')
  if (!reenvio) {
    // O prazo antes da validação dos itens: depois do prazo, a resposta certa é «terminou», não «item inválido».
    const r = transicionar(c.v, 'contestar', atorInquilino(ctx), agora)
    if (!r.ok) throw recusa(r.erro, r.status)
  }

  if (new Set(itens.map((i) => i.itemId)).size !== itens.length) throw recusa('Cada item aparece uma vez só na contestação.')
  const doLaudo = new Set(laudoVigente(c.v.laudo, c.v.adendos).ambientes.flatMap((a) => a.itens.map((i) => i.id)))
  if (itens.some((i) => !doLaudo.has(i.itemId))) throw recusa('Um dos itens não está no laudo.')
  for (const i of itens) {
    const midias = await Promise.all(i.midiaIds.map((id) => buscarMidia(ctx.db, ctx.tenant.id, id)))
    if (!midias.every((m) => m && provaDoInquilino(ctx, m, c.v.id) && m.confirmada && m.alvoId === i.itemId)) {
      throw recusa('Uma das fotos não pertence a esta contestação. Envie de novo.')
    }
  }

  const nova = reenvio ? c.v : await aplicar(ctx, c, 'contestar', agora)
  try {
    await registrarEvento(ctx.db, ctx.tenant.id, { vistoriaId: nova.id, locacaoId: nova.locacaoId, tipo: 'contestada', ator: atorEvento(ctx), dados: { itens } })
  } catch (e) {
    logError('portal.vistoria.contestacao_sem_itens', { tenantId: ctx.tenant.id, vistoriaId: nova.id, motivo: errMessage(e) })
    throw recusa('A contestação não foi registrada por completo. Envie de novo.', 503)
  }
  await avisarImobiliaria(ctx.tenant, { tipo: 'contestacao', locacaoId: c.item.locacao.id, imovel: c.item.locacao.imovel })
  return montar(ctx, { ...c, v: nova }, agora)
}

// ---- Fotos da contestação ----------------------------------------------------

/** Mídia de contestação deste inquilino nesta vistoria. Item, adendo e ocorrência não entram por aqui. */
const provaDoInquilino = (ctx: CtxPortal, m: MidiaVistoria, vistoriaId: string) =>
  m.vistoriaId === vistoriaId && m.alvoTipo === 'contestacao' && m.enviadoPor.tipo === 'portal_user' && m.enviadoPor.id === ctx.portalUserId

/** O arquivo, sem o alvo: o da contestação vem no corpo (o item), o do problema relatado vem da rota. */
const arquivoSchema = z.object({
  id: z.string().uuid('Identificador da mídia inválido.'),
  tipo: z.enum(['foto', 'video']),
  mime: z.enum(Object.keys(MIMES) as [MimeDeMidia, ...MimeDeMidia[]], { message: 'Formato não aceito. Use JPG, WEBP, MP4 ou MOV.' }),
  tamanho: z.number().int().positive().max(TAMANHO_MAX_MIDIA, 'Arquivo acima de 50 MB.'),
  capturadaEm: z.string().datetime({ offset: true }).nullish(),
})
const formatoBate = (p: { mime: MimeDeMidia; tipo: 'foto' | 'video' }) => MIMES[p.mime].tipo === p.tipo
const MSG_FORMATO = { message: 'O formato não corresponde ao tipo da mídia.' }

const pedidoSchema = arquivoSchema
  .extend({
    // Só contestação por esta rota: o laudo (item, adendo) é da imobiliária, e a foto do problema relatado
    // (ocorrência) tem rota própria, em que o alvo sai da URL e não do corpo (`iniciarMidiaOcorrencia`).
    alvoTipo: z.literal('contestacao', { message: 'Tipo de alvo não aceito.' }),
    alvoId: z.string().min(1).max(64),
  })
  .refine(formatoBate, MSG_FORMATO)

/**
 * O mesmo id só vale para o mesmo envio (como no gestão): reaproveitar o id de outro remetente ou alvo é 409, e
 * a linha que existe fica intacta.
 */
function exigirMesmoEnvio(ctx: CtxPortal, m: MidiaVistoria, vistoriaId: string, p: z.infer<typeof pedidoSchema>): void {
  if (provaDoInquilino(ctx, m, vistoriaId) && m.alvoId === p.alvoId && m.tipo === p.tipo && m.mime === p.mime) return
  throw recusa('Este identificador de mídia já foi usado em outro envio.', 409)
}

/**
 * Reserva e URL de upload da foto da contestação. Só enquanto contestar valeria (publicada, dentro do prazo):
 * depois disso a foto não teria contestação onde entrar e ficaria no bucket sem dono.
 */
export async function iniciarMidiaPortal(ctx: CtxPortal, locacaoId: string, vistoriaId: string, corpo: unknown): Promise<InicioDeMidia> {
  if (!ehUuid(vistoriaId)) throw naoEncontrada()
  const achado = await exigirVinculo(ctx, locacaoId, 'inquilino')
  const c = await vistoriaDoVinculo(ctx, achado, vistoriaId)
  const lido = pedidoSchema.safeParse(corpo)
  if (!lido.success) throw recusa(lido.error.issues[0]?.message ?? 'Dados inválidos.')
  const p = lido.data
  const t = ctx.tenant.id
  const r = transicionar(c.v, 'contestar', atorInquilino(ctx), new Date())
  if (!r.ok) throw recusa(r.erro, r.status)
  const doLaudo = laudoVigente(c.v.laudo, c.v.adendos).ambientes.some((a) => a.itens.some((i) => i.id === p.alvoId))
  if (!doLaudo) throw recusa('Este item não está no laudo.')

  const anterior = await buscarMidia(ctx.db, t, p.id)
  if (anterior) {
    exigirMesmoEnvio(ctx, anterior, c.v.id, p)
    if (anterior.confirmada) return { jaConfirmada: true }
  }
  const caminho = `${t}/${c.v.id}/${p.id}.${MIMES[p.mime].ext}`
  if (!anterior) {
    const minhas = (await listarMidias(ctx.db, t, c.v.id)).filter((m) => provaDoInquilino(ctx, m, c.v.id))
    if (minhas.filter((m) => m.alvoId === p.alvoId).length >= MAX_RESERVAS_POR_ITEM || minhas.length >= MAX_RESERVAS_POR_VISTORIA) {
      throw recusa('Limite de fotos atingido nesta vistoria. Se precisar de mais, fale com a imobiliária.')
    }
    const reserva = await upsertMidiaPendente(ctx.db, t, {
      id: p.id,
      vistoriaId: c.v.id,
      locacaoId: c.v.locacaoId,
      alvoTipo: 'contestacao',
      alvoId: p.alvoId,
      tipo: p.tipo,
      storagePath: caminho,
      mime: p.mime,
      tamanho: p.tamanho,
      capturadaEm: capturaPlausivel(p.capturadaEm),
      enviadoPor: { tipo: 'portal_user', id: ctx.portalUserId },
    })
    if (reserva === 'existente') {
      const outra = await buscarMidia(ctx.db, t, p.id)
      if (!outra) throw recusa('Não foi possível reservar a foto. Tente de novo.', 409)
      exigirMesmoEnvio(ctx, outra, c.v.id, p)
      if (outra.confirmada) return { jaConfirmada: true }
    }
  }
  // Sem `upsert`, pelo mesmo motivo do gestão: com ele, a URL sobrescreveria o arquivo cujo hash é a prova.
  const { data, error } = await ctx.db.storage.from(BUCKET_GESTAO_VISTORIAS).createSignedUploadUrl(caminho)
  if (error || !data) {
    logError('portal.vistoria.midia.upload_url', { tenantId: t, vistoriaId: c.v.id, midiaId: p.id, motivo: errMessage(error) })
    throw recusa('Não foi possível preparar o envio. Tente de novo.', 502)
  }
  return { jaConfirmada: false, uploadUrl: data.signedUrl, token: data.token }
}

export async function confirmarMidiaPortal(ctx: CtxPortal, locacaoId: string, vistoriaId: string, midiaId: string): Promise<MidiaVistoriaPortal> {
  if (!ehUuid(vistoriaId) || !ehUuid(midiaId)) throw naoEncontrada()
  const achado = await exigirVinculo(ctx, locacaoId, 'inquilino')
  const c = await vistoriaDoVinculo(ctx, achado, vistoriaId)
  const t = ctx.tenant.id
  const m = await buscarMidia(ctx.db, t, midiaId)
  if (!m || !provaDoInquilino(ctx, m, c.v.id)) throw naoEncontrada()
  if (m.confirmada) return midiaParaPortal(m)
  const r = transicionar(c.v, 'contestar', atorInquilino(ctx), new Date())
  if (!r.ok) throw recusa(r.erro, r.status)
  // O caminho veio do banco; o prefixo é conferido porque decide de qual tenant é o objeto aberto (e apagado).
  if (!m.storagePath.startsWith(`${t}/${c.v.id}/`)) throw naoEncontrada()
  const { sha256, tamanho } = await conferirObjeto(ctx.db, m)
  const confirmada = (await confirmarNoBanco(ctx.db, t, midiaId, sha256, tamanho)) ?? (await buscarMidia(ctx.db, t, midiaId))
  if (!confirmada?.confirmada) throw recusa('Não foi possível confirmar a foto. Tente de novo.', 409)
  return midiaParaPortal(confirmada)
}

/** URL de 60 s, com o mesmo recorte de `midiaVisivelNoPortal`: a lista e a URL não podem discordar. */
export async function urlDaMidiaPortal(
  ctx: CtxPortal,
  locacaoId: string,
  papel: unknown,
  vistoriaId: string,
  midiaId: string,
): Promise<{ url: string; expiraEmSegundos: number }> {
  if (!ehUuid(vistoriaId) || !ehUuid(midiaId)) throw naoEncontrada()
  const achado = await exigirVinculo(ctx, locacaoId, papel)
  const c = await vistoriaDoVinculo(ctx, achado, vistoriaId)
  const m = await buscarMidia(ctx.db, ctx.tenant.id, midiaId)
  if (!m || !m.vistoriaId || !idsLegiveis(c.v).includes(m.vistoriaId)) throw naoEncontrada()
  // A contestação citada vem dos eventos DESTA vistoria (a da entrada não é contestável por aqui).
  const anexadas = m.alvoTipo === 'contestacao' && c.papel === 'inquilino' ? midiasAnexadas(await listarEventos(ctx.db, ctx.tenant.id, c.v.id)) : new Set<string>()
  if (!midiaVisivelNoPortal(m, c.papel, ctx.portalUserId, anexadas)) throw naoEncontrada()
  const { data, error } = await ctx.db.storage.from(BUCKET_GESTAO_VISTORIAS).createSignedUrl(m.storagePath, URL_LEITURA_SEGUNDOS)
  if (error || !data) {
    logError('portal.vistoria.midia.url', { tenantId: ctx.tenant.id, vistoriaId: c.v.id, midiaId, motivo: errMessage(error) })
    throw recusa('Não foi possível abrir a foto. Tente de novo.', 502)
  }
  return { url: data.signedUrl, expiraEmSegundos: URL_LEITURA_SEGUNDOS }
}

// ---- Problema relatado (ocorrência) ------------------------------------------

/**
 * A goteira: registro do inquilino, ligado à locação e não a uma vistoria (spec 2026-12-02, «Problema
 * relatado»). Só o inquilino registra e lê, e cada um lê só os seus: a foto é de dentro de casa habitada, e o
 * co-inquilino que divide o contrato não é quem a enviou. O proprietário e o fiador recebem o 404 de locação
 * inexistente, pelo vínculo `inquilino` que cada entrada exige por conta própria (como no aceite).
 *
 * Registro e não chamado (decisão da spec): não há estado além de «visto», nem resposta. O chamado de
 * manutenção é o fluxo de Solicitações.
 */

const MSG_TEXTO_OCORRENCIA = 'Descreva o problema.'
const ocorrenciaSchema = z.object({
  texto: z.string({ message: MSG_TEXTO_OCORRENCIA }).trim().min(1, MSG_TEXTO_OCORRENCIA).max(4000, 'Texto acima de 4000 caracteres.'),
})

function ocorrenciaParaPortal(o: OcorrenciaVistoria, midias: MidiaVistoria[]): OcorrenciaPortal {
  return {
    id: o.id,
    texto: o.texto,
    criadaEm: o.criadaEm,
    vistaEm: o.vistoEm,
    fotos: midias.filter((m) => m.confirmada && m.alvoId === o.id && m.enviadoPor.tipo === 'portal_user' && m.enviadoPor.id === o.portalUserId).length,
  }
}

/** Os relatos de quem pergunta, do mais novo ao mais antigo. */
export async function listarOcorrenciasPortal(ctx: CtxPortal, locacaoId: string): Promise<OcorrenciaPortal[]> {
  const { vinculo } = await exigirVinculo(ctx, locacaoId, 'inquilino')
  await exigirModulo(ctx)
  const t = ctx.tenant.id
  const minhas = (await listarOcorrencias(ctx.db, t, { locacaoId: vinculo.locacaoId })).filter((o) => o.portalUserId === ctx.portalUserId)
  const midias = await listarMidiasDasOcorrencias(ctx.db, t, minhas.map((o) => o.id))
  return minhas.map((o) => ocorrenciaParaPortal(o, midias))
}

/**
 * Registra o relato e avisa a imobiliária. As fotos vêm depois, uma a uma, pelo id do relato: o relato existe
 * antes da primeira foto, e a foto que falhar não leva o texto junto (a pessoa tenta a foto de novo).
 *
 * O evento `ocorrencia_registrada` é só a data e o autor, sem o texto (que mora no relato): a falha dele vai ao
 * log e não ao inquilino, porque o relato JÁ foi gravado e um erro faria a tela reenviar e duplicar.
 * O aviso leva imóvel e locação lidos pelo vínculo, nunca do corpo, e nunca o texto (o e-mail da imobiliária
 * costuma ser caixa de vários).
 */
export async function registrarOcorrencia(ctx: CtxPortal, locacaoId: string, corpo: unknown): Promise<OcorrenciaPortal> {
  const { vinculo, item } = await exigirVinculo(ctx, locacaoId, 'inquilino')
  await exigirModulo(ctx)
  // Encerrada ainda entra no portal por 90 dias (documentos, boletos), mas o imóvel já foi devolvido: o que
  // aparecer depois é assunto da vistoria de saída, e um relato aqui ficaria sem ninguém para olhar.
  if (locacaoFinal(item.locacao.status) || item.locacao.arquivado) throw recusa('Esta locação está encerrada. Fale com a imobiliária.', 409)
  const lido = ocorrenciaSchema.safeParse(corpo)
  if (!lido.success) throw recusa(lido.error.issues[0]?.message ?? 'Dados inválidos.')
  const t = ctx.tenant.id
  const desde = new Date(Date.now() - 24 * 3600_000).toISOString()
  const hoje = (await listarOcorrencias(ctx.db, t, { locacaoId: vinculo.locacaoId })).filter((o) => o.portalUserId === ctx.portalUserId && o.criadaEm >= desde)
  if (hoje.length >= OCORRENCIAS_POR_DIA) {
    throw recusa(`Você já registrou ${OCORRENCIAS_POR_DIA} problemas nas últimas 24 horas. Se for urgente, fale com a imobiliária.`, 429)
  }
  const o = await inserirOcorrencia(ctx.db, t, { locacaoId: vinculo.locacaoId, texto: lido.data.texto, portalUserId: ctx.portalUserId })
  try {
    await registrarEvento(ctx.db, t, { vistoriaId: null, locacaoId: o.locacaoId, tipo: 'ocorrencia_registrada', ator: atorEvento(ctx), dados: { ocorrenciaId: o.id } })
  } catch (e) {
    logError('portal.ocorrencia.evento', { tenantId: t, ocorrenciaId: o.id, motivo: errMessage(e) })
  }
  await avisarImobiliaria(ctx.tenant, { tipo: 'ocorrencia', locacaoId: item.locacao.id, imovel: item.locacao.imovel })
  return ocorrenciaParaPortal(o, [])
}

/**
 * O relato DESTE inquilino nesta locação, ainda não visto. Visto, a imobiliária já olhou o que havia: a foto
 * que chegasse depois ficaria num relato que ninguém reabre, e o caminho é um relato novo.
 */
async function ocorrenciaDoInquilino(ctx: CtxPortal, locacaoId: string, ocorrenciaId: string): Promise<OcorrenciaVistoria> {
  await exigirModulo(ctx)
  const o = await buscarOcorrencia(ctx.db, ctx.tenant.id, ocorrenciaId)
  if (!o || o.locacaoId !== locacaoId || o.portalUserId !== ctx.portalUserId) throw naoEncontrada()
  if (o.vistoEm) throw recusa('A imobiliária já viu este problema. Para mandar outra foto, registre um problema novo.', 409)
  return o
}

const fotoDoRelato = (ctx: CtxPortal, m: MidiaVistoria, ocorrenciaId: string) =>
  m.vistoriaId === null && m.alvoTipo === 'ocorrencia' && m.alvoId === ocorrenciaId && m.enviadoPor.tipo === 'portal_user' && m.enviadoPor.id === ctx.portalUserId

const arquivoDoRelatoSchema = arquivoSchema.refine(formatoBate, MSG_FORMATO)
const caminhoDoRelato = (tenantId: string, ocorrenciaId: string) => `${tenantId}/ocorrencias/${ocorrenciaId}/`

/**
 * Reserva e URL de upload da foto do relato. O alvo (`ocorrencia`, o id do relato) e o caminho saem da rota e
 * do servidor: o corpo só descreve o arquivo, e um `alvoTipo` ou `vistoriaId` nele é ignorado. Caminho sob
 * `<tenant>/ocorrencias/<relato>/`, que é o prefixo que o expurgo da locação apaga.
 */
export async function iniciarMidiaOcorrencia(ctx: CtxPortal, locacaoId: string, ocorrenciaId: string, corpo: unknown): Promise<InicioDeMidia> {
  const { vinculo } = await exigirVinculo(ctx, locacaoId, 'inquilino')
  if (!ehUuid(ocorrenciaId)) throw naoEncontrada()
  const o = await ocorrenciaDoInquilino(ctx, vinculo.locacaoId, ocorrenciaId)
  const lido = arquivoDoRelatoSchema.safeParse(corpo)
  if (!lido.success) throw recusa(lido.error.issues[0]?.message ?? 'Dados inválidos.')
  const p = lido.data
  const t = ctx.tenant.id
  const mesmoEnvio = (m: MidiaVistoria) => {
    if (!fotoDoRelato(ctx, m, o.id) || m.tipo !== p.tipo || m.mime !== p.mime) throw recusa('Este identificador de mídia já foi usado em outro envio.', 409)
  }

  const anterior = await buscarMidia(ctx.db, t, p.id)
  if (anterior) {
    mesmoEnvio(anterior)
    if (anterior.confirmada) return { jaConfirmada: true }
  }
  const caminho = `${caminhoDoRelato(t, o.id)}${p.id}.${MIMES[p.mime].ext}`
  if (!anterior) {
    const doRelato = (await listarMidiasDasOcorrencias(ctx.db, t, [o.id])).filter((m) => fotoDoRelato(ctx, m, o.id))
    if (doRelato.filter((m) => m.confirmada).length >= OCORRENCIA_FOTOS_MAX) throw recusa(`Até ${OCORRENCIA_FOTOS_MAX} fotos por problema.`)
    if (doRelato.length >= OCORRENCIA_RESERVAS_MAX) throw recusa('Limite de envios atingido neste problema. Se precisar de mais, fale com a imobiliária.')
    const reserva = await upsertMidiaPendente(ctx.db, t, {
      id: p.id,
      vistoriaId: null,
      locacaoId: o.locacaoId,
      alvoTipo: 'ocorrencia',
      alvoId: o.id,
      tipo: p.tipo,
      storagePath: caminho,
      mime: p.mime,
      tamanho: p.tamanho,
      capturadaEm: capturaPlausivel(p.capturadaEm),
      enviadoPor: { tipo: 'portal_user', id: ctx.portalUserId },
    })
    if (reserva === 'existente') {
      const outra = await buscarMidia(ctx.db, t, p.id)
      if (!outra) throw recusa('Não foi possível reservar a foto. Tente de novo.', 409)
      mesmoEnvio(outra)
      if (outra.confirmada) return { jaConfirmada: true }
    }
  }
  const { data, error } = await ctx.db.storage.from(BUCKET_GESTAO_VISTORIAS).createSignedUploadUrl(caminho)
  if (error || !data) {
    logError('portal.ocorrencia.midia.upload_url', { tenantId: t, ocorrenciaId: o.id, midiaId: p.id, motivo: errMessage(error) })
    throw recusa('Não foi possível preparar o envio. Tente de novo.', 502)
  }
  return { jaConfirmada: false, uploadUrl: data.signedUrl, token: data.token }
}

/** Confere os bytes e confirma. O teto vale de novo aqui: as reservas (o dobro) não podem virar o dobro de fotos. */
export async function confirmarMidiaOcorrencia(ctx: CtxPortal, locacaoId: string, ocorrenciaId: string, midiaId: string): Promise<{ id: string; fotos: number }> {
  const { vinculo } = await exigirVinculo(ctx, locacaoId, 'inquilino')
  if (!ehUuid(ocorrenciaId) || !ehUuid(midiaId)) throw naoEncontrada()
  const o = await ocorrenciaDoInquilino(ctx, vinculo.locacaoId, ocorrenciaId)
  const t = ctx.tenant.id
  const m = await buscarMidia(ctx.db, t, midiaId)
  if (!m || !fotoDoRelato(ctx, m, o.id)) throw naoEncontrada()
  const contar = async () => (await listarMidiasDasOcorrencias(ctx.db, t, [o.id])).filter((x) => fotoDoRelato(ctx, x, o.id) && x.confirmada).length
  if (m.confirmada) return { id: m.id, fotos: await contar() }
  if ((await contar()) >= OCORRENCIA_FOTOS_MAX) throw recusa(`Até ${OCORRENCIA_FOTOS_MAX} fotos por problema.`)
  // O caminho veio do banco; o prefixo é conferido porque decide de qual tenant é o objeto aberto (e apagado).
  if (!m.storagePath.startsWith(caminhoDoRelato(t, o.id))) throw naoEncontrada()
  const { sha256, tamanho } = await conferirObjeto(ctx.db, m)
  const confirmada = (await confirmarNoBanco(ctx.db, t, midiaId, sha256, tamanho)) ?? (await buscarMidia(ctx.db, t, midiaId))
  if (!confirmada?.confirmada) throw recusa('Não foi possível confirmar a foto. Tente de novo.', 409)
  return { id: confirmada.id, fotos: await contar() }
}
