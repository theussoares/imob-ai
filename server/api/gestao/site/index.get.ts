import { CAMPOS_SITE } from '~~/layers/gestao/domain/site'
import { getTenantById } from '~~/server/repositories/tenant.repository'
import { exigirPermissao, requireGestaoMember } from '~~/server/utils/gestao-auth'

/**
 * Os campos do site como estão AGORA no banco, para a tela de edição.
 *
 * Lê do banco e não de `ctx.tenant`: o tenant da sessão vem do cache de 60 s (`server/utils/tenant.ts`), e
 * abrir a tela logo depois de salvar mostraria o valor antigo, parecendo que o salvamento falhou. Devolve só os
 * campos de `CAMPOS_SITE`; o resto do tenant (cores, tom da IA, recursos) não é assunto de quem tem `site`.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  exigirPermissao(ctx, 'site')
  setHeader(event, 'Cache-Control', 'no-store')
  const t = await getTenantById(ctx.db, ctx.tenant.id)
  if (!t) throw createError({ statusCode: 404, statusMessage: 'Imobiliária não encontrada.' })
  const saida: Record<string, unknown> = {}
  for (const k of CAMPOS_SITE) saida[k] = (t as unknown as Record<string, unknown>)[k] ?? null
  return saida
})
