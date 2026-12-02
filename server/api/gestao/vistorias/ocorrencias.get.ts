import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModuloVistorias, listarOcorrenciasDaSessao } from '~~/server/utils/gestao-vistorias'

/** Fila «Problemas não vistos» (`?naoVistas=1`) e selo da locação (`?locacaoId=`). Só quem gere vistorias. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  return listarOcorrenciasDaSessao(ctx, getQuery(event))
})
