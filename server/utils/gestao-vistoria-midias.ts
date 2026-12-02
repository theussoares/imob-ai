import { createHash } from 'node:crypto'
import { z } from 'zod'
import { locacaoFinal } from '~~/layers/gestao/domain/locacao-status'
import type { EstadoVistoria, Locacao, MidiaVistoria, VistoriaModulo } from '~~/layers/gestao/domain/types'
import type { MidiaDaVistoria } from '~~/layers/gestao/domain/vistoria-respostas'
import { buscarLocacao } from '~~/server/repositories/gestao-locacao.repository'
import {
  buscarMidia,
  buscarVistoria,
  confirmarMidia as confirmarNoBanco,
  listarEventos,
  listarMidias,
  upsertMidiaPendente,
} from '~~/server/repositories/gestao-vistoria.repository'
import { escopo } from '~~/server/utils/gestao-locacao-servico'
import { carregarOcorrenciaDaSessao, carregarVistoriaDaSessao, gereVistorias, type CtxVistorias } from '~~/server/utils/gestao-vistorias'
import { errMessage, logError } from '~~/server/utils/log'

/**
 * Fotos e vídeos da vistoria, do aparelho ao bucket privado `gestao-vistorias` (0066). Três passos:
 * `iniciarMidia` reserva a linha e devolve a URL de upload; o aparelho sobe direto ao Storage; `confirmarMidia`
 * abre o objeto, confere o formato pelos bytes e grava o hash. A leitura é sempre por URL assinada de 60 s.
 *
 * O `id` é gerado no aparelho, e essa é a decisão que molda o resto: a fila offline reenvia o mesmo pedido até
 * ouvir uma resposta, então reservar e confirmar são idempotentes pelo id. A alternativa (id do servidor)
 * obrigaria o aparelho a guardar o mapeamento e duplicaria foto toda vez que a resposta se perdesse na rede.
 *
 * O caminho no bucket é do servidor (`<tenant>/<vistoria>/<midia>.<ext>`), nunca do corpo: o check da 0066
 * exige o prefixo do tenant, e o servidor é quem sabe qual é.
 */

export const BUCKET_GESTAO_VISTORIAS = 'gestao-vistorias'

/** Espelho de `allowed_mime_types` do bucket na 0066: um mime fora daqui o Storage recusaria no upload. */
export const MIMES = {
  'image/jpeg': { tipo: 'foto', ext: 'jpg' },
  'image/webp': { tipo: 'foto', ext: 'webp' },
  'video/mp4': { tipo: 'video', ext: 'mp4' },
  'video/quicktime': { tipo: 'video', ext: 'mov' },
} as const
export type MimeDeMidia = keyof typeof MIMES

/** O `file_size_limit` do bucket. Conferido aqui também para o 422 sair antes de gastar a URL. */
export const TAMANHO_MAX_MIDIA = 50 * 1024 * 1024

/**
 * Tolerância do relógio do aparelho. Acima disso a `capturadaEm` não é gravada: uma foto «tirada amanhã»
 * no laudo é pior do que nenhuma data, e a `recebidaEm` do servidor fica sendo a que o laudo mostra.
 */
const FUTURO_TOLERADO_MS = 5 * 60_000

/** Também a da Área do Cliente (`portal-vistorias.ts`): o mesmo bucket, a mesma regra de link curto. */
export const URL_LEITURA_SEGUNDOS = 60

const EDITAVEIS: EstadoVistoria[] = ['rascunho', 'devolvida', 'em_revisao']

export type { MidiaDaVistoria } from '~~/layers/gestao/domain/vistoria-respostas'

const paraTela = (m: MidiaVistoria): MidiaDaVistoria => ({
  id: m.id,
  vistoriaId: m.vistoriaId,
  alvoTipo: m.alvoTipo,
  alvoId: m.alvoId,
  tipo: m.tipo,
  mime: m.mime,
  tamanho: m.tamanho,
  sha256: m.sha256 ?? null,
  capturadaEm: m.capturadaEm ?? null,
  recebidaEm: m.recebidaEm ?? null,
  confirmada: m.confirmada,
})

