import { CAMPOS_IMAGEM_SITE, escolherCamposSite, normalizarInstagram, urlImagemDoTenant } from '~~/layers/gestao/domain/site'
import { getTenantById, updateTenantSettings } from '~~/server/repositories/tenant.repository'
import { auditarConfig } from '~~/server/utils/gestao-auditoria-config'
import { exigirPermissao, requireGestaoMember } from '~~/server/utils/gestao-auth'

/**
 * Salva o site (aparência, logos, hero, contato, rodapé) pelo painel de gestão.
 *
 * Irmão enxuto de `/api/admin/tenant.put`: o do /admin aceita o `TenantSettingsInput` inteiro de um
 * `tenant_members`; este aceita só `CAMPOS_SITE` de quem tem a permissão `site` (Recepção e Jurídico por
 * padrão, que não têm `admin`). O recorte vem ANTES da validação, para um campo de Configurações nunca
 * chegar a `updateTenantSettings`. Os validadores (`assertTenantSettingsInput`: link do botão do hero que
 * vira `<a href>`, tema, cabeçalho) são os mesmos do /admin.
 *
 * Imagem: só URL do Storage desta imobiliária, ou a que já estava gravada (`urlImagemDoTenant`).
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  exigirPermissao(ctx, 'site')

  const dados = escolherCamposSite(await readBody(event))
  assertTenantSettingsInput(dados)
  if (dados.instagram !== undefined) {
    const ig = normalizarInstagram(dados.instagram)
    if (ig === null) throw createError({ statusCode: 422, statusMessage: 'Instagram inválido. Use @perfil ou o link completo.' })
    dados.instagram = ig || null
  }

  const atual = await getTenantById(ctx.db, ctx.tenant.id)
  if (!atual) throw createError({ statusCode: 404, statusMessage: 'Imobiliária não encontrada.' })
  const supabaseUrl = segredoDeRuntime(useRuntimeConfig().public.supabaseUrl, 'SUPABASE_URL')
  for (const [campo, bucket] of Object.entries(CAMPOS_IMAGEM_SITE) as [keyof typeof CAMPOS_IMAGEM_SITE, string][]) {
    const v = dados[campo]
    if (v === undefined) continue
    if (!urlImagemDoTenant(v, { bucket, slug: ctx.tenant.slug, supabaseUrl, atual: atual[campo] ?? null })) {
      throw createError({ statusCode: 422, statusMessage: 'Imagem inválida. Envie o arquivo pela própria tela.' })
    }
  }

  await updateTenantSettings(ctx.db, ctx.tenant.id, dados, ctx.membro.userId)
  // Mesmas duas limpezas do /admin: o cache desta instância; as outras largam o tenant antigo no TTL (60 s).
  await invalidateTenantCache(ctx.tenant.id)
  clearTenantHostCache()
  await auditarConfig(ctx, 'Editou o site', 'config')
  return { ok: true as const }
})
