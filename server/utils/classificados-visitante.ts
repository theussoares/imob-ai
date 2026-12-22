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
 * as duas releem o mesmo. A tabela não tem `tenant_id` de propósito (0082).
 */
const cacheSal = new Map<string, string>()
/** Só para teste: o cache vive no módulo e atravessaria bancos diferentes. */
export function limparCacheDoSal() {
  cacheSal.clear()
}

export async function salDoDia(db: SupabaseClient, dia: string): Promise<string> {
  const guardado = cacheSal.get(dia)
  if (guardado) return guardado
  const sal = await salDoBanco(db, dia)
  // Só o dia corrente interessa: o cache não cresce. É por instância; o banco continua sendo a fonte da verdade.
  cacheSal.clear()
  cacheSal.set(dia, sal)
  return sal
}

async function salDoBanco(db: SupabaseClient, dia: string): Promise<string> {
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
 * O IP e o user-agent entram só no hash e nunca são gravados nem logados. O sal
 * muda todo dia; com o sal antigo apagado (o cron diário apaga os de antes de
 * ontem, tarefa 11) não dá para ligar o visitante de hoje ao de ontem. Enquanto
 * o sal existir, quem o tiver consegue refazer o hash: a garantia é do apagamento.
 * Conta "pessoas por dia", não "pessoas".
 *
 * `chaveIp` é um segundo hash, sem o user-agent, só para o limite por IP: trocar
 * o user-agent muda o visitante, mas não a chave (ver 0082).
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
): Promise<{ visitante: string; dia: string; chaveIp: string | null } | null> {
  const userAgent = getHeader(event, 'user-agent')
  if (ehRobo(userAgent)) return null

  const dia = diaBrasilia(agora)
  const ip = clientIpFrom((nome) => getHeader(event, nome))
  const sal = await salDoDia(db, dia)
  const chave = ip ? rateLimitIpKey(ip) : ''
  const visitante = createHash('sha256').update(`${sal}:${chave}:${userAgent}`).digest('hex')
  const chaveIp = ip ? createHash('sha256').update(`${sal}:${chave}`).digest('hex') : null
  return { visitante, dia, chaveIp }
}
