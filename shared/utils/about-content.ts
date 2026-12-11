import type {
  AboutBlock,
  AboutGalleryImage,
  AboutLogoItem,
  AboutPageContent,
  AboutStatItem,
  AboutTestimonialItem,
  AboutValueItem,
} from '~~/shared/models/about-page'
import { ABOUT_BLOCK_TYPES } from '~~/shared/models/about-page'

/** Página é editada por vez, não é feed: teto generoso evita rolagem infinita no painel. */
export const ABOUT_BLOCKS_MAX = 30

/** Cada carrossel (galeria/logos) tem teto próprio, menor: são itens dentro de UM bloco. */
export const GALLERY_IMAGES_MAX = 12
export const LOGOS_MAX = 10

/**
 * Tetos dos blocos com itens. Números: 4 cabem numa faixa sem quebrar no
 * desktop — o quinto já é enchimento. Compromissos: acima de 4, ninguém lê.
 * Depoimentos: 6 fecham duas fileiras de 3 na grade.
 */
export const STATS_MAX = 4
export const VALUES_MAX = 4
export const TESTIMONIALS_MAX = 6
export const INSTAGRAM_VIDEOS_MAX = 6

const INSTAGRAM_POST = /^https:\/\/(?:www\.)?instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})\/?(?:[?#].*)?$/

/**
 * Link de post/reel do Instagram → permalink canônico
 * (`https://www.instagram.com/reel/<id>/`). `null` para o resto.
 *
 * Lista fechada de formato porque o link vira `src` de iframe (+ `embed`): um
 * domínio arbitrário aqui seria um iframe de qualquer site no Quem somos. Query
 * (`?igsh=...`, rastreio do app) cai fora; `reels/` vira `reel/`.
 */
export function instagramPermalink(raw: unknown): string | null {
  const m = typeof raw === 'string' ? raw.trim().match(INSTAGRAM_POST) : null
  if (!m) return null
  const tipo = m[1] === 'reels' ? 'reel' : m[1]
  return `https://www.instagram.com/${tipo}/${m[2]}/`
}

const HEADING_MAX = 80
const TEXT_MAX = 4000
const IMAGE_ALT_MAX = 160
const IMAGE_CAPTION_MAX = 160
const STAT_VALUE_MAX = 20
const STAT_LABEL_MAX = 80
const CTA_LABEL_MAX = 40
const TESTIMONIAL_QUOTE_MAX = 600
const TESTIMONIAL_NAME_MAX = 80
const TESTIMONIAL_ROLE_MAX = 80
const VALUE_TITLE_MAX = 60
const VALUE_BODY_MAX = 240

function str(v: unknown, max: number): string {
  return String(v ?? '').trim().slice(0, max)
}

/** Só http(s): toda imagem do bloco vem de upload para o Storage, nunca um esquema executável. */
function httpUrl(v: unknown, max = 2048): string {
  const url = str(v, max)
  return /^https?:\/\//i.test(url) ? url : ''
}

/** Um item `{ url, alt }` de galeria ou de logos — mesma forma, teto de itens diferente. */
function sanitizeImageItems(value: unknown, max: number): { url: string; alt: string }[] {
  if (!Array.isArray(value)) return []
  const out: { url: string; alt: string }[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const url = httpUrl((item as Record<string, unknown>).url)
    if (!url) continue
    out.push({ url, alt: str((item as Record<string, unknown>).alt, IMAGE_ALT_MAX) })
    if (out.length === max) break
  }
  return out
}

/**
 * Itens de um bloco com lista: normaliza cada um e descarta o incompleto, em
 * vez de publicar um número sem legenda ou um depoimento sem autor.
 */
function sanitizeItems<T>(value: unknown, max: number, item: (r: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(value)) return []
  const out: T[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const it = item(raw as Record<string, unknown>)
    if (!it) continue
    out.push(it)
    if (out.length === max) break
  }
  return out
}

function statItem(r: Record<string, unknown>): AboutStatItem | null {
  const value = str(r.value, STAT_VALUE_MAX)
  const label = str(r.label, STAT_LABEL_MAX)
  return value && label ? { value, label } : null
}

function testimonialItem(r: Record<string, unknown>): AboutTestimonialItem | null {
  const quote = str(r.quote, TESTIMONIAL_QUOTE_MAX)
  const authorName = str(r.authorName, TESTIMONIAL_NAME_MAX)
  if (!quote || !authorName) return null
  return { quote, authorName, authorRole: str(r.authorRole, TESTIMONIAL_ROLE_MAX) }
}

function valueItem(r: Record<string, unknown>): AboutValueItem | null {
  const title = str(r.title, VALUE_TITLE_MAX)
  return title ? { title, body: str(r.body, VALUE_BODY_MAX) } : null
}

/**
 * Normaliza um bloco vindo do banco (JSONB) ou do painel.
 *
 * `null` descarta o bloco em vez de recusar a página inteira — um bloco velho
 * de um tipo removido, ou gravado por SQL direto, some sozinho na próxima
 * leitura em vez de derrubar a tela.
 */
function sanitizeBlock(value: unknown): AboutBlock | null {
  if (!value || typeof value !== 'object') return null
  const b = value as Record<string, unknown>
  const type = b.type
  if (!ABOUT_BLOCK_TYPES.includes(type as AboutBlock['type'])) return null

  switch (type as AboutBlock['type']) {
    case 'heading': {
      const text = str(b.text, HEADING_MAX)
      return text ? { type: 'heading', text } : null
    }
    case 'text': {
      const body = str(b.body, TEXT_MAX)
      return body ? { type: 'text', body } : null
    }
    case 'image': {
      const url = httpUrl(b.url)
      return url ? { type: 'image', url, alt: str(b.alt, IMAGE_ALT_MAX), caption: str(b.caption, IMAGE_CAPTION_MAX) } : null
    }
    case 'stat': {
      const it = statItem(b)
      return it ? { type: 'stat', ...it } : null
    }
    case 'stats': {
      const items = sanitizeItems(b.items, STATS_MAX, statItem)
      return items.length ? { type: 'stats', items } : null
    }
    case 'values': {
      const items = sanitizeItems(b.items, VALUES_MAX, valueItem)
      return items.length ? { type: 'values', title: str(b.title, HEADING_MAX), items } : null
    }
    case 'testimonials': {
      const items = sanitizeItems(b.items, TESTIMONIALS_MAX, testimonialItem)
      return items.length ? { type: 'testimonials', items } : null
    }
    case 'banner': {
      const title = str(b.title, HEADING_MAX)
      const imageUrl = httpUrl(b.imageUrl)
      if (!title && !imageUrl) return null
      // Botão só existe com texto E link — metade preenchida vira um botão
      // vazio ou um clique que não leva a lugar nenhum.
      const ctaLabel = str(b.ctaLabel, CTA_LABEL_MAX)
      const ctaHref = str(b.ctaHref, 2048)
      const temCta = ctaLabel && (ctaHref.startsWith('/') || /^https?:\/\//i.test(ctaHref))
      return { type: 'banner', title, imageUrl, ctaLabel: temCta ? ctaLabel : '', ctaHref: temCta ? ctaHref : '' }
    }
    case 'split': {
      const imageUrl = httpUrl(b.imageUrl)
      const title = str(b.title, HEADING_MAX)
      const body = str(b.body, TEXT_MAX)
      if (!imageUrl && !title && !body) return null
      const imagePosition = b.imagePosition === 'left' ? 'left' : 'right'
      return { type: 'split', imageUrl, imageAlt: str(b.imageAlt, IMAGE_ALT_MAX), title, body, imagePosition }
    }
    case 'gallery': {
      const images = sanitizeImageItems(b.images, GALLERY_IMAGES_MAX)
      return images.length ? { type: 'gallery', images: images as AboutGalleryImage[] } : null
    }
    case 'testimonial': {
      const it = testimonialItem(b)
      return it ? { type: 'testimonial', ...it } : null
    }
    case 'logos': {
      const items = sanitizeImageItems(b.items, LOGOS_MAX)
      return items.length ? { type: 'logos', items: items as AboutLogoItem[] } : null
    }
    case 'instagram': {
      const vistos = new Set<string>()
      const urls: string[] = []
      for (const u of Array.isArray(b.urls) ? b.urls : []) {
        const link = instagramPermalink(u)
        if (link && !vistos.has(link)) {
          vistos.add(link)
          urls.push(link)
        }
        if (urls.length === INSTAGRAM_VIDEOS_MAX) break
      }
      return urls.length ? { type: 'instagram', title: str(b.title, HEADING_MAX), urls } : null
    }
    case 'team': {
      // Sempre válido: não guarda conteúdo próprio, só aponta pro carrossel
      // dinâmico de corretores. Título vazio cai no padrão na renderização.
      return { type: 'team', title: str(b.title, HEADING_MAX) }
    }
  }
}

/** Normaliza o conteúdo vindo do banco ou do painel. Nunca lança — sempre volta uma página válida. */
export function sanitizeAboutContent(value: unknown): AboutPageContent {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>).blocks : null
  if (!Array.isArray(raw)) return { blocks: [] }
  const blocks: AboutBlock[] = []
  for (const item of raw) {
    const bloco = sanitizeBlock(item)
    if (bloco) blocks.push(bloco)
    if (blocks.length === ABOUT_BLOCKS_MAX) break
  }
  return { blocks }
}

/**
 * A página tem o mínimo para ir ao ar: um texto ou um "texto + imagem" que
 * sobreviva à sanitização.
 *
 * Existe porque o interruptor aceitava publicar com zero blocos, e aí o site
 * mostrava o parágrafo genérico de fallback — exatamente a página rala que o 404
 * de `quem-somos.vue` existe para não indexar. Número, logo ou galeria sozinhos
 * não contam: nenhum deles diz quem é a imobiliária.
 *
 * Passa pelo sanitizador, e não olha os campos crus, para concordar com o que o
 * site vai de fato renderizar: um bloco de texto só com espaços é descartado lá,
 * e contá-lo aqui liberaria publicar uma página vazia.
 */
export function aboutTemConteudoMinimo(value: unknown): boolean {
  return sanitizeAboutContent(value).blocks.some(
    (b) => b.type === 'text' || (b.type === 'split' && !!(b.title || b.body)),
  )
}
