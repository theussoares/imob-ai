import type { H3Event } from 'h3'
import { secoesPremiumAtivas } from '~~/server/utils/entitlement'
import { PREMIUM_SECTIONS, type PremiumSection } from '~~/shared/models/premium-site'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Porta de entrada das rotas do site premium no painel: membro do tenant E o
 * recurso avulso da seção (`secao`), ou de alguma seção quando a rota serve a
 * todas (a configuração crua). Sem o recurso, 404 — para esta imobiliária a
 * tela não existe.
 *
 * Checado no servidor, e não só no menu, porque `tenant_reviews` é escrita pela
 * service_role: um membro que chamasse a API direto gravaria num recurso que a
 * imobiliária não contratou.
 */
export async function exigirSitePremium(event: H3Event, secao?: PremiumSection) {
  const membro = await requireTenantMember(event)
  const ativas = await secoesPremiumAtivas(membro.tenant.id)
  const vale = secao ? ativas[secao] : PREMIUM_SECTIONS.some((s) => ativas[s])
  if (!vale) throw createError({ statusCode: 404, statusMessage: 'Recurso não disponível.' })
  return { ...membro, secoesAtivas: ativas }
}

/** Rotas de avaliação: só com o recurso `avaliacoes`. */
export const exigirAvaliacoes = (event: H3Event) => exigirSitePremium(event, 'reviews')

/** Id da rota. Fora do formato vira 404 aqui, e não erro 22P02 do Postgres (500). */
export function idDaAvaliacao(event: H3Event): string {
  const id = getRouterParam(event, 'id') || ''
  if (!UUID.test(id)) throw createError({ statusCode: 404, statusMessage: 'Avaliação não encontrada.' })
  return id
}
