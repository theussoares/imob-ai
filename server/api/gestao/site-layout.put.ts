import { exigirPermissao, requireGestaoMember } from '~~/server/utils/gestao-auth'
import { updateTenantSettings } from '~~/server/repositories/tenant.repository'
import { auditarConfig } from '~~/server/utils/gestao-auditoria-config'
import { layoutEfetivo, type SiteLayout } from '~~/shared/models/site-layout'

/**
 * Troca o layout do site público pelo painel de gestão (`admin`, o mesmo das
 * Configurações). O seletor morava em `/admin/site`, mas o /admin está sendo
 * descontinuado: deixar a escolha lá seria criar mais uma tela para migrar.
 *
 * Endpoint próprio, e não um campo a mais em `configuracoes.put`: aquelas
 * configurações vivem em `gestao_settings`, e o layout é `tenants.site_layout`,
 * que o SSR lê a cada requisição. Misturar os dois faria um erro de validação
 * de comissão barrar a troca de layout, e vice-versa.
 *
 * Só aceita layout PRONTO (`layoutEfetivo(v) === v`): gravar um que ainda não
 * está pronto faria o site cair silenciosamente na Vitrine, e o painel mostraria
 * uma escolha que o visitante não vê.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  exigirPermissao(ctx, 'admin')
  const body = await readBody<{ siteLayout?: unknown }>(event)

  const pedido = body?.siteLayout
  if (typeof pedido !== 'string' || layoutEfetivo(pedido) !== pedido) {
    throw createError({ statusCode: 422, statusMessage: 'Layout do site inválido.' })
  }
  const siteLayout = pedido as SiteLayout

  await updateTenantSettings(ctx.db, ctx.tenant.id, { siteLayout }, ctx.membro.userId)
  // Limpa o cache desta instância; as outras instâncias da Vercel só largam o tenant antigo
  // no TTL (60s, `server/utils/tenant.ts`), por isso a tela promete "em até 1 minuto".
  await invalidateTenantCache(ctx.tenant.id)
  clearTenantHostCache()
  await auditarConfig(ctx, `Trocou o layout do site para ${siteLayout}`, 'config')
  return { siteLayout }
})
