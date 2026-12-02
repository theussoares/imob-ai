import type { SupabaseClient } from '@supabase/supabase-js'
import { transicionar } from '~~/layers/gestao/domain/vistoria-estados'
import { ciclosComPrazoVencido, gravarDecurso, registrarEvento } from '~~/server/repositories/gestao-vistoria.repository'
import { vistoriasAtiva } from '~~/server/utils/entitlement'
import { errMessage, logError } from '~~/server/utils/log'

/**
 * Decurso do prazo de ciência (spec 2026-12-02): publicada cujo prazo venceu sem resposta do inquilino vira
 * `aprovada_por_decurso`, com evento do `sistema`. Chamado pelo cron diário (`server/api/cron/leads-parados.get.ts`).
 *
 * A tela não espera o cron: `estadoEfetivo` já mostra o decurso no instante em que o prazo vence. O cron
 * materializa o estado para o filtro do painel e para o histórico ter a data, e a decisão continua em
 * `transicionar` (a mesma regra que recusa o aceite fora do prazo), não numa segunda cópia aqui.
 *
 * Roda sem tenant e sem usuário, com a service_role: a busca é a única consulta sem `tenant_id`, e toda escrita
 * usa o tenant da linha lida. Tenant com a flag `vistorias` desligada não é tocado (recurso novo vai à produção
 * desligado, e develop e produção dividem o banco); a flag é lida uma vez por tenant por execução.
 */

type Db = SupabaseClient

export const LOTE_DECURSO = 200
/** Teto de lotes por execução: o que sobrar vai no dia seguinte, sem estourar o tempo da função da Vercel. */
const MAX_LOTES = 25

const SISTEMA = { tipo: 'sistema' as const, id: null, nome: 'Sistema (prazo de ciência)' }

export async function aplicarDecurso(db: Db, agora: Date): Promise<{ aprovadas: number }> {
  const flags = new Map<string, Promise<boolean>>()
  const ligada = (t: string) => {
    if (!flags.has(t)) flags.set(t, vistoriasAtiva(t))
    return flags.get(t)!
  }
  let aprovadas = 0
  let depoisDe: string | null = null
  for (let lote = 0; lote < MAX_LOTES; lote++) {
    const linhas = await ciclosComPrazoVencido(db, agora.toISOString(), depoisDe, LOTE_DECURSO)
    if (!linhas.length) break
    depoisDe = linhas.at(-1)!.id
    for (const l of linhas) {
      try {
        if (!(await ligada(l.tenantId))) continue
        if (!transicionar(l.ciclo, 'decurso', SISTEMA, agora).ok) continue
        // Conflito = o inquilino respondeu entre a leitura e a gravação: o aceite (ou a contestação) vale.
        if ((await gravarDecurso(db, l.tenantId, l.id, l.versao)) === 'conflito') continue
      } catch (e) {
        // Antes da gravação: a vistoria continua publicada e entra na próxima execução; as outras seguem.
        logError('gestao.vistoria.decurso', { tenantId: l.tenantId, vistoriaId: l.id, motivo: errMessage(e) })
        continue
      }
      aprovadas++
      try {
        // O prazo vai nos dados para o histórico mostrar quando a ciência valeu, não só quando o cron passou.
        await registrarEvento(db, l.tenantId, { vistoriaId: l.id, locacaoId: l.locacaoId, tipo: 'aprovada_por_decurso', ator: SISTEMA, dados: { prazoAte: l.ciclo.prazoAte } })
      } catch (e) {
        // Depois da gravação o cron não volta a esta linha (ela já não está publicada), então o evento perdido
        // fica perdido. O desfecho não depende dele: `desfechoDe` data o decurso pelo prazo. O que se perde é
        // só a linha do histórico, e este log é o rastro dela.
        logError('gestao.vistoria.decurso_sem_evento', { tenantId: l.tenantId, vistoriaId: l.id, prazoAte: l.ciclo.prazoAte, motivo: errMessage(e) })
      }
    }
    if (linhas.length < LOTE_DECURSO) break
  }
  return { aprovadas }
}
