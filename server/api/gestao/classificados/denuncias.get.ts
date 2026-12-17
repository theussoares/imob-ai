import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModeracao, listarDenuncias } from '~~/server/utils/classificados-moderacao'

/** Denúncias abertas do tenant, a mais antiga primeiro. */
export default defineEventHandler(async (event) => listarDenuncias(await exigirModeracao(await requireGestaoMember(event))))
