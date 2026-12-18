import { anuncioNuncaPublicado } from '~~/server/repositories/classificados.repository'
import { buscarPorCodigoOuEquivalente, getPropertyEncerradoByCode, listActivePropertyCards } from '~~/server/repositories/property.repository'
import { enxugarCards } from '~~/shared/utils/card-photos'
import { codigoImovelValido } from '~~/shared/utils/property-code'
import { similarProperties } from '~~/shared/utils/similar-properties'

/**
 * Imóvel vendido, alugado ou em rascunho, para a página que responde 410.
 *
 * `/api/properties/:code` só enxerga imóvel ativo e dá 404 para o resto, o que
 * diz ao Google "nunca existiu". Aqui o servidor devolve o mínimo para a página
 * se explicar e oferecer alternativas. O `price` lido do banco serve apenas
 * para escolher os semelhantes e não sai na resposta: o valor de um negócio
 * fechado não é dado de vitrine. Rascunho não ganha semelhantes, porque o
 * mapper já escondeu tipo e bairro dele e usá-los aqui vazaria o que se omitiu.
 * Imóvel apagado de vez não tem linha e continua 404. No tenant de classificados, anúncio
 * cuja lateral tem `publicado_em` nulo (recusado ou apagado antes de ir ao ar) também é 404.
 */
export default defineEventHandler(async (event) => {
  const tenant = useTenantContext(event)
  const code = getRouterParam(event, 'code')
  if (!code) throw createError({ statusCode: 400, statusMessage: 'Código inválido.' })
  // Antes do cache e do banco: o cache guarda até `null`, então código aleatório custaria query e entrada.
  if (!codigoImovelValido(code)) throw createError({ statusCode: 404, statusMessage: 'Imóvel não encontrado.' })

  const encerrado = await cached(
    tenantCacheKey(tenant.id, `property-encerrado:${code.toLowerCase()}`),
    // `VD-63` vendido de um `VD-063` responde 410 como o código exato: a página
    // de encerrado não tem canônico para onde redirecionar, mas o 404 diria ao
    // Google que um imóvel ainda no banco nunca existiu.
    async () => {
      const db = serviceSupabase()
      const achado = await buscarPorCodigoOuEquivalente(db, tenant.id, code, (c) => getPropertyEncerradoByCode(db, tenant.id, c))
      // Classificados: anúncio que nunca foi ao ar não "saiu do ar", então é 404, não 410 (ver `anuncioNuncaPublicado`).
      // Dentro do cache: o resultado `null` vale 60 s como qualquer outro, sem ida extra ao banco por requisição.
      if (achado && tenant.classificados && (await anuncioNuncaPublicado(db, tenant.id, achado.propertyId))) return null
      return achado
    },
  )
  if (!encerrado) throw createError({ statusCode: 404, statusMessage: 'Imóvel não encontrado.' })

  const { imovel, referencia } = encerrado
  if (imovel.status === 'draft') return { imovel, semelhantes: [] }

  const catalogo = await cached(tenantCacheKey(tenant.id, 'properties:cards'), () =>
    listActivePropertyCards(serviceSupabase(), tenant.id),
  )
  return { imovel, semelhantes: enxugarCards(similarProperties(referencia, catalogo)) }
})
