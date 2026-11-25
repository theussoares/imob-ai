import { idDeLocacao } from '~~/server/utils/gestao-locacao-servico'
import { revogarAcesso } from '~~/server/utils/gestao-portal-acesso'

/** Revoga o acesso desta pessoa à locação. O cadastro do cliente e os outros contratos dele ficam. */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  return revogarAcesso(ctx, idDeLocacao(getRouterParam(event, 'id')), getRouterParam(event, 'vinculoId') ?? '')
})
