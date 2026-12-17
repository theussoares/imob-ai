import { requireAnunciante } from '~~/server/utils/classificados-auth'
import { listarAnunciosDaSessao } from '~~/server/utils/classificados-anuncios'

/** Os anúncios do anunciante logado. Tenant e anunciante vêm da sessão; não há parâmetro de dono. */
export default defineEventHandler(async (event) => listarAnunciosDaSessao(serviceSupabase(), await requireAnunciante(event)))
