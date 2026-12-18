import type { SupabaseClient } from '@supabase/supabase-js'
import { FOTOS_ANUNCIO_MAX, type Anuncio, type FotoPlanejada } from '~~/shared/models/classificados'
import { buscarAnuncioDoAnunciante, listarUrlsDasFotos } from '~~/server/repositories/classificados.repository'
import { deletePropertyImage, insertPropertyImages, updatePropertyImageOrder } from '~~/server/repositories/property.repository'
import {
  BUCKET_FOTOS_IMOVEL,
  prepararFotos,
  tipoPelosBytes,
  type FotoDecodificada,
  type FotoPronta,
  type TipoFoto,
} from '~~/server/utils/gestao-fotos'

/**
 * Fotos de anúncio de classificados. Enquanto o anúncio espera moderação (ou a
 * edição de um anúncio no ar espera), a foto vive no bucket PRIVADO
 * `classificados-pendentes` (migration 0076), sem URL pública: foto de gente que
 * ainda ninguém conferiu não pode ser servida pelo domínio do Storage. Quem vê é
 * o dono do anúncio e o moderador, por URL assinada de poucos minutos.
 *
 * Alternativa descartada: subir direto no `property-images` e esconder pela
 * situação do anúncio. A URL pública não consulta situação nenhuma: quem tivesse
 * o link (ou adivinhasse o caminho) veria foto recusada. O custo da escolha é a
 * cópia na aprovação (`promoverFotos`).
 */

type Client = SupabaseClient

export const BUCKET_PENDENTES = 'classificados-pendentes'
const EXTENSAO: Record<TipoFoto, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg' }

export interface FotoGuardada {
  path: string
  pathSm: string
}

/**
 * Sobe lg e sm em `<slug>/<propertyId>/<ts>-<rand>[@sm].<ext>`. Sem versão pequena,
 * `pathSm` aponta para o mesmo arquivo (o plano exige os dois caminhos) e a
 * promoção entende isso. Se um upload falha, apaga o que já subiu deste lote:
 * sem isso o arquivo ficaria órfão num bucket que ninguém lista.
 */
export async function guardarPendentes(db: Client, slug: string, propertyId: string, fotos: FotoPronta[]): Promise<FotoGuardada[]> {
  const bucket = db.storage.from(BUCKET_PENDENTES)
  const subidos: string[] = []
  const subir = async (caminho: string, f: FotoDecodificada) => {
    const { error } = await bucket.upload(caminho, f.bytes, { cacheControl: '3600', upsert: false, contentType: f.tipo })
    if (error) throw error
    subidos.push(caminho)
  }
  const saida: FotoGuardada[] = []
  try {
    for (const foto of fotos) {
      const base = `${slug}/${propertyId}/${Date.now()}-${Math.random().toString(36).slice(2)}`
      const path = `${base}.${EXTENSAO[foto.lg.tipo]}`
      await subir(path, foto.lg)
      let pathSm = path
      if (foto.sm) {
        pathSm = `${base}@sm.${EXTENSAO[foto.sm.tipo]}`
        await subir(pathSm, foto.sm)
      }
      saida.push({ path, pathSm })
    }
  } catch (e) {
    await apagarPendentes(db, subidos)
    throw e
  }
  return saida
}

/**
 * URLs de leitura do bucket privado, curtas de propósito (5 min): o link assinado
 * vale para quem o tiver, então só chega ao dono do anúncio e ao moderador, nunca
 * a um payload público.
 */
export async function urlsAssinadas(db: Client, paths: string[], segundos = 300): Promise<Record<string, string>> {
  const saida: Record<string, string> = {}
  const bucket = db.storage.from(BUCKET_PENDENTES)
  for (const p of [...new Set(paths)]) {
    const { data, error } = await bucket.createSignedUrl(p, segundos)
    if (error || !data?.signedUrl) throw error ?? new Error('URL assinada indisponível.')
    saida[p] = data.signedUrl
  }
  return saida
}

