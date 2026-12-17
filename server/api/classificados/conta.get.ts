import { requireAnunciante } from '~~/server/utils/classificados-auth'

/**
 * A conta de quem está logado. `emailConfirmado` vem do Auth: o painel do anunciante
 * só libera o envio para análise depois dele (spec, "Abuso de formulário").
 */
export default defineEventHandler(async (event) => {
  const { user, anunciante } = await requireAnunciante(event)
  return { anunciante, emailConfirmado: !!user.email_confirmed_at }
})
