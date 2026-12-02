import { ehIdDeLocacao } from '~~/server/mappers/gestao-locacao'
import { corpoDe, pedirSegundaViaPortal } from '~~/server/utils/portal-arquivos'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'

/** Pede ao painel a segunda via do boleto vencido. Só o inquilino; pedido repetido devolve o primeiro `pedidoEm`. */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  if (!ehIdDeLocacao(id)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return pedirSegundaViaPortal(ctx, id, corpoDe(await readBody(event)).cobrancaId)
})
