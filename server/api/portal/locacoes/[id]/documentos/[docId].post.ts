import { ehIdDeLocacao, ehUuid } from '~~/server/mappers/gestao-locacao'
import { urlDoDocumento } from '~~/server/utils/portal-arquivos'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'

/**
 * URL assinada (60 s) de um documento que o painel liberou. `?papel=` diz QUAL das locações do cliente ele
 * abre (como em `[id].get.ts`); só vale o papel que o vínculo no banco confirma. Documento não liberado,
 * financeiro, de outra locação ou na lixeira responde o mesmo 404 de locação inexistente.
 */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  const docId = (getRouterParam(event, 'docId') || '').trim()
  if (!ehIdDeLocacao(id) || !ehUuid(docId)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  const { papel } = getQuery(event)
  return urlDoDocumento(ctx, id, papel, docId)
})
