import type { SupabaseClient } from '@supabase/supabase-js'
import { RESERVA_EXPIRA_MS } from '~~/layers/gestao/domain/consulta'
import { encerrarOrfas, expurgarConsultas } from '~~/server/repositories/gestao-consulta.repository'
import { corteDeRetencaoDeConsultas } from '~~/shared/models/consulta'

/**
 * Retenção da consulta cadastral, rodada pelo cron diário (entre tenants).
 *
 * - Expurgo de `CONSULTA_RETENCAO_MESES`: o prazo que a política de privacidade promete.
 * - Reservas órfãs: `em-andamento` mais velho que `RESERVA_EXPIRA_MS` é de uma função
 *   que morreu entre reservar e gravar a resposta. A tela já mostra «não concluída»
 *   (`statusEfetivo`); aqui isso fica gravado, com cobrança `indefinido` para a
 *   conferência da fatura.
 */
export async function aplicarRetencaoConsultas(db: SupabaseClient, agora: Date): Promise<{ expurgadas: number; orfas: number }> {
  const expurgadas = await expurgarConsultas(db, corteDeRetencaoDeConsultas(agora), agora)
  const orfas = await encerrarOrfas(db, new Date(agora.getTime() - RESERVA_EXPIRA_MS).toISOString())
  return { expurgadas, orfas }
}
