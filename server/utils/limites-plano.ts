import { mensagemLimite, noLimite, type RecursoLimitado, type UsoRecurso } from '~~/shared/models/planos'
import { toUsoRecurso } from '~~/server/mappers/plano.mapper'
import { lerUsoDoPlano } from '~~/server/repositories/plano.repository'
import { limitesAtivos } from '~~/server/utils/entitlement'

/**
 * Limites por plano, do lado do servidor. Quem RECUSA é o trigger da 0084, na
 * mesma transação que grava: é o que segura duas publicações simultâneas. Aqui
 * ficam a tradução do erro dele e a leitura do uso para o aviso.
 */

/** SQLSTATE próprio de `recusar_se_cheio` (0084). */
const LIMITE_ATINGIDO = 'LP001'

/**
 * 422 e não 409: `criarImovel` e `criarLocacao` leem 409 como código repetido e
 * tentam de novo com o número seguinte.
 */
export function erroDeLimite(u: UsoRecurso | null) {
  return createError({
    statusCode: 422,
    statusMessage: u ? mensagemLimite(u) : 'Você chegou ao limite do seu plano. Fale com a Moradi para ampliar.',
    data: { motivo: 'limite_plano' },
  })
}

/** Troca o erro do trigger pela frase da tela. Qualquer outro erro passa direto para quem chamou tratar. */
export function recusarPorLimite(error: unknown): void {
  const e = error as { code?: string; details?: string } | null
  if (e?.code !== LIMITE_ATINGIDO) return
  let detalhe: unknown = null
  try {
    detalhe = JSON.parse(e.details ?? '')
  } catch {
    // Sem detalhe legível a recusa continua valendo, só com a frase genérica.
  }
  throw erroDeLimite(toUsoRecurso(detalhe))
}

/**
 * Uso para o aviso das telas e para as conferências prévias. Vazio quando a trava
 * está desligada, quando não há plano registrado e quando a leitura falha: aqui o
 * erro não bloqueia ninguém, porque a recusa que vale é a do banco.
 */
export async function usoDoPlano(tenantId: string): Promise<UsoRecurso[]> {
  if (!(await limitesAtivos(tenantId))) return []
  try {
    return await lerUsoDoPlano(serviceSupabase(), tenantId)
  } catch (e) {
    logError('limites.leitura_falhou', { tenant: tenantId, reason: errMessage(e) })
    return []
  }
}

/** O recurso esgotado, ou `null` se cabe mais um. Para recusar ANTES de um efeito que o trigger não desfaz. */
export async function recursoEsgotado(tenantId: string, recurso: RecursoLimitado): Promise<UsoRecurso | null> {
  return (await usoDoPlano(tenantId)).find((u) => u.recurso === recurso && noLimite(u)) ?? null
}
