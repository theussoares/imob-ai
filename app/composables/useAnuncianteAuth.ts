import type { SupabaseClient, User } from '@supabase/supabase-js'
import type { Anunciante } from '~~/shared/models/classificados'
import { isSessionExpiredError } from '~~/shared/utils/session-error'

let _client: SupabaseClient | null = null
/** Um listener só por página: `useAnuncianteAuth()` é chamado em vários componentes, e cada `init` empilharia outro. */
let _ouvindo = false

/**
 * Client Supabase do ANUNCIANTE, cópia de `getPortalSupabase` com chave própria.
 *
 * `storageKey` separada porque o pool do Auth é um só (painel, Área do Cliente e
 * classificados): com a chave compartilhada, quem abre o site de classificados para
 * conferir o próprio anúncio derrubaria o login do painel no mesmo navegador. Import
 * dinâmico para o bundle do Supabase ficar fora das páginas públicas (SEO).
 *
 * A sessão no localStorage é a única coisa que o site grava no aparelho, e só de quem
 * entra. Visitante que só navega nos anúncios não ganha nada (ver `useClassificadosRastreio`).
 */
export async function getAnuncianteSupabase(): Promise<SupabaseClient> {
  if (_client) return _client
  const { createClient } = await import('@supabase/supabase-js')
  const cfg = useRuntimeConfig()
  _client = createClient(cfg.public.supabaseUrl, cfg.public.supabaseKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // O token do e-mail é consumido pela página de destino, no clique. Detectar aqui criaria a
      // sessão em qualquer rota onde o link caísse (e a prévia do WhatsApp gastaria o link).
      detectSessionInUrl: false,
      storageKey: 'imob-anunciante-auth',
    },
  })
  return _client
}

export function useAnuncianteUser() {
  return useState<User | null>('anunciante-user', () => null)
}

export interface ContaAnunciante {
  anunciante: Anunciante
  emailConfirmado: boolean
}

/** Conta lida de `GET /api/classificados/conta`, guardada na navegação para o middleware não repetir a chamada. */
export function useAnuncianteConta() {
  return useState<ContaAnunciante | null>('anunciante-conta', () => null)
}

export function useAnuncianteAuth() {
  const user = useAnuncianteUser()
  const conta = useAnuncianteConta()

  async function init() {
    if (!import.meta.client) return
    const sb = await getAnuncianteSupabase()
    const { data } = await sb.auth.getSession()
    user.value = data.session?.user ?? null
    if (!_ouvindo) {
      _ouvindo = true
      sb.auth.onAuthStateChange((_evento, sessao) => {
        user.value = sessao?.user ?? null
        if (!sessao) conta.value = null
      })
    }
  }

  async function signIn(email: string, password: string) {
    const sb = await getAnuncianteSupabase()
    const { error } = await sb.auth.signInWithPassword({ email, password })
    if (error) throw error
    const { data } = await sb.auth.getSession()
    user.value = data.session?.user ?? null
    conta.value = null
  }

  async function signOut() {
    const sb = await getAnuncianteSupabase()
    // `scope: 'local'`: o padrão revoga o refresh token em TODOS os aparelhos, e quem sai no
    // computador perderia o login do celular sem saber por quê.
    await sb.auth.signOut({ scope: 'local' })
    user.value = null
    conta.value = null
  }

  async function accessToken(): Promise<string | null> {
    const sb = await getAnuncianteSupabase()
    const { data } = await sb.auth.getSession()
    return data.session?.access_token ?? null
  }

  return { user, init, signIn, signOut, accessToken }
}

/** `$fetch` para `/api/classificados/*` com o token do anunciante. Sessão vencida (401) limpa o login local. */
export async function anuncianteFetch<T>(url: string, opts: Record<string, unknown> = {}): Promise<T> {
  // O Bearer só vai para a nossa API. Uma URL absoluta (ou `//host`) levaria o token da sessão a outro servidor.
  if (!/^\/api\/(?!\/)/.test(url)) throw new Error('anuncianteFetch só aceita caminhos relativos de /api/.')
  const { accessToken, signOut } = useAnuncianteAuth()
  const token = await accessToken()
  const headers = { ...((opts.headers as Record<string, string>) || {}) }
  if (token) headers.Authorization = `Bearer ${token}`
  try {
    return (await $fetch(url, { ...opts, headers })) as T
  } catch (e) {
    if (isSessionExpiredError(e)) {
      await signOut().catch(() => {})
    }
    throw e
  }
}

/** A frase do servidor (`statusMessage`, já em português) ou a de reserva; nunca o texto técnico cru. */
export function mensagemDoErro(e: unknown, reserva: string): string {
  const o = e as { statusMessage?: string; data?: { statusMessage?: string }; statusCode?: number }
  const msg = o?.statusMessage || o?.data?.statusMessage
  return msg && o.statusCode && o.statusCode < 500 ? msg : reserva
}
