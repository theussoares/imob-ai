import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { usoDoPlano } from '~~/server/utils/limites-plano'

/** Uso e limite do plano, para o aviso das telas. Vazio = nada a avisar. */
export default defineEventHandler(async (event) => {
  const { tenant } = await requireGestaoMember(event)
  return { uso: await usoDoPlano(tenant.id) }
})
