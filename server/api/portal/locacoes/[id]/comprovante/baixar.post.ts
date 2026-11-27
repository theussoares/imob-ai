import { ehIdDeLocacao } from '~~/server/mappers/gestao-locacao'
import { corpoDe, urlDoComprovante } from '~~/server/utils/portal-arquivos'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'

/** URL assinada (60 s) de um comprovante que o próprio inquilino enviou. O arquivo sai do comprovante gravado, não do corpo. */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  if (!ehIdDeLocacao(id)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  const { cobrancaId, comprovanteId } = corpoDe(await readBody(event))
  return urlDoComprovante(ctx, id, cobrancaId, comprovanteId)
})
