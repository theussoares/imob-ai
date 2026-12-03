import { ehIdDeLocacao } from '~~/server/mappers/gestao-locacao'
import { corpoDe } from '~~/server/utils/portal-arquivos'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'
import { registrarOcorrencia } from '~~/server/utils/portal-vistorias'

/** Registra o problema (só o texto) e avisa a imobiliária; as fotos sobem depois, pelo id devolvido. */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  if (!ehIdDeLocacao(id)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  return registrarOcorrencia(ctx, id, corpoDe(await readBody(event)))
})
