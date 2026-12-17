import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createHash, randomBytes } from 'node:crypto'
import { diaBrasilia } from '~~/shared/models/classificados'
import { ehRobo } from '~~/shared/utils/classificados-rastreio'
import { clientIpFrom, rateLimitIpKey } from '~~/server/utils/request-ip'

/**
 * Sal do dia (dia de Brasília), criado na primeira leitura.
 *
 * Insert com `on conflict do nothing` e releitura, e não "ler e depois inserir":
 * duas requisições simultâneas na virada do dia gerariam dois sais, e cada
 * visitante ganharia dois hashes no mesmo dia. A PK em `dia` deixa um vencer e
 * as duas releem o mesmo. A tabela não tem `tenant_id` de propósito (0077).
 */
export async function salDoDia(db: SupabaseClient, dia: string): Promise<string> {
  const ler = async () => {
    const { data, error } = await db.from('classificados_sal').select('sal').eq('dia', dia).maybeSingle()
    if (error) throw error
    return (data as { sal: string } | null)?.sal ?? null
  }
  const existente = await ler()
  if (existente) return existente

  // PK simples (não parcial): `ignoreDuplicates` vira `on conflict (dia) do nothing`, que o Postgres infere.
  const { error } = await db
    .from('classificados_sal')
    .upsert({ dia, sal: randomBytes(32).toString('hex') }, { onConflict: 'dia', ignoreDuplicates: true })
  if (error) throw error
  const sal = await ler()
  if (!sal) throw new Error('sal do dia não encontrado depois de gravar')
  return sal
}

/**
 * Quem é o visitante HOJE: `sha256(sal do dia : IP (/64 no IPv6) : user-agent)`.
 *
 * O IP e o user-agent entram só no hash e nunca são gravados nem logados. Como o
 * sal muda todo dia e o do dia velho pode ser apagado, não dá para ligar o
 * visitante de hoje ao de ontem: conta "pessoas por dia", não "pessoas".
 * Alternativa descartada: cookie ou storage (a política promete que nada fica no
 * aparelho). Custo: quem troca de rede no meio do dia conta duas vezes.
 *
 * `null` para robô (inclui a prévia de link do WhatsApp). Sem IP identificável o
 * hash sai só do user-agent: o contador fica subestimado, nunca ligado a outro.
 */
export async function visitanteDoDia(
  event: H3Event,
  db: SupabaseClient,
  agora: Date = new Date(),
): Promise<{ visitante: string; dia: string } | null> {
  const userAgent = getHeader(event, 'user-agent')
  if (ehRobo(userAgent)) return null

  const dia = diaBrasilia(agora)
  const ip = clientIpFrom((nome) => getHeader(event, nome))
  const sal = await salDoDia(db, dia)
  const visitante = createHash('sha256')
    .update(`${sal}:${ip ? rateLimitIpKey(ip) : ''}:${userAgent}`)
    .digest('hex')
  return { visitante, dia }
}
