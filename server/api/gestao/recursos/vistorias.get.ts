import { vistoriasAtiva } from '~~/server/utils/entitlement'
import { requireGestaoMember } from '~~/server/utils/gestao-auth'

/**
 * O módulo de vistorias está ligado para a imobiliária do membro (`tenant_features`)? O layout do /gestao
 * pergunta antes de mostrar o item «Vistorias» e a etapa 6 antes de trocar o registro antigo pelo módulo.
 *
 * Mesma escolha de `recursos/portal`: autenticado, porque a flag diz o que a imobiliária contratou e não pode
 * ser lida de fora; sem cache, porque o suporte liga e tem de valer na hora. Não é o controle de acesso: cada
 * rota de `vistorias*` repete `exigirModuloVistorias` e responde 404 sem a flag.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  setHeader(event, 'Cache-Control', 'no-store')
  return { ativo: await vistoriasAtiva(ctx.membro.tenantId) }
})
