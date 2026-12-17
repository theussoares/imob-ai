import { layoutEfetivo, layoutValido, type SiteLayout } from '~~/shared/models/site-layout'

/**
 * O layout que o site público desenha nesta requisição.
 *
 * Em produção: o escolhido pelo cliente, se já estiver pronto
 * (`SITE_LAYOUT_PRONTO`); senão a Vitrine.
 *
 * Fora de produção (dev e previews da Vercel, o mesmo critério do `?tenant=`):
 * `?layout=editorial|portal` vence, mesmo não pronto. É como o layout em
 * construção é visto e revisado antes de virar a chave, sem gravar nada no
 * banco que develop e produção dividem. A query, e não cookie: é por aba, e
 * `app/middleware/dev-tenant.global.ts` a mantém nos links.
 *
 * Lido da rota, não de estado: o SSR e o navegador chegam ao mesmo valor pela
 * mesma URL, então não há troca de layout na hidratação.
 */
export function useSiteLayout() {
  const tenant = useTenant()
  const route = useRoute()
  const podeTrocar = import.meta.dev || useRuntimeConfig().public.allowTenantSwitch

  return computed<SiteLayout>(() => {
    const q = route.query.layout
    if (podeTrocar && typeof q === 'string' && q) return layoutValido(q)
    return layoutEfetivo(tenant.value?.siteLayout)
  })
}
