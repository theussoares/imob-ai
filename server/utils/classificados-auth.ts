import type { H3Event } from 'h3'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database.types'
import { buscarAnunciantePorUsuario } from '~~/server/repositories/classificados.repository'

/**
 * Usuário logado (Bearer) no site de classificados. Ainda NÃO é anunciante: o
 * cadastro (`/api/classificados/cadastro`) precisa deste passo antes de existir
 * a linha em `classificados_anunciantes`.
 *
 * O tenant vem do host (`useTenantContext`), nunca do body: aceitar
 * `tenantId` do request deixaria qualquer conta do pool do Supabase Auth, que é
 * o mesmo do /admin e da Área do Cliente, agir em outro tenant.
 *
 * Ordem: token, depois usuário, depois a flag. A flag vem por último porque a
 * resposta 404 não deve ser a primeira coisa que um chamador anônimo aprende
 * sobre o tenant.
 */
export async function requireUsuarioClassificados(event: H3Event) {
  const authHeader = getHeader(event, 'authorization') || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  if (!token) {
    logWarn('classificados.rejected', { reason: 'missing_token', path: event.path })
    throw createError({ statusCode: 401, statusMessage: 'Não autenticado.' })
  }

  const config = useRuntimeConfig()
  const client = createClient<Database>(
    segredoDeRuntime(config.public.supabaseUrl, 'SUPABASE_URL'),
    segredoDeRuntime(config.public.supabaseKey, 'SUPABASE_KEY'),
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  )
  const {
    data: { user },
    error,
  } = await client.auth.getUser(token)
  if (error || !user) {
    // Sem e-mail nem id de usuário no registro (regra de log do projeto).
    logWarn('classificados.rejected', { reason: 'invalid_token', path: event.path })
    throw createError({ statusCode: 401, statusMessage: 'Sessão inválida ou expirada.' })
  }

  const tenant = useTenantContext(event)
  await exigirClassificados(tenant.id)
  return { user, tenant }
}

/**
 * Usuário logado E cadastrado como anunciante deste tenant. Quem tem conta no
 * pool mas nunca se cadastrou aqui (por exemplo, cliente da Área do Cliente)
 * recebe 403: a conta existe, a permissão não.
 *
 * Quem chama usa `anunciante.id` para escopar a query por `anunciante_id`; o id
 * de anunciante nunca vem do request.
 */
export async function requireAnunciante(event: H3Event) {
  const { user, tenant } = await requireUsuarioClassificados(event)
  const anunciante = await buscarAnunciantePorUsuario(serviceSupabase(), tenant.id, user.id)
  if (!anunciante) {
    logWarn('classificados.rejected', { reason: 'not_anunciante', path: event.path, tenant: tenant.slug })
    throw createError({ statusCode: 403, statusMessage: 'Esta conta não tem cadastro de anunciante.' })
  }
  return { user, tenant, anunciante }
}
