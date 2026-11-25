import { idDeLocacao } from '~~/server/utils/gestao-locacao-servico'
import { listarAcessos } from '~~/server/utils/gestao-portal-acesso'

/** Quem, nesta locação, tem ou pode ter acesso à Área do Cliente. Exige `convidar`. */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  return listarAcessos(ctx, idDeLocacao(getRouterParam(event, 'id')))
})