/** Apaga do bucket privado. Falha vira log (sem dado pessoal): o arquivo sobrando não é público. */
export async function apagarPendentes(db: Client, paths: string[]): Promise<void> {
  const lista = [...new Set(paths)]
  if (!lista.length) return
  try {
    const { error } = await db.storage.from(BUCKET_PENDENTES).remove(lista)
    if (error) throw error
  } catch (e) {
    logWarn('classificados.fotos.apagar_pendentes', { quantidade: lista.length, reason: errMessage(e) })
  }
}

export const caminhosPendentes = (a: Anuncio): string[] =>
  (a.pendencia?.fotos ?? []).flatMap((f) => (f.origem === 'pendente' ? [f.path, f.pathSm] : []))

/** O que está na pasta do imóvel no bucket privado: arquivos de verdade (`id` não nulo), com o caminho completo. */
export async function arquivosPendentes(db: Client, slug: string, propertyId: string): Promise<string[]> {
  const pasta = `${slug}/${propertyId}`
  const { data, error } = await db.storage.from(BUCKET_PENDENTES).list(pasta, { limit: 100 })
  if (error) throw error
  return (data ?? []).filter((o: { id: string | null }) => o.id).map((o: { name: string }) => `${pasta}/${o.name}`)
}

/**
 * Descarta TUDO o que o anúncio guarda no bucket privado: o plano da pendência e o que
 * subiu e nunca entrou num plano. Arquivo que sobra conta no teto de 15 fotos e nenhum
 * caminho do app o apagaria depois. Falha de storage vira log (`apagarPendentes`) e não
 * desfaz a ação do anunciante, que já foi gravada.
 */
export async function descartarPendentes(db: Client, slug: string, a: Anuncio): Promise<void> {
  let soltos: string[] = []
  try {
    soltos = await arquivosPendentes(db, slug, a.propertyId)
  } catch (e) {
    logWarn('classificados.fotos.listar_pendentes', { tenant: slug, propertyId: a.propertyId, reason: errMessage(e) })
  }
  // O plano vem do JSON guardado: só apaga o que está na pasta deste anúncio (defesa em profundidade; o delete
  // do Storage não conhece tenant nem dono).
  const prefixo = `${slug}/${a.propertyId}/`
  await apagarPendentes(db, [...caminhosPendentes(a), ...soltos].filter((c) => c.startsWith(prefixo) && !c.includes('..')))
}

/**
 * Apaga as fotos públicas (`property-images`) dos imóveis dados. Lê as URLs em `property_images` e só toca no que
 * está sob a pasta do tenant (`caminhoPublico`). Fonte única para exclusão de conta e para o ciclo do cron: uma
 * terceira cópia divergiria na primeira correção. Falha de Storage vira log, nunca bloqueia a exclusão em banco.
 */
export async function apagarFotosPublicas(db: Client, slug: string, propertyIds: string[], detalhe: Record<string, unknown>): Promise<void> {
  const urls = await listarUrlsDasFotos(db, propertyIds)
  const caminhos = urls.map((u) => caminhoPublico(u, slug)).filter((c): c is string => !!c)
  await removerLogando(db, BUCKET_FOTOS_IMOVEL, [...new Set(caminhos)], 'classificados.fotos.apagar_publicas', { tenant: slug, ...detalhe })
}

/** Caminho no `property-images` a partir da URL pública, ou null se a foto não é do bucket (URL externa). */
export function caminhoPublico(url: string, slug: string): string | null {
  const marca = `/${BUCKET_FOTOS_IMOVEL}/`
  const i = url.indexOf(marca)
  if (i < 0) return null
  const caminho = decodeURIComponent(url.slice(i + marca.length).split('?')[0]!)
  // Só apaga o que está sob a pasta do tenant: a URL vem do banco, mas o delete não deve confiar nela.
  return caminho.startsWith(`${slug}/`) && !caminho.includes('..') ? caminho : null
}

/**
 * Remove arquivos do bucket e registra a falha, que o supabase-js devolve em `{ error }` em vez de lançar:
 * um `.catch` sozinho a engoliria, e justamente o arquivo público órfão é o que importa saber que sobrou.
 */
export async function removerLogando(db: Client, bucket: string, paths: string[], evento: string, detalhe: Record<string, unknown>): Promise<void> {
  if (!paths.length) return
  try {
    const { error } = await db.storage.from(bucket).remove(paths)
    if (error) throw error
  } catch (e) {
    logWarn(evento, { ...detalhe, quantidade: paths.length, reason: errMessage(e) })
  }
}

