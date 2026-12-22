import { editarAnuncioEmNome, exigirModeracao } from '~~/server/utils/classificados-moderacao'
import { requireGestaoMember } from '~~/server/utils/gestao-auth'

/** Edita o anúncio em nome do anunciante (campos e/ou plano de fotos), com as regras do PUT dele. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModeracao(await requireGestaoMember(event))
  return editarAnuncioEmNome(ctx, idDeRota(getRouterParam(event, 'id')), idDeRota(getRouterParam(event, 'propertyId'), 'ID do anúncio'), await readBody(event))
})
