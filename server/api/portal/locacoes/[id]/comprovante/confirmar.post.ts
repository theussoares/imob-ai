import { ehIdDeLocacao } from '~~/server/mappers/gestao-locacao'
import { confirmarComprovante, corpoDe } from '~~/server/utils/portal-arquivos'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'

/** Passo 2: o arquivo chegou, os bytes conferem, o comprovante entra `pendente` na cobrança. Devolve a locação do inquilino. */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  if (!ehIdDeLocacao(id)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return confirmarComprovante(ctx, id, corpoDe(await readBody(event)))
})
