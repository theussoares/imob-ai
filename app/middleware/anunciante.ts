import { voltaSegura } from '~~/shared/utils/classificados-painel'
import { anuncianteFetch, useAnuncianteAuth, useAnuncianteConta, type ContaAnunciante } from '~/composables/useAnuncianteAuth'

/**
 * Painel do anunciante: só no navegador, porque a sessão mora no localStorage e o SSR não a enxerga.
 * No servidor a página renderiza o estado "carregando" e o middleware decide na hidratação.
 *
 * Sem sessão vai para o login levando a rota de volta (`volta`, filtrada por `voltaSegura` na chegada).
 * Sessão sem cadastro de anunciante (403 da conta) é conta de outro papel no mesmo pool, por exemplo cliente
 * da Área do Cliente: sai e volta ao login com o motivo, em vez de deixar um painel vazio que parece quebrado.
 *
 * ⚠️ É conveniência de tela, não segurança: quem impede ler ou editar anúncio alheio é `requireAnunciante`
 * nos endpoints, que não dependem desta linha.
 */
export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return

  const { user, init, signOut } = useAnuncianteAuth()
  const conta = useAnuncianteConta()
  if (user.value === null) await init()

  if (!user.value) {
    return navigateTo({ path: '/anunciar/entrar', query: { volta: voltaSegura(to.fullPath) } })
  }
  if (conta.value) return

  try {
    conta.value = await anuncianteFetch<ContaAnunciante>('/api/classificados/conta')
  } catch (e) {
    const status = (e as { statusCode?: number })?.statusCode
    if (status === 403) {
      await signOut().catch(() => {})
      return navigateTo({ path: '/anunciar/entrar', query: { erro: 'nao-anunciante' } })
    }
    if (status === 401) {
      await signOut().catch(() => {})
      return navigateTo({ path: '/anunciar/entrar', query: { erro: 'sessao', volta: voltaSegura(to.fullPath) } })
    }
    // Falha de rede ou 5xx não desloga ninguém: a página mostra o erro dela, com "tentar de novo".
  }
})
