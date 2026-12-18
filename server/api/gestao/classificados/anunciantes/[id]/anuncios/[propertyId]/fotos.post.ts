import { adicionarFotosEmNome, exigirModeracao } from '~~/server/utils/classificados-moderacao'
import { requireGestaoMember } from '~~/server/utils/gestao-auth'

/** Corpo `{ fotos: [{ url, urlSm }] }`, até 4 por requisição, como o upload do anunciante. Tenant do contexto; anunciante e anúncio da URL. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModeracao(await requireGestaoMember(event))
  return adicionarFotosEmNome(ctx, idDeRota(getRouterParam(event, 'id')), idDeRota(getRouterParam(event, 'propertyId'), 'ID do anúncio'), await readBody(event))
})
