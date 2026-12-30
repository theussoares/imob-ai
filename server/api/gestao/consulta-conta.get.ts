import { contaConsulta } from '~~/server/utils/gestao-leituras'

/** Login da Rede Busca da imobiliária, sem a senha. Só `admin`. */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  return { conta: await contaConsulta(ctx) }
})
