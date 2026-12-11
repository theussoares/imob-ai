import { slugCanonicoDoBairro } from '~~/shared/utils/neighborhood'
import { catalogoBairrosOuVazio } from '~~/server/utils/bairros'

/**
 * URL antiga de bairro → 301 para a do bairro canônico.
 *
 * `/imoveis/bairro/bela-vista-da-laga` existiu (o sitemap e o Google a viram)
 * enquanto o cadastro tinha "BELA VISTA DA LAGA". Depois do runbook de bairros
 * ela some, e sem isto responderia 404 em vez de levar à página que a substituiu.
 *
 * Só alias REGISTRADO redireciona (ver `slugCanonicoDoBairro`). Slug sem alias
 * segue para a página, que decide 200 ou 404 como antes.
 *
 * Middleware, e não a própria página, porque o 301 precisa sair antes do SSR, e
 * a página não lê a tabela de bairros. Prefixo `00-` pelo mesmo motivo do
 * `00-legacy-urls.ts`: rodar antes do `tenant.ts` não importa aqui (o tenant é
 * resolvido na mão), mas antes do `agents.ts` sim, ou um pedido de markdown
 * receberia a página em vez do redirect.
 */
const PREFIXO = '/imoveis/bairro/'

export default defineEventHandler(async (event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return
  const [path = '/', query] = (event.path || '').split('?')
  if (!path.startsWith(PREFIXO)) return
  const slug = path.slice(PREFIXO.length).replace(/\/+$/, '')
  if (!slug || slug.includes('/')) return

  const tenant = event.context.tenant ?? (await resolveTenantForHost(getHostname(event)))
  if (!tenant) return

  const catalogo = await cached(tenantCacheKey(tenant.id, 'bairros:catalogo'), () =>
    catalogoBairrosOuVazio(serviceSupabase(), tenant.id),
  )
  const destino = slugCanonicoDoBairro(slug, catalogo)
  if (!destino) return
  return sendRedirect(event, `${PREFIXO}${destino}${query ? `?${query}` : ''}`, 301)
})
