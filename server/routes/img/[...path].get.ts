import { IMG_PROXY_BUCKETS, isHotlink, parseImgPath } from '~~/server/utils/img-proxy'

/** Ver `server/utils/img-proxy.ts` para o porquê. */
export default defineEventHandler(async (event) => {
  const parsed = parseImgPath(getRouterParam(event, 'path') ?? '')
  if (!parsed || !IMG_PROXY_BUCKETS.includes(parsed.bucket as never)) throw createError({ statusCode: 404 })

  const config = useRuntimeConfig(event)
  const h = getRequestHeaders(event)
  const hotlink = isHotlink(
    { referer: h.referer, secFetchSite: h['sec-fetch-site'], secFetchDest: h['sec-fetch-dest'] },
    getRequestURL(event).hostname,
    String(config.imgProxyAllowedHosts || '').split(',').map((s) => s.trim()).filter(Boolean),
  )
  // `Vary` porque a resposta muda conforme quem pede; sem ele um cache serviria a foto ao site de fora.
  setResponseHeader(event, 'Vary', 'Referer, Sec-Fetch-Site')
  if (hotlink) {
    setResponseHeader(event, 'Cache-Control', 'no-store')
    throw createError({ statusCode: 403 })
  }

  const supabaseUrl = segredoDeRuntime(config.public.supabaseUrl, 'SUPABASE_URL')
  const upstream = await fetch(
    `${supabaseUrl}/storage/v1/object/public/${parsed.bucket}/${parsed.objectPath.split('/').map(encodeURIComponent).join('/')}`,
  )
  if (!upstream.ok || !upstream.body) throw createError({ statusCode: upstream.status === 404 ? 404 : 502 })
  const type = upstream.headers.get('content-type') ?? ''
  if (!type.startsWith('image/')) throw createError({ statusCode: 404 })

  setResponseHeader(event, 'Content-Type', type)
  setResponseHeader(event, 'X-Content-Type-Options', 'nosniff')
  // Caminho de upload é único por arquivo (troca de foto = caminho novo), então `immutable` é seguro.
  setResponseHeader(event, 'Cache-Control', 'public, max-age=31536000, immutable')
  return sendStream(event, upstream.body)
})
