import { listActiveProperties } from '~~/server/repositories/property.repository'
import { sitemapUrls, sitemapXml } from '~~/server/utils/sitemap'

/** Sitemap dinâmico por host (tenant). */
export default defineEventHandler(async (event) => {
  const origin = getRequestURL(event, { xForwardedHost: true, xForwardedProto: true }).origin

  // Domínio-raiz da plataforma: a landing é uma página só, então o sitemap
  // completo dela tem uma URL. O que faltava no institucional era o llms.txt.
  if (event.context.platformRoot) {
    setHeader(event, 'content-type', 'application/xml; charset=utf-8')
    return sitemapXml([{ loc: `${origin}/`, priority: '1.0' }])
  }

  const tenant = useTenantContext(event)
  const list = await cached(tenantCacheKey(tenant.id, 'properties:active'), () =>
    listActiveProperties(publicSupabase(), tenant.id),
  )

  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=600')
  return sitemapXml(sitemapUrls(origin, tenant, list))
})
