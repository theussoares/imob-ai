import { ehIdDeLocacao, ehUuid } from '~~/server/mappers/gestao-locacao'
import { corpoDe } from '~~/server/utils/portal-arquivos'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'
import { iniciarMidiaOcorrencia } from '~~/server/utils/portal-vistorias'

/**
 * Passo 1 da foto do problema relatado: reserva e URL de upload. O corpo descreve só o arquivo; o alvo é o
 * relato da rota. `midias/<id>/confirmar` confere os bytes.
 */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  const ocorrenciaId = (getRouterParam(event, 'ocorrenciaId') || '').trim()
  if (!ehIdDeLocacao(id) || !ehUuid(ocorrenciaId)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return iniciarMidiaOcorrencia(ctx, id, ocorrenciaId, corpoDe(await readBody(event)))
})
