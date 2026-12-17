import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModeracao, filaDeModeracao } from '~~/server/utils/classificados-moderacao'

/**
 * Fila de moderação: anúncios novos e edições de anúncios no ar, com o contato do anunciante e as fotos pendentes
 * em URL assinada. Só a /gestao (dono), do tenant do contexto; regras em `classificados-moderacao.ts`.
 */
export default defineEventHandler(async (event) => filaDeModeracao(await exigirModeracao(await requireGestaoMember(event))))
