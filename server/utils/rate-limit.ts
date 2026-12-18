import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database.types'

type Client = SupabaseClient<Database>

/**
 * Limite de envios para formulários públicos, contado NO BANCO.
 *
 * Contador em memória não serve aqui: na Vercel cada requisição pode cair numa
 * instância diferente de lambda, então um Map local só limitaria quem tivesse o
 * azar de repetir a mesma instância (mesmo motivo pelo qual o cache tem TTL
 * curto em vez de confiar em invalidação).
 *
 * Uso — antes de gravar:
 *   await assertSubmitRateLimit(client, {
 *     table: 'leads', tenantId, column: 'phone', value: phone,
 *   })
 */
export async function assertSubmitRateLimit(
  client: Client,
  opts: {
    table: 'leads' | 'portal_document_access' | 'gestao_eventos' | 'classificados_tentativas'
    tenantId: string
    /** Coluna que identifica quem enviou (ex.: telefone). */
    column: string
    value: string
    /** Filtros de igualdade a mais (ex.: só a ação `iniciarComprovante`, só uma locação). */
    where?: Record<string, string>
    /** Coluna de data do registro. Padrão `created_at`; `gestao_eventos` usa `quando`. */
    timeColumn?: string
    /** Janela de tempo considerada. Padrão: 10 min. */
    windowMs?: number
    /** Quantos envios são tolerados na janela. Padrão: 3. */
    max?: number
    /** Mensagem do 429. O padrão fala de formulário, que não serve a todo caso. */
    message?: string
    /**
     * Leitura que falha vira 503 em vez de deixar passar. Para caminho que manda e-mail a um endereço digitado por
     * qualquer um (cadastro e recuperação dos classificados): ali o limite é o que impede bombardear um terceiro, e
     * "na dúvida, passa" com o banco degradado é exatamente quando a rajada chega.
     */
    failClosed?: boolean
  },
): Promise<void> {
  const windowMs = opts.windowMs ?? 10 * 60 * 1000
  const max = opts.max ?? 3
  const since = new Date(Date.now() - windowMs).toISOString()

  // Sem o tipo `Database` só para `classificados_*`: entram nele depois de a migration ser aplicada. As demais
  // tabelas seguem tipadas, para um nome ou coluna errado continuar quebrando o typecheck.
  const origem =
    opts.table === 'classificados_tentativas'
      ? (client as unknown as SupabaseClient).from(opts.table)
      : (client.from(opts.table) as unknown as ReturnType<SupabaseClient['from']>)
  let q = origem
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', opts.tenantId)
    .eq(opts.column, opts.value)
  for (const [coluna, valor] of Object.entries(opts.where ?? {})) q = q.eq(coluna, valor)
  const { count, error } = await q.gte(opts.timeColumn ?? 'created_at', since)

  // Falha na checagem não pode derrubar o formulário do cliente: na dúvida,
  // deixa passar (o limite é anti-abuso, não um controle de acesso). Mas fica
  // registrado — senão a proteção pode estar desligada há semanas sem ninguém ver.
  if (error) {
    logWarn('ratelimit.check_failed', {
      table: opts.table,
      tenant: opts.tenantId,
      reason: error.message,
    })
    if (opts.failClosed) throw createError({ statusCode: 503, statusMessage: 'Não foi possível concluir agora. Tente novamente em instantes.' })
    return
  }
  if ((count ?? 0) >= max) {
    throw createError({
      statusCode: 429,
      statusMessage: opts.message ?? 'Muitas mensagens enviadas. Tente novamente em alguns minutos.',
    })
  }
}

/** Corta e valida o tamanho de um campo de texto vindo de formulário público. */
export function assertMaxLength(value: string, max: number, label: string): void {
  if (value.length > max) {
    throw createError({ statusCode: 422, statusMessage: `${label} excede ${max} caracteres.` })
  }
}
