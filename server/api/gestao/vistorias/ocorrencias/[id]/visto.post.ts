import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModuloVistorias, marcarOcorrenciaVistaDaSessao } from '~~/server/utils/gestao-vistorias'

/** «Marcar como visto». Sem corpo: quem viu sai da sessão, e o segundo clique não troca quem viu primeiro. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  return marcarOcorrenciaVistaDaSessao(ctx, idDeRota(getRouterParam(event, 'id')))
})
