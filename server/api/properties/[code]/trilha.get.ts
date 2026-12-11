import { listActivePropertyCards } from '~~/server/repositories/property.repository'
import { trilhaDoImovel, type TrilhaDoImovel } from '~~/shared/utils/property-trilha'

/**
 * Os degraus do meio da trilha do imóvel (tipo e bairro), decididos sobre o
 * catálogo. Mesmo cache dos semelhantes (`properties:cards`): não é consulta
 * nova ao banco, e o HTML da página do imóvel continua sem o catálogo.
 *
 * `null` quando o código não está no catálogo ativo: a página fica com a
 * trilha de reserva (pretensão), que não depende de nada.
 */
export default defineEventHandler(async (event): Promise<TrilhaDoImovel | null> => {
  const tenant = useTenantContext(event)
  const chave = (getRouterParam(event, 'code') || '').trim().toLowerCase()

  const catalogo = await cached(tenantCacheKey(tenant.id, 'properties:cards'), () =>
    listActivePropertyCards(serviceSupabase(), tenant.id),
  )
  const alvo = catalogo.find((c) => c.code.toLowerCase() === chave)
  return alvo ? trilhaDoImovel(alvo, catalogo) : null
})
