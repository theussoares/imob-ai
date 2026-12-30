import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database.types'
import type { UsoRecurso } from '~~/shared/models/planos'
import { toUsoRecurso } from '~~/server/mappers/plano.mapper'

type Client = SupabaseClient<Database>

/**
 * Uso e limite da imobiliária, um item por recurso. Vazio = sem plano registrado.
 *
 * A contagem é a do banco (`uso_do_plano`, 0084), a mesma que o trigger usa para
 * recusar. Contar aqui também daria um aviso de "29 de 30" para quem a trava já
 * barra. Exige a service_role: a função não é executável por mais ninguém.
 */
export async function lerUsoDoPlano(db: Client, tenantId: string): Promise<UsoRecurso[]> {
  const { data, error } = await db.rpc('uso_do_plano', { p_tenant_id: tenantId })
  if (error) throw error
  return (data ?? []).flatMap((r) => toUsoRecurso(r) ?? [])
}
