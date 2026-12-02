import { ehIdDeLocacao } from '~~/server/mappers/gestao-locacao'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'
import { listarOcorrenciasPortal } from '~~/server/utils/portal-vistorias'

/** Os problemas que ESTE inquilino relatou. Sem `?papel=`: só o vínculo de inquilino serve (proprietário e fiador, 404). */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  if (!ehIdDeLocacao(id)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return listarOcorrenciasPortal(ctx, id)
})
