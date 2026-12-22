import { requireAnunciante } from '~~/server/utils/classificados-auth'
import { excluirContaAnunciante } from '~~/server/utils/classificados-conta'

/** Exclusão da própria conta (LGPD). Tenant e anunciante vêm da sessão, sem corpo nem id de rota. */
export default defineEventHandler(async (event) => {
  const { user, tenant, anunciante } = await requireAnunciante(event)
  await excluirContaAnunciante(serviceSupabase(), { id: tenant.id, slug: tenant.slug }, user.id, anunciante.id)
  return { ok: true }
})