type LinhaImagem = { id: string; url: string; url_sm: string | null; alt: string | null; position: number; is_cover: boolean }

const invalido = (msg: string) => createError({ statusCode: 400, statusMessage: msg })

/**
 * Aprovação: a versão aprovada passa a ser o `plano` (o primeiro é a capa).
 *
 * Ordem pensada para não perder foto se algo falhar no meio: (1) baixa as
 * pendentes, (2) sobe no público, (3) grava as linhas novas e reordena as que
 * ficam, (4) remove as linhas que saíram, e SÓ ENTÃO (5) apaga os arquivos
 * públicos antigos e (6) os originais privados. Até o passo 4 tudo o que existia
 * continua de pé; depois dele, falha de apagar arquivo só deixa lixo (logado) e
 * não tira foto do ar. Alternativa descartada: apagar primeiro e subir depois,
 * que numa falha de upload deixaria o anúncio sem foto.
 *
 * Cada caminho pendente tem de estar sob `<slug>/<propertyId>/` e cada foto
 * `atual` tem de ser deste imóvel: o plano é dado do anunciante, não confiável.
 */
export async function promoverFotos(db: Client, tenantId: string, slug: string, propertyId: string, plano: FotoPlanejada[]): Promise<void> {
  if (plano.length > FOTOS_ANUNCIO_MAX) throw invalido(`Um anúncio aceita até ${FOTOS_ANUNCIO_MAX} fotos.`)

  // Confere o tenant ANTES de qualquer leitura/escrita: `property_images` não tem tenant_id.
  const { data: imovel, error: e0 } = await db.from('properties').select('id').eq('tenant_id', tenantId).eq('id', propertyId).maybeSingle()
  if (e0) throw e0
  if (!imovel) throw createError({ statusCode: 404, statusMessage: 'Anúncio não encontrado.' })

  const { data: linhas, error: e1 } = await db.from('property_images').select('id, url, url_sm, alt, position, is_cover').eq('property_id', propertyId)
  if (e1) throw e1
  const atuais = new Map((linhas ?? []).map((l: LinhaImagem) => [l.id, l]))

  const prefixo = `${slug}/${propertyId}/`
  const vistos = new Set<string>()
  for (const f of plano) {
    const chave = f.origem === 'atual' ? `a:${f.id}` : `p:${f.path}`
    if (vistos.has(chave)) throw invalido('Foto repetida no anúncio.')
    vistos.add(chave)
    if (f.origem === 'atual') {
      if (!atuais.has(f.id)) throw invalido('Foto inválida para este anúncio.')
    } else {
      for (const p of [f.path, f.pathSm]) {
        if (typeof p !== 'string' || !p.startsWith(prefixo) || p.includes('..')) throw invalido('Foto inválida para este anúncio.')
      }
    }
  }

  // (1) baixa tudo antes de gravar qualquer coisa
  const privado = db.storage.from(BUCKET_PENDENTES)
  const baixar = async (caminho: string): Promise<FotoDecodificada> => {
    const { data, error } = await privado.download(caminho)
    if (error || !data) throw error ?? new Error('Foto pendente não encontrada.')
    const bytes = Buffer.from(await data.arrayBuffer())
    const tipo = tipoPelosBytes(bytes)
    if (!tipo) throw new Error('Foto pendente não é uma imagem válida.')
    return { bytes, tipo }
  }
  const baixadas = new Map<number, { lg: FotoDecodificada; sm: FotoDecodificada | null }>()
  for (const [i, f] of plano.entries()) {
    if (f.origem !== 'pendente') continue
    baixadas.set(i, { lg: await baixar(f.path), sm: f.pathSm === f.path ? null : await baixar(f.pathSm) })
  }

  // (2) sobe no público; falha desfaz só o que este passo subiu
  const publico = db.storage.from(BUCKET_FOTOS_IMOVEL)
  const subidos: string[] = []
  const novas = new Map<number, { url: string; urlSm: string | null }>()
  try {
    for (const [i, b] of baixadas) {
      const base = `${slug}/${Date.now()}-${Math.random().toString(36).slice(2)}`
      const subir = async (caminho: string, f: FotoDecodificada) => {
        const { error } = await publico.upload(caminho, f.bytes, { cacheControl: '31536000', upsert: false, contentType: f.tipo })
        if (error) throw error
        subidos.push(caminho)
        return publico.getPublicUrl(caminho).data.publicUrl
      }
      const url = await subir(`${base}.${EXTENSAO[b.lg.tipo]}`, b.lg)
      const urlSm = b.sm ? await subir(`${base}@sm.${EXTENSAO[b.sm.tipo]}`, b.sm) : null
      novas.set(i, { url, urlSm })
    }
  } catch (e) {
    await removerLogando(db, BUCKET_FOTOS_IMOVEL, subidos, 'classificados.fotos.compensacao', { tenant: slug, propertyId, etapa: 'upload' })
    throw e
  }

  // (3) a (4) mexem em linhas e não têm transação: se qualquer passo falha, desfaz o que já fez (linhas novas,
  // posição/capa das que ficam, linhas já apagadas) e tira os arquivos novos do público. A aprovação que falha
  // deixa o imóvel como estava e a nova tentativa começa limpa, em vez de duplicar fotos.
  const ficam = plano.flatMap((f, i) => (f.origem === 'atual' ? [{ id: f.id, position: i, isCover: i === 0 }] : []))
  const idsNoPlano = new Set(ficam.map((f) => f.id))
  const removidas = [...atuais.values()].filter((l) => !idsNoPlano.has(l.id))
  const urlsNovas = [...novas.values()].map((n) => n.url)
  const apagadas: LinhaImagem[] = []
  try {
    await insertPropertyImages(
      db, tenantId, propertyId,
      [...novas].map(([i, n]) => ({ url: n.url, urlSm: n.urlSm, alt: null, position: i, isCover: i === 0 })),
    )
    await updatePropertyImageOrder(db, tenantId, propertyId, ficam)
    for (const l of removidas) {
      await deletePropertyImage(db, tenantId, propertyId, l.id)
      apagadas.push(l)
    }
  } catch (e) {
    const passo = async (etapa: string, f: () => PromiseLike<{ error: unknown } | void> | void) => {
      try {
        const r = await f()
        if (r && r.error) throw r.error
      } catch (e2) {
        logWarn('classificados.fotos.compensacao', { tenant: slug, propertyId, etapa, reason: errMessage(e2) })
      }
    }
    if (urlsNovas.length) await passo('linhas_novas', () => db.from('property_images').delete().eq('property_id', propertyId).in('url', urlsNovas))
    if (apagadas.length) {
      await passo('linhas_apagadas', () =>
        db.from('property_images').insert(apagadas.map((l) => ({ id: l.id, property_id: propertyId, url: l.url, url_sm: l.url_sm, alt: l.alt, position: l.position, is_cover: l.is_cover }))),
      )
    }
    await passo('ordem', () =>
      updatePropertyImageOrder(db, tenantId, propertyId, ficam.map((f) => ({ id: f.id, position: atuais.get(f.id)!.position, isCover: atuais.get(f.id)!.is_cover }))),
    )
    await removerLogando(db, BUCKET_FOTOS_IMOVEL, subidos, 'classificados.fotos.compensacao', { tenant: slug, propertyId, etapa: 'arquivos_novos' })
    throw e
  }

  // (5) e (6): só lixo se falhar, nunca foto perdida
  const antigos = removidas.flatMap((l) => [l.url, l.url_sm]).flatMap((u) => (u ? [caminhoPublico(u, slug)] : [])).filter((c): c is string => !!c)
  if (antigos.length) {
    try {
      const { error } = await publico.remove(antigos)
      if (error) throw error
    } catch (e) {
      logWarn('classificados.fotos.apagar_antigas', { tenant: slug, propertyId, quantidade: antigos.length, reason: errMessage(e) })
    }
  }
  await apagarPendentes(db, plano.flatMap((f) => (f.origem === 'pendente' ? [f.path, f.pathSm] : [])))
}

