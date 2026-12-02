import { getHostname } from '~~/server/utils/tenant'
import { isAdminHost } from '~~/shared/utils/admin-host'
import { safeBrandColor, DEFAULT_BRAND_COLOR } from '~~/shared/utils/brand-color'

/**
 * SPIKE (Task 12 de vistorias) — descartável. Manifest do /gestao no domínio PÚBLICO.
 *
 * O ponto que o spike quer provar: o `<link rel="manifest">` pode ser FIXO no HTML
 * (`/gestao/manifest.webmanifest`), porque o que varia por cliente é o conteúdo do manifest,
 * e ele continua sendo esta rota dinâmica. O HTML do shell, então, pode ser estático e ir para
 * o precache sem perder o nome e a cor da imobiliária — a objeção da spec de 09/09 era ao
 * `render:html` condicionado ao host, não ao manifest dinâmico.
 */
export default defineEventHandler((event) => {
  if (isAdminHost(getHostname(event))) {
    throw createError({ statusCode: 404, statusMessage: 'O /gestao não mora no host do painel.' })
  }

  const tenant = event.context.tenant as { name?: string; brandPrimary?: string | null } | undefined
  const nome = tenant?.name?.trim() || null

  setHeader(event, 'content-type', 'application/manifest+json; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=3600')

  return {
    id: '/gestao/',
    name: nome ? `Gestão · ${nome}` : 'Gestão',
    short_name: 'Gestão',
    lang: 'pt-BR',
    start_url: '/gestao/vistorias',
    scope: '/gestao/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: tenant ? safeBrandColor(tenant.brandPrimary) : DEFAULT_BRAND_COLOR,
    icons: [
      { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
})
