import { layoutDaPrevia, layoutEfetivo, type SiteLayout } from '~~/shared/models/site-layout'

/**
 * O layout que o site público desenha nesta requisição: `?layout=` quando
 * `layoutDaPrevia` o aceita, senão o escolhido pelo cliente (se pronto) ou a
 * Vitrine.
 *
 * Em produção a query vale só para layout pronto: é a prévia do botão "Ver
 * prévia" de Configurações, no gestão. Fora de produção (dev e previews da
 * Vercel, o mesmo critério do `?tenant=`) vale qualquer um, para revisar layout
 * em construção sem gravar no banco que develop e produção dividem.
 *
 * Query, e não cookie: é por aba, não entra na política de privacidade, e
 * `app/middleware/dev-tenant.global.ts` a mantém nos links. Lido da rota, não de
 * estado: SSR e navegador chegam ao mesmo valor pela mesma URL, sem troca de
 * layout na hidratação.
 */
export function useSiteLayout() {
  const tenant = useTenant()
  const route = useRoute()
  const emConstrucao = import.meta.dev || useRuntimeConfig().public.allowTenantSwitch

  const salvo = computed<SiteLayout>(() => layoutEfetivo(tenant.value?.siteLayout))
  const previa = computed(() => layoutDaPrevia(route.query.layout, emConstrucao))
  return computed<SiteLayout>(() => previa.value ?? salvo.value)
}

/**
 * A prévia em curso, ou `null`: só quando a query pede um layout DIFERENTE do
 * que está no ar. É o que acende a faixa "Prévia" e o `noindex`.
 */
export function usePreviaDoLayout() {
  const tenant = useTenant()
  const atual = useSiteLayout()
  return computed<SiteLayout | null>(() =>
    atual.value !== layoutEfetivo(tenant.value?.siteLayout) ? atual.value : null,
  )
}
