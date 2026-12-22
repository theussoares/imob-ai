import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModeracao, recusar } from '~~/server/utils/classificados-moderacao'

/** Recusa o anúncio novo, ou só a edição pendente de um anúncio no ar. `{ motivo }` obrigatório (até 500 caracteres). */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModeracao(await requireGestaoMember(event))
  return recusar(ctx, idDeRota(getRouterParam(event, 'id')), await readBody(event))
})
