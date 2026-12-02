import type { SupabaseClient, User } from '@supabase/supabase-js'
import { isSessionExpiredError } from '~~/shared/utils/session-error'
import { clearInflight, dedupeInflight, stableKeyPart } from '~~/shared/utils/inflight'

let _client: SupabaseClient | null = null

/**
 * Client Supabase do PORTAL — o do cliente da imobiliária, não o do painel.
 *
 * ⚠️ `storageKey` próprio, e isso não é organização: é o que impede uma sessão
 * de derrubar a outra. O painel usa `imob-admin-auth`; compartilhar a chave
 * faria as duas sessões disputarem o mesmo slot do localStorage no mesmo
 * navegador. O cenário não é hipotético — é a corretora abrindo o portal para
 * conferir como o cliente vê, e perdendo o login do painel ao fazer isso.
 *
 * Carregado sob demanda (import dinâmico) pelo mesmo motivo do painel: o bundle
 * do Supabase não pode entrar nas páginas públicas, que são as que têm SEO.
 */
export async function getPortalSupabase(): Promise<SupabaseClient> {
  if (_client) return _client
  const { createClient } = await import('@supabase/supabase-js')
  const cfg = useRuntimeConfig()
  _client = createClient(cfg.public.supabaseUrl, cfg.public.supabaseKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // O link de convite traz o token na URL e é a página `definir-senha` que
      // o consome, explicitamente. Detectar aqui faria a sessão nascer em
      // qualquer rota onde o link caísse.
      detectSessionInUrl: false,
      storageKey: 'imob-portal-auth',
    },
  })
  return _client
}

/**
 * Área do Cliente em modo demonstração: as telas com o seed do /gestao, sem banco e sem senha.
 *
 * Só existe em `pnpm dev:gestao`, e a trava é dupla de propósito. `portalMock` vem do nuxt.config do layer
 * `gestao`, ligado no build quando o mocker está registrado; mas runtimeConfig público aceita override por
 * variável de ambiente, e um `NUXT_PUBLIC_PORTAL_MOCK=true` esquecido na Vercel abriria a Área do Cliente
 * sem senha. `import.meta.dev` é constante no build: em produção a função vira `false` e os ramos de
 * demonstração abaixo somem do bundle. `test/app/portal-demo.test.ts` cai se alguém tirar essa metade.
 */
export function portalEmDemo(): boolean {
  return import.meta.dev && useRuntimeConfig().public.portalMock === true
}

/** O mocker só intercepta `/api/gestao` (ver o nuxt.config do layer): as rotas do portal moram lá na demonstração. */
const BASE_PORTAL_DEMO = '/api/gestao/portal-demo'

/**
 * Sessão da demonstração. Em `useState`, sem localStorage: recarregar a página entra de novo, e «Sair» vale
 * até a próxima carga. É o bastante para validar telas e não deixa marca no navegador.
 */
