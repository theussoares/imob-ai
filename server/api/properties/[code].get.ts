import { buscarPorCodigoOuEquivalente, getPropertyByCode } from '~~/server/repositories/property.repository'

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

  // Link sem o zero à esquerda (`VD-63` para `VD-063`) devolve o imóvel com o
  // código real, e a página compara com a URL e manda 301 para o canônico.
  // Responder 404 aqui contrariava a spec de SEO: imóvel que está no banco não dá 404.
  //
  // Sem `codigoImovelValido` na entrada, diferente do `/encerrado`: este
  // endpoint serve imóvel ativo, e a coluna `code` é texto livre (o teste de
  // `propertyPath` tem `V.D0013`). Barrar o formato aqui podia derrubar anúncio
  // no ar. A busca por equivalente valida o formato antes da própria query, então
  // código fora de prefixo + número continua custando uma query só, como antes.
  const property = await cached(
    tenantCacheKey(tenant.id, `property:${code.toLowerCase()}`),
    () => {
      const db = serviceSupabase()
      return buscarPorCodigoOuEquivalente(db, tenant.id, code, (c) => getPropertyByCode(db, tenant.id, c))
    },
  )
  if (!property) throw createError({ statusCode: 404, statusMessage: 'Imóvel não encontrado.' })
  return property
})
