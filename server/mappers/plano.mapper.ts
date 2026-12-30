import { PLANOS, RECURSOS_LIMITADOS, type Plano, type RecursoLimitado, type UsoRecurso } from '~~/shared/models/planos'

/**
 * Linha de `uso_do_plano` ou `detail` do erro LP001 (0084) → modelo. Os dois têm
 * as mesmas quatro chaves. `null` para formato desconhecido: banco e código
 * sobem em momentos diferentes, e um recurso novo lá não pode virar frase com
 * "undefined" aqui.
 */
export function toUsoRecurso(v: unknown): UsoRecurso | null {
  if (typeof v !== 'object' || v === null) return null
  const r = v as Record<string, unknown>
  if (!(RECURSOS_LIMITADOS as readonly unknown[]).includes(r.recurso)) return null
  if (!(PLANOS as readonly unknown[]).includes(r.plano)) return null
  if (typeof r.uso !== 'number' || (r.limite !== null && typeof r.limite !== 'number')) return null
  return { recurso: r.recurso as RecursoLimitado, plano: r.plano as Plano, limite: r.limite as number | null, uso: r.uso }
}