const naoEncontrada = () => createError({ statusCode: 404, statusMessage: 'Mídia não encontrada.' })
const recusa = (statusMessage: string, statusCode = 422) => createError({ statusCode, statusMessage })
/**
 * `data.motivo` é para a fila offline, não para a tela: marca a recusa DEFINITIVA (`sem_direito`, `publicada`,
 * `locacao_encerrada`, `id_em_uso`, `formato`), e o aparelho para de tentar e guarda a cópia local. Sem motivo
 * (rede, 5xx, arquivo que não chegou) vale tentar de novo; sem essa distinção a fila insistiria para sempre.
 */
const semDireito = () =>
  createError({ statusCode: 403, statusMessage: 'Esta vistoria não está mais com você.', data: { motivo: 'sem_direito' } })
const travada = () =>
  createError({ statusCode: 409, statusMessage: 'Vistoria publicada não recebe mais fotos.', data: { motivo: 'publicada' } })
const encerrada = () =>
  createError({ statusCode: 409, statusMessage: 'A locação desta vistoria está encerrada ou arquivada.', data: { motivo: 'locacao_encerrada' } })

// ---- Direito de enviar -------------------------------------------------------

/** Quem já teve a vistoria: criada para ele, ou reatribuída a partir dele. É quem merece o `sem_direito`. */
async function foiVistoriador(ctx: CtxVistorias, v: VistoriaModulo): Promise<boolean> {
  const eu = ctx.membro.id
  const eventos = await listarEventos(ctx.db, ctx.membro.tenantId, v.id)
  return eventos.some((e) => (e.tipo === 'criada' && e.dados.vistoriadorId === eu) || (e.tipo === 'reatribuida' && e.dados.de === eu))
}

/**
 * Quem pode pôr mídia nesta vistoria. O atribuído, enquanto ela está aberta; a gestão, só na revisão (no
 * rascunho o laudo é do vistoriador, e foto da gestão no meio dele seria escrita a duas mãos).
 *
 * 403 `sem_direito` só para quem já teve a vistoria ou a enxerga como gestão: os demais recebem 404, igual
 * a id inexistente, para não confirmar que a vistoria existe. O estado NÃO é conferido aqui: a confirmação
 * idempotente de mídia já confirmada precisa passar mesmo depois da publicação.
 */
async function direitoDeEnvio(ctx: CtxVistorias, id: string): Promise<{ v: VistoriaModulo; locacao: Locacao }> {
  const t = ctx.membro.tenantId
  const achada = await buscarVistoria(ctx.db, t, id)
  if (!achada) throw naoEncontrada()
  const v = achada.vistoria
  const atribuida = v.vistoriadorId === ctx.membro.id
  if (!atribuida && !gereVistorias(ctx)) {
    if (await foiVistoriador(ctx, v)) throw semDireito()
    throw naoEncontrada()
  }
  const loc = await buscarLocacao(ctx.db, t, v.locacaoId, atribuida ? {} : escopo(ctx))
  if (!loc) throw naoEncontrada()
  if (!atribuida && v.estado !== 'em_revisao' && EDITAVEIS.includes(v.estado)) throw semDireito()
  return { v, locacao: loc.locacao }
}

/**
 * Conferido ANTES de reservar ou confirmar: o trigger `gestao_vistoria_midias_trava_item` recusaria do mesmo
 * jeito, mas como erro do Postgres, que chega ao aparelho como 500 e a fila tentaria para sempre. O trigger
 * continua lá para a corrida entre esta leitura e a gravação.
 */
function exigirAberta(v: VistoriaModulo, l: Locacao): void {
  if (!EDITAVEIS.includes(v.estado)) throw travada()
  if (locacaoFinal(l.status) || l.arquivado) throw encerrada()
}

// ---- Envio -------------------------------------------------------------------

const pedidoSchema = z
  .object({
    id: z.string().uuid('Identificador da mídia inválido.'),
    // Só item nesta fase: adendo, contestação e ocorrência têm donos e telas próprios (Fases 3 e 4).
    alvoTipo: z.literal('item', { message: 'Tipo de alvo não aceito.' }),
    // Não conferido contra o laudo: a fila pode subir a foto antes de o laudo com o item novo sincronizar.
    alvoId: z.string().min(1).max(64),
    tipo: z.enum(['foto', 'video']),
    mime: z.enum(Object.keys(MIMES) as [MimeDeMidia, ...MimeDeMidia[]], { message: 'Formato não aceito. Use JPG, WEBP, MP4 ou MOV.' }),
    tamanho: z.number().int().positive().max(TAMANHO_MAX_MIDIA, 'Arquivo acima de 50 MB.'),
    capturadaEm: z.string().datetime({ offset: true }).nullish(),
  })
  .refine((p) => MIMES[p.mime].tipo === p.tipo, { message: 'O formato não corresponde ao tipo da mídia.' })

