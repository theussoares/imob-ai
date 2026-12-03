import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { iniciarMidia } from '~~/server/utils/gestao-vistoria-midias'
import { exigirModuloVistorias } from '~~/server/utils/gestao-vistorias'

/** Reserva a mídia (id gerado no aparelho) e devolve a URL de upload direto ao Storage. */
export default defineEventHandler(async (event) => {
  // Flag antes do id: sem ela, até o 400 diria que a rota existe.
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  const id = idDeRota(getRouterParam(event, 'id'))
  return iniciarMidia(ctx, id, (await readBody(event)) ?? {})
})
