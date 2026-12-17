import { requireAnunciante } from '~~/server/utils/classificados-auth'
import { criarAnuncioDaSessao } from '~~/server/utils/classificados-anuncios'

/** Cria o anúncio em análise. Regras (e-mail confirmado, limite de 3) em `classificados-anuncios.ts`. */
export default defineEventHandler(async (event) => {
  const sessao = await requireAnunciante(event)
  const anuncio = await criarAnuncioDaSessao(serviceSupabase(), sessao, await readBody(event))
  setResponseStatus(event, 201)
  return anuncio
})
