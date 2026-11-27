import { ehIdDeLocacao } from '~~/server/mappers/gestao-locacao'
import { contextoPortal, detalhe, MSG_LOCACAO_NAO_ENCONTRADA } from '~~/server/utils/portal-gestao'

/**
 * Uma locação, no recorte do papel que o cliente pede em `?papel=`.
 *
 * O papel da query é só QUAL das locações do cliente ele quer abrir (a mesma pessoa pode ser inquilina e
 * fiadora da mesma locação): o recorte sai do papel do VÍNCULO achado no banco, e papel sem vínculo é 404.
 * Id malformado, papel inválido e locação alheia respondem o mesmo 404: nada distingue uma locação que
 * existe de uma que não existe. `ehIdDeLocacao` roda aqui (e de novo em `exigirVinculo`) porque o id do
 * gestão é `L-AAAA-NNNN`, não uuid, e a varredura de `id-de-rota.test.ts` procura a conferência no endpoint.
 */
export default defineEventHandler(async (event) => {
  const ctx = await contextoPortal(event)
  const id = (getRouterParam(event, 'id') || '').trim()
  if (!ehIdDeLocacao(id)) throw createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  const { papel } = getQuery(event)
  return detalhe(ctx, id, papel)
})
