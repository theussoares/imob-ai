import { ehIdDeLocacao, ehUuid } from '~~/server/mappers/gestao-locacao'
import { corpoDe } from '~~/server/utils/portal-arquivos'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'
import { contestarVistoria } from '~~/server/utils/portal-vistorias'

/** Contestação por item, com as fotos já confirmadas. Só o inquilino, dentro do prazo. */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  const vistoriaId = (getRouterParam(event, 'vistoriaId') || '').trim()
  if (!ehIdDeLocacao(id) || !ehUuid(vistoriaId)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return contestarVistoria(ctx, id, vistoriaId, corpoDe(await readBody(event)))
})
