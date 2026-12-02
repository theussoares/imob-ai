import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModuloVistorias, listarParaSessao } from '~~/server/utils/gestao-vistorias'

/** Fila do gestão (todas no escopo) ou «Minhas vistorias» do vistoriador: o recorte é do serviço. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  return listarParaSessao(ctx, getQuery(event))
})
