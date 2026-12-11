import { dataValida } from './premium-site'
import { REVIEW_SOURCES, REVIEW_STATUSES, type ReviewInput } from '~~/shared/models/review'

/**
 * "Maria da Silva Souza" → "Maria S.". Primeiro nome e a inicial do último.
 *
 * A prova social não precisa do nome inteiro, e o nome inteiro de um cliente
 * no HTML público é dado pessoal indexável por busca. Nome de uma palavra só
 * fica como está ("Joana").
 */
export function nomeAbreviado(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  if (partes.length <= 1) return partes[0] ?? ''
  const ultimo = partes.at(-1)!
  return `${partes[0]} ${ultimo.charAt(0).toLocaleUpperCase('pt-BR')}.`
}

/**
 * Valida e normaliza o corpo do painel. Devolve a mensagem do primeiro erro
 * em vez de lançar: quem chama decide o status HTTP.
 */
export function lerReview(raw: unknown): { ok: true; review: ReviewInput } | { ok: false; erro: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, erro: 'Dados inválidos.' }
  const b = raw as Record<string, unknown>
  const authorName = typeof b.authorName === 'string' ? b.authorName.trim() : ''
  const body = typeof b.body === 'string' ? b.body.trim() : ''
  const rating = Number(b.rating)
  const reviewedOn = dataValida(b.reviewedOn)
  const source = REVIEW_SOURCES.includes(b.source as never) ? (b.source as ReviewInput['source']) : 'manual'
  const status = REVIEW_STATUSES.includes(b.status as never) ? (b.status as ReviewInput['status']) : 'pending'

  if (!authorName || authorName.length > 80) return { ok: false, erro: 'Informe o nome de quem avaliou (até 80 caracteres).' }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, erro: 'A nota vai de 1 a 5.' }
  if (!body || body.length > 2000) return { ok: false, erro: 'Informe o texto da avaliação (até 2.000 caracteres).' }
  if (!reviewedOn) return { ok: false, erro: 'Informe a data da avaliação.' }
  // Data no futuro é erro de digitação, e publicada viraria "avaliado em 2027".
  if (reviewedOn > new Date().toISOString().slice(0, 10)) return { ok: false, erro: 'A data da avaliação não pode ser futura.' }

  return { ok: true, review: { authorName, rating, body, reviewedOn, source, status } }
}
