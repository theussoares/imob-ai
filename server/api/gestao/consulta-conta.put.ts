import { salvarContaConsulta } from '~~/server/utils/gestao-leituras'

/** Cadastra ou troca o login da Rede Busca. Senha em branco mantém a atual. Só `admin`. */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  return { conta: await salvarContaConsulta(ctx, await readBody(event)) }
})