/** Teto da lista `manter`: as 15 fotos da tela, cada uma com a versão grande e a pequena, e folga. */
const MANTER_MAX = FOTOS_ANUNCIO_MAX * 4

/** `manter` do corpo: caminhos pendentes que a tela ainda mostra. Ausente = cliente antigo, que não apaga nada. */
function lerManter(raw: unknown): Set<string> | null {
  if (raw === undefined) return null
  if (!Array.isArray(raw) || raw.length > MANTER_MAX || raw.some((c) => typeof c !== 'string' || c.length > 300)) {
    throw invalido('Lista de fotos mantidas inválida.')
  }
  return new Set(raw as string[])
}

/**
 * `POST /api/classificados/anuncios/[id]/fotos`. O anúncio é conferido por
 * tenant E anunciante ANTES de qualquer escrita no storage; outro anunciante (ou
 * outro tenant) é 404, não 403.
 *
 * Teto de 15 sobre o que está SOLTO no bucket (enviado, mas fora do plano salvo)
 * mais as novas. Sem contar as soltas, dava para subir sem fim em envios de 4,
 * porque o plano só é salvo depois. O teto do anúncio inteiro fica no PUT, que
 * recebe o plano (`lerFotosPlanejadas`).
 *
 * Alternativa descartada: somar também as fotos do plano salvo (ou as do ar). A
 * tela sobe as fotos novas ANTES de salvar o plano, então a foto que o dono tirou
 * ainda contava: anúncio com 15 não conseguia trocar nenhuma (revisão de 17/12).
 *
 * `manter` são os pendentes que a tela ainda mostra. Solta fora dele é de envio
 * abandonado (aba fechada, PUT que caiu) e é apagada aqui; antes ela ficava no
 * bucket, contando no teto, sem a tela ter como tirá-la. Custo: duas abas editando
 * o mesmo anúncio ao mesmo tempo apagam as fotos ainda não salvas uma da outra, e
 * o salvamento da outra recusa o plano; aceito, é raro e não perde o que está no ar.
 */
