import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { listarMidiasDaVistoria } from '~~/server/utils/gestao-vistoria-midias'
import { exigirModuloVistorias } from '~~/server/utils/gestao-vistorias'

/** Mídias confirmadas da vistoria (e, na saída, as da entrada), sem URL: cada uma é aberta sob demanda. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  const id = idDeRota(getRouterParam(event, 'id'))
  return listarMidiasDaVistoria(ctx, id)
})
