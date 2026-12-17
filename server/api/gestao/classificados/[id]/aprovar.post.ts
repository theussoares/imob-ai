import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { aprovar, exigirModeracao } from '~~/server/utils/classificados-moderacao'

/** Aprova o anúncio novo ou a edição pendente. 409 sem o número conferido; regras e ordem das escritas em `aprovar`. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModeracao(await requireGestaoMember(event))
  return aprovar(ctx, idDeRota(getRouterParam(event, 'id')), await readBody(event))
})
