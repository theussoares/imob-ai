/**
 * Mantém `?tenant=` e `?layout=` na URL ao navegar dentro do app, fora de
 * produção.
 *
 * O tenant de desenvolvimento também fica num cookie, mas cookie é compartilhado
 * entre abas: com duas abas abertas em tenants diferentes, a última a carregar
 * venceria nas duas. A query é por aba — preservá-la nos links é o que permite
 * comparar dois clientes lado a lado no mesmo navegador.
 *
 * `?layout=` não tem cookie nenhum (ver `useSiteLayout`): sem isto, o primeiro
 * clique num card levaria a ficha de volta para a Vitrine no meio da revisão.
 */
const PRESERVADAS = ['tenant', 'layout'] as const

export default defineNuxtRouteMiddleware((to, from) => {
  if (!import.meta.dev && !useRuntimeConfig().public.allowTenantSwitch) return

  const faltando: Record<string, string> = {}
  for (const k of PRESERVADAS) {
    const atual = from.query[k]
    if (typeof atual === 'string' && atual && !to.query[k]) faltando[k] = atual
  }
  if (!Object.keys(faltando).length) return

  return navigateTo({ path: to.path, query: { ...to.query, ...faltando }, hash: to.hash })
})
