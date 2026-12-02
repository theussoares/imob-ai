import { ehIdDeLocacao } from '~~/server/mappers/gestao-locacao'
import { corpoDe, urlDoBoleto } from '~~/server/utils/portal-arquivos'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'

/**
 * URL assinada (60 s) do boleto de uma cobrança. Só o inquilino; o arquivo é o que a cobrança gravada aponta,
 * nunca um id do corpo. POST e não GET porque cada chamada assina um link novo.
 */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  if (!ehIdDeLocacao(id)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return urlDoBoleto(ctx, id, corpoDe(await readBody(event)).cobrancaId)
})