const USUARIO_DEMO = { id: 'portal-demo', email: 'demonstracao@exemplo.invalid', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' } as User
const useSaiuDaDemo = () => useState('portal-demo-saiu', () => false)

export function usePortalUser() {
  return useState<User | null>('portal-user', () => null)
}

/** O motivo pelo qual a última tentativa de entrar não deu certo. */
export type PortalAccessDenial = 'nao-e-cliente' | 'desativado' | null

/**
 * Esta conta é cliente ATIVO deste tenant?
 *
 * Espelha o `requirePortalUser` do servidor. A policy `portal_users_read` deixa
 * a pessoa ler só a própria linha, então a consulta já é a checagem — não uma
 * busca que precise ser conferida depois.
 *
 * Devolve o MOTIVO, não um booleano, porque os dois casos exigem frases
 * diferentes na tela: quem é do painel precisa saber que errou de porta, e quem
 * foi desativado precisa saber que deve falar com a imobiliária. "Não foi
 * possível entrar" faria as duas pessoas tentarem a senha de novo para sempre.
 */
export async function portalAccessDenial(tenantId: string): Promise<PortalAccessDenial> {
  if (portalEmDemo()) return null
  const sb = await getPortalSupabase()
  const { data: sessionData } = await sb.auth.getSession()
  const uid = sessionData.session?.user?.id
  if (!uid) return 'nao-e-cliente'

  const { data, error } = await sb
    .from('portal_users')
    .select('id, active')
    .eq('tenant_id', tenantId)
    .eq('user_id', uid)
    .maybeSingle()

  // Erro transitório não vira "sem acesso": deslogar alguém por causa de uma
  // falha de rede é pior que deixar o servidor recusar na próxima chamada, que
  // é o que vai acontecer de qualquer forma.
  if (error) return null
  if (!data) return 'nao-e-cliente'
  if (!data.active) return 'desativado'
  return null
}

/**
 * Nome do cliente, da PRÓPRIA linha de `portal_users` (a policy `portal_users_read` só deixa o cliente ler a
 * dele), para o «Olá, Maria» e para a mensagem de segunda via. Lido aqui, e não posto no payload da locação:
 * o nome é da pessoa, não da locação, e o recorte por papel (`portal-locacao.mapper.ts`) não precisa de mais
 * um campo para guardar. `null` enquanto não leu ou se a leitura falhou: a tela segue sem o nome (a mensagem
 * de segunda via tem frase própria para isso) e nunca cai no e-mail.
 */
export function usePortalNome() {
  const nome = useState<string | null>('portal-nome', () => null)

  async function carregar(tenantId: string | undefined): Promise<void> {
    if (!import.meta.client || nome.value || !tenantId) return
    if (portalEmDemo()) {
      nome.value = 'Visitante'
      return
    }
    try {
      const sb = await getPortalSupabase()
      const { data: sessao } = await sb.auth.getSession()
      const uid = sessao.session?.user?.id
      if (!uid) return
      const { data } = await sb.from('portal_users').select('name').eq('tenant_id', tenantId).eq('user_id', uid).maybeSingle()
      const lido = typeof data?.name === 'string' ? data.name.trim() : ''
      if (lido) nome.value = lido
    } catch {
      // Sem nome a tela funciona igual; a falha de verdade (sessão, rede) aparece na próxima chamada à API.
    }
  }

  return { nome, carregar }
}

export function usePortalAuth() {
  const user = usePortalUser()

  async function init() {
    if (!import.meta.client) return
    if (portalEmDemo()) {
      user.value = useSaiuDaDemo().value ? null : USUARIO_DEMO
      return
    }
    const sb = await getPortalSupabase()
    const { data } = await sb.auth.getSession()
    user.value = data.session?.user ?? null
    sb.auth.onAuthStateChange((_event, session) => {
      user.value = session?.user ?? null
    })
  }

  async function signIn(email: string, password: string) {
    if (portalEmDemo()) {
      useSaiuDaDemo().value = false
      user.value = USUARIO_DEMO
      return
    }
    const sb = await getPortalSupabase()
    const { error } = await sb.auth.signInWithPassword({ email, password })
    if (error) throw error
    const { data } = await sb.auth.getSession()
    user.value = data.session?.user ?? null
  }

  async function signOut() {
    if (portalEmDemo()) {
      useSaiuDaDemo().value = true
      user.value = null
      usePortalNome().nome.value = null
      return
    }
    const sb = await getPortalSupabase()
    // `scope: 'local'` pelo mesmo motivo documentado no painel: o padrão do
    // Supabase revoga os refresh tokens em TODOS os dispositivos. Aqui seria
    // ainda pior — o inquilino sai no computador e cai o acesso do celular,
    // sem nenhuma pista do motivo.
    await sb.auth.signOut({ scope: 'local' })
    user.value = null
    // O próximo a entrar no mesmo aparelho não pode ser cumprimentado pelo nome de quem saiu.
    usePortalNome().nome.value = null
  }

  async function accessToken(): Promise<string | null> {
    if (portalEmDemo()) return null
    const sb = await getPortalSupabase()
    const { data } = await sb.auth.getSession()
    return data.session?.access_token ?? null
  }

  return { user, init, signIn, signOut, accessToken }
}

/** $fetch para os endpoints /api/portal/* com o token do cliente no header. */
export async function portalFetch<T>(url: string, opts: Record<string, unknown> = {}): Promise<T> {
  if (portalEmDemo()) url = url.replace(/^\/api\/portal\//, `${BASE_PORTAL_DEMO}/`)
  const { accessToken } = usePortalAuth()
  const token = await accessToken()
  const headers = { ...((opts.headers as Record<string, string>) || {}) }
  if (token) headers.Authorization = `Bearer ${token}`

  const method = String((opts.method as string | undefined) ?? 'GET').toUpperCase()
  const run = async (): Promise<T> => {
    try {
      return (await $fetch(url, { ...opts, headers })) as T
    } catch (e) {
      if (isSessionExpiredError(e)) usePortalSessionExpired().flag()
      throw e
    }
  }

  if (method === 'GET') {
    const key = `${method}:${url}:${headers.Authorization ?? ''}:${stableOpts(opts)}`
    return dedupeInflight(key, run)
  }

  try {
    return await run()
  } finally {
    clearInflight()
  }
}

function stableOpts(opts: Record<string, unknown>): string {
  const { headers: _headers, ...resto } = opts
  return Object.keys(resto).length ? stableKeyPart(resto) : ''
}
