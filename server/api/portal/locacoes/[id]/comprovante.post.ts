import { ehIdDeLocacao } from '~~/server/mappers/gestao-locacao'
import { corpoDe, iniciarComprovante } from '~~/server/utils/portal-arquivos'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'

/**
 * Passo 1 do envio do comprovante: confere o arquivo declarado e a cobrança e devolve a URL de upload ao
 * Storage. O arquivo sobe direto (limite de corpo da função da Vercel: 4,5 MB); `comprovante/confirmar` fecha.
 */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  if (!ehIdDeLocacao(id)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return iniciarComprovante(ctx, id, corpoDe(await readBody(event)))
})
