import { ehIdDeLocacao, ehUuid } from '~~/server/mappers/gestao-locacao'
import { corpoDe } from '~~/server/utils/portal-arquivos'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'
import { iniciarMidiaPortal } from '~~/server/utils/portal-vistorias'

/**
 * Passo 1 da foto da contestação: reserva e URL de upload. O arquivo sobe direto ao Storage (limite de corpo
 * da função da Vercel); `midias/<id>/confirmar` confere os bytes.
 */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  const vistoriaId = (getRouterParam(event, 'vistoriaId') || '').trim()
  if (!ehIdDeLocacao(id) || !ehUuid(vistoriaId)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return iniciarMidiaPortal(ctx, id, vistoriaId, corpoDe(await readBody(event)))
})
