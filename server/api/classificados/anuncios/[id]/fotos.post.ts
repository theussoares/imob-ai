import { requireAnunciante } from '~~/server/utils/classificados-auth'
import { adicionarFotosAnuncio } from '~~/server/utils/classificados-fotos'

/**
 * Corpo `{ fotos: [{ url, urlSm }] }` com data URLs, até 4 por requisição. Grava no bucket
 * privado e devolve URL assinada. Tenant e anunciante vêm da sessão, nunca do corpo.
 */
export default defineEventHandler(async (event) => {
  const { tenant, anunciante } = await requireAnunciante(event)
  const id = idDeRota(getRouterParam(event, 'id'))
  return adicionarFotosAnuncio(serviceSupabase(), { id: tenant.id, slug: tenant.slug }, anunciante.id, id, await readBody(event))
})
