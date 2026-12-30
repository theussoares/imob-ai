import { removerContaConsulta } from '~~/server/utils/gestao-leituras'

/** Remove o login da Rede Busca. Consultas já feitas continuam reaproveitáveis. Só `admin`. */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  await removerContaConsulta(ctx)
  setResponseStatus(event, 204)
  return null
})
