import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModeracao, criarAnuncianteEmNome } from '~~/server/utils/classificados-moderacao'

/** Cadastra um anunciante em nome do proprietário e manda o convite para ele assumir a conta. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModeracao(await requireGestaoMember(event))
  const r = await criarAnuncianteEmNome(ctx, await readBody(event))
  setResponseStatus(event, 201)
  return r
})
