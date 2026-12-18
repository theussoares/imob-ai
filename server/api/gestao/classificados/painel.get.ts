import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModeracao } from '~~/server/utils/classificados-moderacao'
import { lerDias, montarPainel } from '~~/server/utils/classificados-metricas'

/** Painel de metas e tráfego (`?dias=7|30`). Só agregados: nenhum hash de visitante nem IP sai daqui. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModeracao(await requireGestaoMember(event))
  return montarPainel(ctx.db, ctx.tenant.id, lerDias(getQuery(event).dias))
})