export async function adicionarFotosAnuncio(
  db: Client,
  tenant: { id: string; slug: string },
  anuncianteId: string,
  propertyId: string,
  corpo: unknown,
): Promise<{ fotos: { path: string; pathSm: string; url: string }[] }> {
  const anuncio = await buscarAnuncioDoAnunciante(db, tenant.id, anuncianteId, propertyId)
  if (!anuncio) throw createError({ statusCode: 404, statusMessage: 'Anúncio não encontrado.' })
  // Encerrado (alugado/vendido) não volta: a edição é recusada em PUT e o upload também, senão sobrariam
  // arquivos que nenhum plano cita, contando no teto de 15 e sem ninguém para apagá-los.
  if (anuncio.situacao === 'encerrado') throw createError({ statusCode: 409, statusMessage: 'Anúncio encerrado; crie um novo.' })

  const pronto = prepararFotos((corpo as { fotos?: unknown } | null)?.fotos)
  if (!pronto.ok) throw invalido(pronto.erro)

  const manter = lerManter((corpo as { manter?: unknown } | null)?.manter)

  const citadas = new Set((anuncio.pendencia?.fotos ?? []).flatMap((f) => (f.origem === 'pendente' ? [f.path, f.pathSm] : [])))
  const soltas = (await arquivosPendentes(db, tenant.slug, propertyId)).filter((c) => !citadas.has(c))
  const largadas = manter ? soltas.filter((c) => !manter.has(c)) : []
  await apagarPendentes(db, largadas)
  const ficam = soltas.filter((c) => !largadas.includes(c) && !c.includes('@sm.')).length
  if (ficam + pronto.fotos.length > FOTOS_ANUNCIO_MAX) {
    throw invalido(`Um anúncio aceita até ${FOTOS_ANUNCIO_MAX} fotos. Remova alguma antes de enviar mais.`)
  }

  const guardadas = await guardarPendentes(db, tenant.slug, propertyId, pronto.fotos)
  try {
    const urls = await urlsAssinadas(db, guardadas.map((g) => g.path))
    return { fotos: guardadas.map((g) => ({ ...g, url: urls[g.path]! })) }
  } catch (e) {
    await apagarPendentes(db, guardadas.flatMap((g) => [g.path, g.pathSm]))
    throw e
  }
}
