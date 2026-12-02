/**
 * Token de ACESSO do painel em modo `http`: só em memória (variável de módulo).
 *
 * Alternativa descartada: `localStorage`/`sessionStorage` — qualquer script na página (XSS, extensão)
 * leria o token e abriria o painel. Para o F5 não derrubar o login, o que persiste é o refresh token,
 * num cookie `HttpOnly` que o JavaScript não lê (`server/utils/gestao-cookie.ts`). Ao recarregar,
 * `renovarSessao()` troca o cookie por um token de acesso novo.
 *
 * O refresh token nunca passa por aqui: o navegador não renova sozinho (rotacionaria o token e
 * invalidaria o cookie); quem renova é o servidor, em `/api/gestao/auth/renovar`.
 *
 * O `session_id` do JWT atravessa a renovação, então o 2º fator cumprido continua valendo.
 */

let acesso: string | null = null
/** Epoch em segundos em que `acesso` vence (null = desconhecido). */
let venceEm: number | null = null
/** Renovação em andamento: chamadas simultâneas esperam a mesma, para não rotacionar o refresh duas vezes. */
let renovando: Promise<'ok' | 'recusada' | 'sem-rede'> | null = null

/** Renova antes de vencer, com folga para a requisição não chegar com o token já expirado. */
const FOLGA_S = 60

export const tokenAtual = (): string | null => acesso

export async function guardarTokens(t: { accessToken: string; expiresAt?: number | null }): Promise<void> {
  acesso = t.accessToken
  venceEm = t.expiresAt ?? null
}

/** Troca o cookie de refresh por um token de acesso novo. `false` = sem sessão (nunca lança). */
export const renovarSessao = async (): Promise<boolean> => (await renovar()) === 'ok'

/**
 * A renovação dizendo POR QUE falhou: `recusada` (o servidor respondeu: cookie vencido, sessão revogada) ou
 * `sem-rede`. O app de campo reaberto sem rede precisa da diferença: na primeira manda ao login, na segunda
 * espera o sinal firmar.
 */
export function renovar(): Promise<'ok' | 'recusada' | 'sem-rede'> {
  renovando ??= (async () => {
    try {
      const r = await $fetch<{ accessToken: string; expiresAt: number | null }>('/api/gestao/auth/renovar', { method: 'POST' })
      await guardarTokens(r)
      return 'ok' as const
    } catch (e) {
      // Só a resposta do servidor apaga o token. Sem rede o token antigo fica: o vistoriador sem sinal no
      // subsolo perderia a sessão e cairia no login com 2º fator ao achar sinal, no meio da vistoria. Se o
      // token já venceu, o servidor responde 401 e o caminho normal segue.
      if ((e as { response?: unknown })?.response === undefined) return 'sem-rede' as const
      acesso = null
      venceEm = null
      return 'recusada' as const
    } finally {
      renovando = null
    }
  })()
  return renovando
}

export async function tokenVigente(): Promise<string | null> {
  if (!acesso) return null
  if (venceEm !== null && venceEm - Date.now() / 1000 < FOLGA_S) await renovarSessao()
  return acesso
}

/** Esquece o token desta aba sem revogar a sessão no servidor: ver `reconectarSessao` (a sessão é de outra pessoa). */
export function soltarToken(): void {
  acesso = null
  venceEm = null
}

export async function limparTokens(): Promise<void> {
  const t = acesso
  acesso = null
  venceEm = null
  // Apaga o cookie e revoga a sessão no servidor; falha de rede não pode impedir o "Sair" local.
  await $fetch('/api/gestao/auth/sair', { method: 'POST', headers: t ? { authorization: `Bearer ${t}` } : {} }).catch(() => {})
}
