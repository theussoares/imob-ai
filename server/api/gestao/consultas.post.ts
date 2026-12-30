import { consultar } from '~~/server/utils/gestao-leituras'

/**
 * Consulta cadastral na Rede Busca. Só quem tem `consulta`; ator, hora e tenant vêm do
 * servidor. 409 com `consultaExistente` = já consultado em 6 meses: a tela pergunta e
 * reenvia com `confirmarNova` ou chama `reutilizar`.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  const consulta = await consultar(ctx, await readBody(event))
  setResponseStatus(event, 201)
  return { consulta }
})
