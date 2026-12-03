import { ehIdDeLocacao, ehUuid } from '~~/server/mappers/gestao-locacao'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'
import { confirmarMidiaOcorrencia } from '~~/server/utils/portal-vistorias'

/** Passo 2: o servidor abre o objeto, confere o formato pelos bytes e grava o hash. Idempotente pelo id. */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  const ocorrenciaId = (getRouterParam(event, 'ocorrenciaId') || '').trim()
  const midiaId = (getRouterParam(event, 'midiaId') || '').trim()
  if (!ehIdDeLocacao(id) || !ehUuid(ocorrenciaId) || !ehUuid(midiaId)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return confirmarMidiaOcorrencia(ctx, id, ocorrenciaId, midiaId)
})
