import { ehIdDeLocacao, ehUuid } from '~~/server/mappers/gestao-locacao'
import { contextoPortal, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'
import { detalheVistoriaPortal } from '~~/server/utils/portal-vistorias'

/**
 * Laudo e situação de uma vistoria, no recorte do papel. GET com efeito: a primeira leitura do inquilino grava
 * `aberta_pelo_inquilino`, uma vez — é a prova de que ele viu o laudo, e só a leitura real a produz.
 */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  const vistoriaId = (getRouterParam(event, 'vistoriaId') || '').trim()
  if (!ehIdDeLocacao(id) || !ehUuid(vistoriaId)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  const { papel } = getQuery(event)
  return detalheVistoriaPortal(ctx, id, papel, vistoriaId)
})
