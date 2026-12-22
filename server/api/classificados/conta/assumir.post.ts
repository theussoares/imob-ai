import { aceitarTermos } from '~~/server/repositories/classificados.repository'
import { requireAnunciante } from '~~/server/utils/classificados-auth'

/**
 * Aceite dos termos de quem teve a conta criada em seu nome (cadastro assistido). Só
 * mexe na linha do próprio logado: o anunciante vem da sessão, nunca do corpo.
 * Idempotente: o repository só grava onde o aceite ainda é nulo.
 */
export default defineEventHandler(async (event) => {
  const { tenant, anunciante } = await requireAnunciante(event)
  const body = await readBody<{ aceiteTermos?: unknown }>(event)
  if (body?.aceiteTermos !== true) throw createError({ statusCode: 400, statusMessage: 'É preciso aceitar os termos.' })
  await aceitarTermos(serviceSupabase(), tenant.id, anunciante.id, new Date().toISOString())
  return { ok: true }
})
