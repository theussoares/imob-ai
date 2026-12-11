/**
 * Fecha o editor do site premium para o painel de quem não tem o recurso.
 * Mesmo desenho (e mesma ressalva) de `quem-somos.ts`: é embalagem de produto,
 * não isolamento — o servidor descarta `premiumSite` sem o recurso.
 */
export default defineNuxtRouteMiddleware(async () => {
  if (import.meta.server) return

  const { sitePremium, carregar } = useAdminFeatures()
  await carregar()

  if (!sitePremium.value) return navigateTo('/admin')
})