export type InicioDeMidia = { jaConfirmada: true } | { jaConfirmada: false; uploadUrl: string; token: string }

export function capturaPlausivel(iso: string | null | undefined): string | null {
  if (!iso) return null
  return Date.parse(iso) > Date.now() + FUTURO_TOLERADO_MS ? null : iso
}

export async function iniciarMidia(ctx: CtxVistorias, vistoriaId: string, corpo: unknown): Promise<InicioDeMidia> {
  const lido = pedidoSchema.safeParse(corpo)
  if (!lido.success) throw recusa(lido.error.issues[0]?.message ?? 'Dados inválidos.')
  const p = lido.data
  const t = ctx.membro.tenantId
  const { v, locacao } = await direitoDeEnvio(ctx, vistoriaId)

  // O reenvio de quem já confirmou é resposta, não erro, mesmo depois da publicação.
  const anterior = await buscarMidia(ctx.db, t, p.id)
  if (anterior) {
    exigirMesmaMidia(ctx, anterior, vistoriaId, p)
    if (anterior.confirmada) return { jaConfirmada: true }
  }
  exigirAberta(v, locacao)

  const caminho = `${t}/${vistoriaId}/${p.id}.${MIMES[p.mime].ext}`
  if (!anterior) {
    const r = await upsertMidiaPendente(ctx.db, t, {
      id: p.id,
      vistoriaId,
      locacaoId: v.locacaoId,
      alvoTipo: p.alvoTipo,
      alvoId: p.alvoId,
      tipo: p.tipo,
      storagePath: caminho,
      mime: p.mime,
      tamanho: p.tamanho,
      capturadaEm: capturaPlausivel(p.capturadaEm),
      enviadoPor: { tipo: 'membro', id: ctx.membro.id },
    })
    // Corrida com outro envio do mesmo id entre a leitura e a reserva: relê e decide como acima.
    if (r === 'existente') {
      const outra = await buscarMidia(ctx.db, t, p.id)
      if (!outra) throw recusa('Não foi possível reservar a mídia. Tente de novo.', 409)
      exigirMesmaMidia(ctx, outra, vistoriaId, p)
      if (outra.confirmada) return { jaConfirmada: true }
    }
  }

  // Sem `upsert`: com ele, quem tem a URL sobrescreveria um objeto já enviado (inclusive depois de
  // confirmado, trocando o arquivo que o hash prova). Caminho ocupado é erro do Storage, e o aparelho confirma.
  const { data, error } = await ctx.db.storage.from(BUCKET_GESTAO_VISTORIAS).createSignedUploadUrl(caminho)
  if (error || !data) {
    logError('gestao.vistoria.midia.upload_url', { tenantId: t, vistoriaId, midiaId: p.id, motivo: errMessage(error) })
    throw recusa('Não foi possível preparar o envio. Tente de novo.', 502)
  }
  return { jaConfirmada: false, uploadUrl: data.signedUrl, token: data.token }
}

/**
 * O mesmo id só vale para o mesmo envio. Um id repetido com outra vistoria, outro alvo ou outro remetente é
 * colisão (ou alguém tentando reaproveitar a linha de outro): 409, e a linha que existe fica como está.
 */
function exigirMesmaMidia(ctx: CtxVistorias, m: MidiaVistoria, vistoriaId: string, p: z.infer<typeof pedidoSchema>): void {
  const mesma =
    m.vistoriaId === vistoriaId &&
    m.alvoTipo === p.alvoTipo &&
    m.alvoId === p.alvoId &&
    m.tipo === p.tipo &&
    m.mime === p.mime &&
    m.enviadoPor.tipo === 'membro' &&
    m.enviadoPor.id === ctx.membro.id
  if (!mesma) throw createError({ statusCode: 409, statusMessage: 'Este identificador de mídia já foi usado em outro envio.', data: { motivo: 'id_em_uso' } })
}

