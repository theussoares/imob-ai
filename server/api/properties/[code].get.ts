import { getPropertyByCode } from '~~/server/repositories/property.repository'

/**
 * Detalhe de um imóvel por código — query direta, com cache próprio.
 * Antes carregava a lista completa do tenant e fazia `.find()`: com muitos
 * imóveis isso significava desserializar o catálogo inteiro a cada pageview.
 *
 * Sem o captador (`getPropertyByCodeWithCaptador`) por decisão de produto: o
 * site deixou de apresentar o corretor na página do imóvel. Esconder só o
 * componente não bastava — nome, foto, minibio e CRECI continuariam no JSON
 * público e no payload do SSR, visíveis a quem abrir o código da página.
 */
export default defineEventHandler(async (event) => {
  const tenant = useTenantContext(event)
  const code = getRouterParam(event, 'code')
  if (!code) throw createError({ statusCode: 400, statusMessage: 'Código inválido.' })

  const property = await cached(
    tenantCacheKey(tenant.id, `property:${code.toLowerCase()}`),
    () => getPropertyByCode(serviceSupabase(), tenant.id, code),
  )
  if (!property) throw createError({ statusCode: 404, statusMessage: 'Imóvel não encontrado.' })
  return property
})
