import { classificadosAtivo } from '~~/server/utils/entitlement'
import { requireGestaoMember } from '~~/server/utils/gestao-auth'

/**
 * O recurso de classificados está ligado para a imobiliária do membro (`tenant_features`)? Mesma escolha de
 * `recursos/vistorias`: autenticado, porque a flag diz o que foi contratado, e sem cache, porque o suporte liga
 * e tem de valer na hora. Não é o controle de acesso: as rotas de classificados repetem `exigirClassificados`.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  setHeader(event, 'Cache-Control', 'no-store')
  return { ativo: await classificadosAtivo(ctx.membro.tenantId) }
})
