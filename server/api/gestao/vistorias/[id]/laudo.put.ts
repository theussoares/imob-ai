import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModuloVistorias, gravarLaudo } from '~~/server/utils/gestao-vistorias'

/** Laudo inteiro com a `versao` lida: o aparelho do vistoriador sincroniza assim, sem mescla por item. */
export default defineEventHandler(async (event) => {
  // Flag antes do id: sem ela, até o 400 diria que a rota existe.
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  const id = idDeRota(getRouterParam(event, 'id'))
  const corpo = ((await readBody(event)) ?? {}) as { laudo?: unknown; versao?: unknown }
  return gravarLaudo(ctx, id, corpo.laudo, corpo.versao)
})
