import { contextoPortal, minhasLocacoes } from '~~/server/utils/portal-gestao'

/**
 * As locações do /gestao às quais o cliente da sessão tem vínculo, uma linha por vínculo.
 * Sem o recurso `gestao` na imobiliária a resposta é `[]`, não 403: a tela mostra «nenhum contrato disponível».
 */
export default defineEventHandler(async (event) => {
  return minhasLocacoes(await contextoPortal(event))
})
