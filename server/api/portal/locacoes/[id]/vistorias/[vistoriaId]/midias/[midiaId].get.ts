import { ehIdDeLocacao, ehUuid } from '~~/server/mappers/gestao-locacao'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'
import { urlDaMidiaPortal } from '~~/server/utils/portal-vistorias'

/**
 * URL assinada de 60 s de uma foto do laudo (ou da contestação, para o inquilino que a enviou). Mídia que o
 * papel não vê responde o mesmo 404 de locação inexistente.
 */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  const vistoriaId = (getRouterParam(event, 'vistoriaId') || '').trim()
  const midiaId = (getRouterParam(event, 'midiaId') || '').trim()
  if (!ehIdDeLocacao(id) || !ehUuid(vistoriaId) || !ehUuid(midiaId)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  const { papel } = getQuery(event)
  return urlDaMidiaPortal(ctx, id, papel, vistoriaId, midiaId)
})
