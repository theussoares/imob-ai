import { exigirPermissao, requireGestaoMember } from '~~/server/utils/gestao-auth'
import { auditarConfig } from '~~/server/utils/gestao-auditoria-config'
import { secoesDoSiteLiberadas } from '~~/server/utils/entitlement'
import { getSiteSections, setSiteSections } from '~~/server/repositories/tenant.repository'
import { gravarSecoesDoSite } from '~~/shared/utils/site-sections'

/**
 * Liga e desliga as seções do site que a plataforma liberou.
 *
 * O pedido só mexe nas liberadas (`gravarSecoesDoSite`): sem isso, um PUT feito
 * à mão ligaria uma seção não liberada — que não iria ao ar hoje, mas entraria
 * sozinha no dia em que a plataforma liberasse o recurso, sem ninguém do
 * cliente ter visto o interruptor.
 *
 * Invalida o cache do tenant: o site lê as seções na resolução do host (60 s de
 * cache), e quem acabou de ligar quer ver a mudança ao recarregar.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  exigirPermissao(ctx, 'admin')
  const body = await readBody<{ secoes?: unknown }>(event)
  if (!body?.secoes || typeof body.secoes !== 'object') {
    throw createError({ statusCode: 422, statusMessage: 'Envie as seções.' })
  }

  const [atual, liberadas] = await Promise.all([
    getSiteSections(ctx.db, ctx.tenant.id),
    secoesDoSiteLiberadas(ctx.tenant.id),
  ])
  const secoes = gravarSecoesDoSite(atual, body.secoes, liberadas)
  await setSiteSections(ctx.db, ctx.tenant.id, secoes)
  await invalidateTenantCache(ctx.tenant.id)
  await auditarConfig(ctx, 'Alterou as seções do site', 'config')
  return { secoes, liberadas }
})