// ---- Confirmação -------------------------------------------------------------

/**
 * A família real pelos primeiros bytes. JPEG e WebP por assinatura; vídeo pela caixa `ftyp` no byte 4, sem
 * distinguir MP4 de MOV: as marcas (`isom`, `mp42`, `qt  `...) variam por aparelho, e recusar um MOV do iPhone
 * declarado como MP4 só faria o vistoriador perder o vídeo. O que se barra é foto que é vídeo, e qualquer coisa
 * que não seja nenhum dos dois.
 */
function familiaReal(b: Uint8Array): 'image/jpeg' | 'image/webp' | 'video' | null {
  const em = (de: number, ...bytes: number[]) => bytes.every((x, i) => b[de + i] === x)
  if (em(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (em(0, 0x52, 0x49, 0x46, 0x46) && em(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  if (em(4, 0x66, 0x74, 0x79, 0x70)) return 'video'
  return null
}

const casa = (declarado: string, real: ReturnType<typeof familiaReal>) =>
  real !== null && (real === 'video' ? declarado.startsWith('video/') : declarado === real)

/**
 * Abre o objeto reservado, confere a família pelos bytes e devolve o hash. Formato que não bate sai do bucket:
 * sem linha confirmada apontando para ele, o objeto não seria alcançado por ninguém. Compartilhado com a
 * contestação da Área do Cliente: duas cópias desta conferência divergiriam no primeiro formato novo.
 */
export async function conferirObjeto(db: CtxVistorias['db'], m: Pick<MidiaVistoria, 'storagePath' | 'mime'>): Promise<{ sha256: string; tamanho: number }> {
  const bucket = db.storage.from(BUCKET_GESTAO_VISTORIAS)
  const { data: blob, error } = await bucket.download(m.storagePath)
  if (error || !blob) throw recusa('O arquivo não chegou ao servidor. Envie de novo.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (!bytes.length || bytes.length > TAMANHO_MAX_MIDIA || !casa(m.mime, familiaReal(bytes))) {
    await bucket.remove([m.storagePath])
    throw createError({ statusCode: 422, statusMessage: 'O arquivo enviado não é a foto ou o vídeo declarado.', data: { motivo: 'formato' } })
  }
  return { sha256: createHash('sha256').update(bytes).digest('hex'), tamanho: bytes.length }
}

export async function confirmarMidia(ctx: CtxVistorias, vistoriaId: string, midiaId: string): Promise<MidiaDaVistoria> {
  const t = ctx.membro.tenantId
  const { v, locacao } = await direitoDeEnvio(ctx, vistoriaId)
  const m = await buscarMidia(ctx.db, t, midiaId)
  if (!m || m.vistoriaId !== vistoriaId) throw naoEncontrada()
  if (m.confirmada) return paraTela(m)
  exigirAberta(v, locacao)
  // O caminho veio do banco, gravado por `iniciarMidia`; o prefixo é conferido mesmo assim porque é ele que
  // decide de qual tenant é o objeto que vamos abrir e, se recusado, apagar.
  if (!m.storagePath.startsWith(`${t}/${vistoriaId}/`)) throw naoEncontrada()

  const { sha256, tamanho } = await conferirObjeto(ctx.db, m)
  const confirmada = await confirmarNoBanco(ctx.db, t, midiaId, sha256, tamanho)
  if (confirmada) return paraTela(confirmada)
  // Outra confirmação do mesmo id ganhou a corrida: vale a dela, com o hash dela.
  const relida = await buscarMidia(ctx.db, t, midiaId)
  if (relida?.confirmada) return paraTela(relida)
  throw recusa('Não foi possível confirmar a mídia. Tente de novo.', 409)
}

// ---- Leitura -----------------------------------------------------------------

/** A vistoria e, na saída, a entrada de referência: o vistoriador da saída compara com as fotos dela. */
async function vistoriasLegiveis(ctx: CtxVistorias, vistoriaId: string): Promise<string[]> {
  const c = await carregarVistoriaDaSessao(ctx, vistoriaId)
  return c.vistoria.tipo === 'saida' && c.vistoria.entradaId ? [c.vistoria.id, c.vistoria.entradaId] : [c.vistoria.id]
}

/**
 * Quem não gere vê só a mídia do laudo (item e adendo, o que `laudoVigente` mostra). A da contestação é a
 * resposta do inquilino, que `paraSessao` esconde do vistoriador (às vezes terceiro contratado); sem este
 * recorte, a URL da foto seria a porta dos fundos. Quem grava contestação é o inquilino, por `portal-vistorias.ts`.
 */
const ALVOS_DO_LAUDO: MidiaVistoria['alvoTipo'][] = ['item', 'adendo']
const visivel = (ctx: CtxVistorias, m: MidiaVistoria) => gereVistorias(ctx) || ALVOS_DO_LAUDO.includes(m.alvoTipo)

/** Só confirmadas: pendente é upload que pode nunca ter chegado, e o laudo não mostra o que o servidor não abriu. */
export async function listarMidiasDaVistoria(ctx: CtxVistorias, vistoriaId: string): Promise<MidiaDaVistoria[]> {
  const ids = await vistoriasLegiveis(ctx, vistoriaId)
  const listas = await Promise.all(ids.map((id) => listarMidias(ctx.db, ctx.membro.tenantId, id)))
  return listas.flat().filter((m) => m.confirmada && visivel(ctx, m)).map(paraTela)
}

/** URL de 60 s: o bucket é privado, e um link que vazasse num print não abriria nada no dia seguinte. */
export async function urlDaMidia(ctx: CtxVistorias, vistoriaId: string, midiaId: string): Promise<{ url: string; expiraEmSegundos: number }> {
  const ids = await vistoriasLegiveis(ctx, vistoriaId)
  const m = await buscarMidia(ctx.db, ctx.membro.tenantId, midiaId)
  if (!m || !m.confirmada || !m.vistoriaId || !ids.includes(m.vistoriaId) || !visivel(ctx, m)) throw naoEncontrada()
  const { data, error } = await ctx.db.storage.from(BUCKET_GESTAO_VISTORIAS).createSignedUrl(m.storagePath, URL_LEITURA_SEGUNDOS)
  if (error || !data) {
    logError('gestao.vistoria.midia.url', { tenantId: ctx.membro.tenantId, vistoriaId, midiaId, motivo: errMessage(error) })
    throw recusa('Não foi possível abrir a mídia. Tente de novo.', 502)
  }
  return { url: data.signedUrl, expiraEmSegundos: URL_LEITURA_SEGUNDOS }
}

/**
 * URL de 60 s de uma foto do problema relatado. O relato precisa ser visível à sessão (gestão e escopo, por
 * `carregarOcorrenciaDaSessao`), e a foto precisa estar NA LISTA dele, que já recorta confirmada, do autor e
 * de alvo `ocorrencia`: a URL e a lista não podem discordar. Vistoriador e quem não gere: 404, não 403, para
 * a rota não confirmar que o relato existe.
 */
export async function urlDaMidiaOcorrencia(ctx: CtxVistorias, ocorrenciaId: string, midiaId: string): Promise<{ url: string; expiraEmSegundos: number }> {
  const t = ctx.membro.tenantId
  if (!gereVistorias(ctx)) throw naoEncontrada()
  const o = await carregarOcorrenciaDaSessao(ctx, ocorrenciaId)
  const m = o.midias.some((x) => x.id === midiaId) ? await buscarMidia(ctx.db, t, midiaId) : null
  // O prefixo vem do banco e decide de qual tenant é o objeto assinado: conferido mesmo com a linha certa.
  if (!m || !m.storagePath.startsWith(`${t}/ocorrencias/${o.id}/`)) throw naoEncontrada()
  const { data, error } = await ctx.db.storage.from(BUCKET_GESTAO_VISTORIAS).createSignedUrl(m.storagePath, URL_LEITURA_SEGUNDOS)
  if (error || !data) {
    logError('gestao.ocorrencia.midia.url', { tenantId: t, ocorrenciaId: o.id, midiaId, motivo: errMessage(error) })
    throw recusa('Não foi possível abrir a foto. Tente de novo.', 502)
  }
  return { url: data.signedUrl, expiraEmSegundos: URL_LEITURA_SEGUNDOS }
}
