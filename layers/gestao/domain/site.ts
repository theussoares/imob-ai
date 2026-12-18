import type { TenantSettingsInput } from '~~/shared/models/tenant'

/**
 * O que a tela «Site» do gestão pode gravar. Lista FECHADA, e é ela — não a tela — que decide: o endpoint
 * recorta o corpo por estas chaves antes de validar, então um PUT direto não consegue passar `brandPrimary`,
 * `aiTone`, `portalEnabled`, `creci` ou `name` por aqui.
 *
 * Por que importa: a permissão `site` vai para a Recepção e o Jurídico, que não têm `admin`. Cores da marca,
 * tom da IA, recursos contratados e dados cadastrais ficam em Configurações, que exige `admin`. Se a rota do
 * site aceitasse o `TenantSettingsInput` inteiro (como o `/api/admin/tenant`), `site` valeria `admin` por baixo
 * dos panos.
 *
 * Fora de propósito: `siteLayout` (segue em Configurações, com `admin`, junto da prévia do layout) e
 * `aboutContent`/`aboutEnabled` (a tela «Quem somos» ainda não migrou).
 */
export const CAMPOS_SITE = [
  'siteTheme',
  'headerStyle',
  'logoUrl',
  'logoDarkUrl',
  'faviconUrl',
  'heroTitle',
  'heroSubtitle',
  'heroImage',
  'heroImagePosition',
  'heroCtaLabel',
  'heroCtaHref',
  'whatsapp',
  'phone',
  'email',
  'city',
  'state',
  'addressStreet',
  'addressNumber',
  'addressComplement',
  'addressNeighborhood',
  'addressZip',
  'latitude',
  'longitude',
  'footerText',
  'footerLinks',
  'footerPages',
  'instagram',
] as const satisfies readonly (keyof TenantSettingsInput)[]

export type CampoSite = (typeof CAMPOS_SITE)[number]
export type DadosSite = Pick<TenantSettingsInput, CampoSite>

/** Recorta o corpo pelas chaves permitidas. Chave ausente continua ausente: `undefined` não vira coluna no UPDATE. */
export function escolherCamposSite(corpo: unknown): DadosSite {
  const saida: Record<string, unknown> = {}
  if (!corpo || typeof corpo !== 'object') return saida as DadosSite
  const c = corpo as Record<string, unknown>
  for (const k of CAMPOS_SITE) if (c[k] !== undefined) saida[k] = c[k]
  return saida as DadosSite
}

/** Campos que guardam URL de imagem, e o bucket de onde ela pode vir. */
export const CAMPOS_IMAGEM_SITE: Record<'logoUrl' | 'logoDarkUrl' | 'faviconUrl' | 'heroImage', 'tenant-logos' | 'tenant-hero'> = {
  logoUrl: 'tenant-logos',
  logoDarkUrl: 'tenant-logos',
  faviconUrl: 'tenant-logos',
  heroImage: 'tenant-hero',
}

/**
 * A URL de imagem é do storage DESTA imobiliária (ou está vazia, ou não mudou)? Sem isto, quem tem `site`
 * poderia apontar a logo para qualquer endereço da internet: o site passaria a carregar, em toda página de
 * todo visitante, uma imagem que o dono do endereço pode trocar quando quiser (rastreio, conteúdo impróprio).
 * O `/api/admin/tenant` aceitava qualquer texto; aqui o envio passa pelo servidor, que devolve a URL, então
 * exigir o prefixo não custa nada a quem usa a tela.
 *
 * `atual` é aceita como está: imobiliária antiga com logo em outro lugar não fica impedida de salvar o resto.
 */
export function urlImagemDoTenant(valor: unknown, o: { bucket: string; slug: string; supabaseUrl: string; atual: string | null }): boolean {
  if (valor === null || valor === '') return true
  if (typeof valor !== 'string') return false
  if (valor === o.atual) return true
  const prefixo = `${o.supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${o.bucket}/${o.slug}/`
  // Formato EXATO que `caminhoImagemSite` gera. `startsWith` sozinho deixava passar `%2e%2e/` (o navegador
  // normaliza para a pasta de outra imobiliária) e sufixo com `,`/`>`: o hero entra cru no cabeçalho HTTP
  // `Link` do preload, e um sufixo assim injetaria um segundo preload apontando para fora.
  if (!valor.startsWith(prefixo)) return false
  return /^(logo|logo-escura|favicon|hero)-\d+\.(png|jpg|webp)$/.test(valor.slice(prefixo.length))
}

/**
 * Instagram: `@perfil` ou `perfil` viram o link; o resto precisa ser http(s). O valor vira `<a href>` no rodapé
 * de todos os layouts e `sameAs` do JSON-LD: `@olmi` cru viraria link relativo quebrado, e `javascript:` não
 * pode ser gravado por quem só tem `site`. `null` = inválido; string vazia = limpar.
 */
export function normalizarInstagram(v: unknown): string | null | undefined {
  if (v === undefined) return undefined
  if (v === null) return ''
  if (typeof v !== 'string') return null
  const t = v.trim()
  if (!t) return ''
  if (/^https?:\/\//i.test(t)) return t
  const perfil = t.replace(/^@/, '')
  return /^[A-Za-z0-9._]{1,30}$/.test(perfil) ? `https://instagram.com/${perfil}` : null
}
