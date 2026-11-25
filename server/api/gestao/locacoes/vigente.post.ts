import { abrirVigente } from '~~/server/utils/gestao-locacao-servico'

/** Cadastra contrato já vigente. Tenant, corretor (se perfil corretor) e ator vêm da sessão, nunca do corpo. */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  const criada = await abrirVigente(ctx, await readBody(event))
  setResponseStatus(event, 201)
  return criada
})
