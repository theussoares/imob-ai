/**
 * Proxy de imagens do Storage por `/img/<bucket>/<caminho>`.
 *
 * Por quê: as fotos saíam em `*.supabase.co/storage/v1/object/public/...`, URL que qualquer site pode usar
 * num <img>. Copiaram o catálogo de um tenant para apresentá-lo a outro cliente e as fotos vinham do NOSSO
 * Storage, sem custo nenhum para o copiador. Servindo pelo nosso domínio dá para recusar quem pede de outro site.
 *
 * Alternativa descartada: Image Transformations do Supabase (`/render/image`). Já estourou a cota da conta uma
 * vez (ver `supabaseRenderImage`), e um proxy que só repassa o objeto não gasta transformação.
 *
 * Limite assumido: isto barra o embed em outro site, não quem baixa a foto e a sobe de novo.
 */

/** Só buckets públicos de imagem do site. Qualquer outro (documentos, vistorias) nunca passa por aqui. */
export const IMG_PROXY_BUCKETS = ['property-images', 'tenant-logos', 'tenant-hero'] as const

const STORAGE_PUBLIC = '/storage/v1/object/public/'

export function parseImgPath(raw: string): { bucket: string; objectPath: string } | null {
  const clean = raw.replace(/^\/+/, '')
  const slash = clean.indexOf('/')
  if (slash <= 0) return null
  const bucket = clean.slice(0, slash)
  const objectPath = clean.slice(slash + 1)
  if (!(IMG_PROXY_BUCKETS as readonly string[]).includes(bucket)) return null
  // `..` e barra invertida: o caminho vira parte de uma URL do Storage; nada de sair do bucket.
  if (!objectPath || objectPath.split('/').some((p) => p === '..' || p === '.') || objectPath.includes('\\')) return null
  return { bucket, objectPath }
}

/**
 * Pedido de imagem vindo de OUTRO site? Só recusa quando o navegador diz que é de outro site
 * (`Sec-Fetch-Site: cross-site`, ou `Referer` de host que não é nosso). Sem nenhum dos dois (curl, WhatsApp,
 * Google, abrir a imagem direto) passa: recusar o desconhecido quebraria prévia de link e SEO.
 */
export function isHotlink(
  headers: { referer?: string; secFetchSite?: string; secFetchDest?: string },
  ownHost: string,
  allowedHosts: string[] = [],
): boolean {
  const own = (h: string) => h === ownHost || allowedHosts.includes(h)
  if (headers.referer) {
    try {
      return !own(new URL(headers.referer).hostname)
    } catch {
      return true
    }
  }
  return headers.secFetchSite === 'cross-site' && headers.secFetchDest === 'image'
}

/** Troca a URL pública do Storage pela do proxy, em qualquer texto (HTML, payload do Nuxt, JSON de API). */
export function rewriteStorageUrls(text: string, supabaseUrl: string): string {
  if (!supabaseUrl) return text
  return text.split(`${supabaseUrl.replace(/\/$/, '')}${STORAGE_PUBLIC}`).join('/img/')
}

/** `NUXT_IMG_PROXY_TENANTS=demo,outro` — vazio desliga para todos. */
export function imgProxyEnabledFor(slug: string | undefined, list: string): boolean {
  if (!slug) return false
  return list.split(',').map((s) => s.trim()).filter(Boolean).includes(slug)
}
