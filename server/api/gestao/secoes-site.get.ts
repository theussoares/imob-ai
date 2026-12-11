import { exigirPermissao, requireGestaoMember } from '~~/server/utils/gestao-auth'
import { secoesDoSiteLiberadas } from '~~/server/utils/entitlement'
import { getSiteSections } from '~~/server/repositories/tenant.repository'

/**
 * Interruptores das seções do site (fase 3) para a tela de Configurações.
 *
 * Devolve o gravado CRU e, à parte, o que a plataforma liberou: a tela só
 * mostra as liberadas. Mesmo perfil das Configurações (`admin`) — mudar o
 * desenho do site é decisão de quem administra, não de quem atende.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  exigirPermissao(ctx, 'admin')
  const [secoes, liberadas] = await Promise.all([
    getSiteSections(ctx.db, ctx.tenant.id),
    secoesDoSiteLiberadas(ctx.tenant.id),
  ])
  return { secoes, liberadas }
})
