import { idDeConsulta, reutilizarConsulta } from '~~/server/utils/gestao-leituras'

/** «Usar a consulta já feita»: não chama a Rede Busca, não cobra, registra a finalidade nova. */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  const consulta = await reutilizarConsulta(ctx, idDeConsulta(getRouterParam(event, 'id')), await readBody(event))
  return { consulta }
})
