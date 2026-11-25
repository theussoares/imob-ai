import { ehPessoaRef } from '~~/server/mappers/gestao-portal-vinculo'
import { idDeLocacao } from '~~/server/utils/gestao-locacao-servico'
import { liberarAcesso } from '~~/server/utils/gestao-portal-acesso'

/**
 * `{ pessoaRef }`. O papel e o cliente do portal saem do servidor (pessoa da locação e
 * e-mail dela): o corpo só aponta QUAL pessoa, nunca tenant, papel nem usuário.
 * Devolve `{ acessos, emailEnviado, motivoFalha }`: o vínculo vale mesmo se o e-mail falhar.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  const corpo = await readBody<{ pessoaRef?: unknown }>(event)
  if (!ehPessoaRef(corpo?.pessoaRef)) throw createError({ statusCode: 400, statusMessage: 'Pessoa inválida.' })
  return liberarAcesso(ctx, idDeLocacao(getRouterParam(event, 'id')), corpo.pessoaRef)
})
