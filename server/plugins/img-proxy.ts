import { imgProxyEnabledFor, rewriteStorageUrls } from '~~/server/utils/img-proxy'

/**
 * Reescreve as URLs do Storage para `/img/...` nas respostas dos tenants ligados em
 * `NUXT_IMG_PROXY_TENANTS`. Faz na saída (HTML, payload e JSON) em vez de nos mappers porque o mapper
 * não conhece o tenant e as URLs ficam gravadas inteiras no banco: sem migration e reversível limpando a env.
 */
export default defineNitroPlugin((nitro) => {
  const config = useRuntimeConfig()
  const enabled = (event: Parameters<typeof useRuntimeConfig>[0]) =>
    imgProxyEnabledFor((event?.context as { tenant?: { slug?: string } })?.tenant?.slug, String(config.imgProxyTenants || ''))

  nitro.hooks.hook('render:response', (response, { event }) => {
    if (!enabled(event) || typeof response.body !== 'string') return
    response.body = rewriteStorageUrls(response.body, segredoDeRuntime(config.public.supabaseUrl, 'SUPABASE_URL') || '')
  })
  nitro.hooks.hook('beforeResponse', (event, response) => {
    if (!enabled(event) || typeof response.body !== 'string') return
    response.body = rewriteStorageUrls(response.body, segredoDeRuntime(config.public.supabaseUrl, 'SUPABASE_URL') || '')
  })
})
