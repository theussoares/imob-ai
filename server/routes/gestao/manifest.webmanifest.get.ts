import { buildGestaoManifest } from '~~/server/utils/pwa'
import { getHostname } from '~~/server/utils/tenant'
import { isAdminHost } from '~~/shared/utils/admin-host'
import { safeBrandColor, DEFAULT_BRAND_COLOR } from '~~/shared/utils/brand-color'

/**
 * Manifest do app do vistoriador: o /gestao instalado no domínio público da imobiliária.
 *
 * Mesmo motivo do manifest do painel para ser rota e não arquivo: o nome e a cor são do cliente. O
 * `<link>` que aponta para cá é fixo e entra pelo cliente, depois da flag de vistorias
 * (`app/composables/usePwaGestao.ts` do layer). A rota em si não confere a flag: lê-la exigiria sessão, e o
 * manifest não diz nada que o HTML público já não diga (nome e cor da imobiliária).
 *
 * O tenant vem do middleware, que roda normalmente aqui (ao contrário do manifest do painel, este não está
 * em `isPwaPath`): o navegador só pede este arquivo de uma página do /gestao que já funcionou, então banco
 * fora derrubaria a página antes de derrubar o manifest.
 *
 * 404 no host do painel: lá o /gestao não mora (`admin-host.ts` manda tudo para `/admin`), e um segundo app
 * instalável na mesma origem do painel confundiria os dois na tela de início.
 */
export default defineEventHandler((event) => {
  if (isAdminHost(getHostname(event))) {
    throw createError({ statusCode: 404, statusMessage: 'Manifest do gestão indisponível no painel.' })
  }

  const tenant = event.context.tenant
  setHeader(event, 'content-type', 'application/manifest+json; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=3600')

  return buildGestaoManifest(tenant?.name ?? null, tenant ? safeBrandColor(tenant.brandPrimary) : DEFAULT_BRAND_COLOR)
})
