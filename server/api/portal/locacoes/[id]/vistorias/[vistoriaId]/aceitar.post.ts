import { ehIdDeLocacao, ehUuid } from '~~/server/mappers/gestao-locacao'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'
import { aceitarVistoria } from '~~/server/utils/portal-vistorias'

/** Aceite expresso. Sem `?papel=`: só o vínculo de inquilino serve, e o serviço o exige por conta própria. */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  const vistoriaId = (getRouterParam(event, 'vistoriaId') || '').trim()
  if (!ehIdDeLocacao(id) || !ehUuid(vistoriaId)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return aceitarVistoria(ctx, id, vistoriaId)
})
