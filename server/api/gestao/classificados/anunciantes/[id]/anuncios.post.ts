import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModeracao, criarAnuncioEmNome } from '~~/server/utils/classificados-moderacao'

/** Cria um anúncio (em análise) para um anunciante do tenant, sem exigir e-mail confirmado nem aceite dos termos. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModeracao(await requireGestaoMember(event))
  const anuncio = await criarAnuncioEmNome(ctx, idDeRota(getRouterParam(event, 'id')), await readBody(event))
  setResponseStatus(event, 201)
  return anuncio
})
