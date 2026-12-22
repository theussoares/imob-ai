import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { conferirNumero, exigirModeracao } from '~~/server/utils/classificados-moderacao'

/** Registra que o moderador conferiu o WhatsApp do anúncio (o efetivo, com a edição pendente aplicada). */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModeracao(await requireGestaoMember(event))
  return conferirNumero(ctx, idDeRota(getRouterParam(event, 'id')), await readBody(event))
})
