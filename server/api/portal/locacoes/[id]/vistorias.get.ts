import { ehIdDeLocacao } from '~~/server/mappers/gestao-locacao'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'
import { listarVistoriasPortal } from '~~/server/utils/portal-vistorias'

/**
 * Vistorias publicadas da locação, no papel de `?papel=` (conferido contra o vínculo). Fiador recebe lista
 * vazia; sem vínculo, sem a flag `vistorias` ou id malformado, o mesmo 404 de locação inexistente.
 */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  if (!ehIdDeLocacao(id)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  const { papel } = getQuery(event)
  return listarVistoriasPortal(ctx, id, papel)
})
