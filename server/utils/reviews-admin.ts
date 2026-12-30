import type { H3Event } from 'h3'
import { sitePremiumAtivo } from '~~/server/utils/entitlement'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Porta de entrada das rotas do site premium no painel (avaliações e a
 * configuração crua): membro do tenant E recurso premium. Sem o recurso, 404 — para esta imobiliária a tela não existe.
 *
 * Checado no servidor, e não só no menu, porque a tabela é escrita pela
 * service_role: um membro que chamasse a API direto gravaria num recurso que a
 * imobiliária não contratou.
 */
export async function exigirAvaliacoes(event: H3Event) {
  const membro = await requireTenantMember(event)
  if (!(await sitePremiumAtivo(membro.tenant.id))) {
    throw createError({ statusCode: 404, statusMessage: 'Recurso não disponível.' })
  }
  return membro
}

/** Id da rota. Fora do formato vira 404 aqui, e não erro 22P02 do Postgres (500). */
export function idDaAvaliacao(event: H3Event): string {
  const id = getRouterParam(event, 'id') || ''
  if (!UUID.test(id)) throw createError({ statusCode: 404, statusMessage: 'Avaliação não encontrada.' })
  return id
}
