import { cabecalhoValido, temaValido } from '~~/shared/models/site-theme'
import type { Database, Json } from '~~/shared/types/database.types'
import type { HeroImagePosition, Tenant, TenantSettingsInput } from '~~/shared/models/tenant'
import { sanitizeFooterLinks } from '~~/shared/utils/footer-links'
import { sanitizeFooterPageOverrides } from '~~/shared/utils/footer-pages'
import { sanitizeAboutContent } from '~~/shared/utils/about-content'
import { sanitizeSeoPages } from '~~/shared/utils/seo-pages'
import { sanitizePremiumSite } from '~~/shared/utils/premium-site'
import { sanitizeSiteSections } from '~~/shared/utils/site-sections'
import { sanitizeGoogleBusinessUrl, sanitizeOpeningHours } from '~~/shared/utils/opening-hours'

type TenantRow = Database['public']['Tables']['tenants']['Row']
type TenantUpdate = Database['public']['Tables']['tenants']['Update']

/**
 * As colunas de `tenants` que o papel `anon` pode ler — e, por isso, as únicas
 * que a resolução de tenant seleciona (ela roda com a anon key).
 *
 * A lista é o contrato com a migration 0047, que faz `grant select (...)` por
 * coluna: pedir uma coluna fora do grant não devolve nulo, derruba a query com
 * `permission denied`, e a resolução de tenant é o que serve TODA página de
 * TODO cliente. Por isso a lista é a fonte do tipo abaixo (o mapper não
 * compila lendo coluna que não está aqui) e há um teste que a compara com o
 * grant da migration (`test/server/tenant-colunas-publicas.test.ts`).
 *
 * Fora de propósito: `updated_by` (id de usuário do painel), `ai_tone`
 * (configuração interna) e `created_at`/`updated_at`.
 */
export const TENANT_PUBLIC_COLUMNS = [
  'id', 'slug', 'name', 'tagline', 'active',
  'hero_title', 'hero_subtitle', 'hero_image', 'hero_image_position', 'hero_cta_label', 'hero_cta_href',
  'site_theme', 'header_style',
  'whatsapp', 'phone', 'email', 'creci', 'instagram', 'website',
  'portal_enabled', 'about_enabled',
  'city', 'state', 'address_street', 'address_number', 'address_complement', 'address_neighborhood', 'address_zip',
  'latitude', 'longitude',
  'brand_primary', 'brand_accent', 'whatsapp_button_color', 'logo_url', 'favicon_url',
  'alternate_names', 'footer_text', 'footer_links', 'footer_pages', 'about_content',
  'seo_pages', 'opening_hours', 'google_business_url', 'premium_site', 'site_sections',
] as const satisfies readonly (keyof TenantRow)[]

export type TenantPublicRow = Pick<TenantRow, (typeof TENANT_PUBLIC_COLUMNS)[number]>

/** Para o `.select()` do PostgREST. */
export const TENANT_PUBLIC_SELECT = TENANT_PUBLIC_COLUMNS.join(',')

export function toTenantModel(row: TenantPublicRow): Tenant {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    tagline: row.tagline,
    heroTitle: row.hero_title,
    heroSubtitle: row.hero_subtitle,
    heroImage: row.hero_image,
    heroImagePosition: (row.hero_image_position as HeroImagePosition) || 'right',
    // Normalizado na LEITURA: o valor vira atributo no <html> e escolhe o CSS
    // do site, e `tenants` aceita UPDATE direto pelo PostgREST. Fora da lista
    // cai no clássico, nunca num atributo com texto arbitrário.
    siteTheme: temaValido(row.site_theme),
    headerStyle: cabecalhoValido(row.header_style),
    heroCtaLabel: row.hero_cta_label,
    heroCtaHref: row.hero_cta_href,
    whatsapp: row.whatsapp,
    phone: row.phone,
    email: row.email,
    creci: row.creci,
    portalEnabled: row.portal_enabled ?? false,
    aboutEnabled: row.about_enabled ?? false,
    city: row.city,
    state: row.state,
    addressStreet: row.address_street,
    addressNumber: row.address_number,
    addressComplement: row.address_complement,
    addressNeighborhood: row.address_neighborhood,
    addressZip: row.address_zip,
    latitude: row.latitude,
    longitude: row.longitude,
    brandPrimary: row.brand_primary,
    brandAccent: row.brand_accent,
    whatsappButtonColor: row.whatsapp_button_color,
    logoUrl: row.logo_url,
    faviconUrl: row.favicon_url,
    instagram: row.instagram,
    website: row.website,
    alternateNames: row.alternate_names ?? [],
    footerText: row.footer_text ?? null,
    // Passa pelo saneador na LEITURA também: a coluna é JSONB sem CHECK, então
    // linha gravada antes desta validação existir (ou por SQL direto) não pode
    // colocar um href arbitrário no rodapé público.
    footerLinks: sanitizeFooterLinks(row.footer_links),
    footerPages: sanitizeFooterPageOverrides(row.footer_pages),
    // Mesma razão do footerLinks: saneia também na leitura, para uma linha
    // gravada antes do saneador existir (ou por SQL direto) não quebrar a página.
    aboutContent: sanitizeAboutContent(row.about_content),
    // As três vão inteiras para o HTML e são jsonb/texto sem CHECK: saneia na
    // leitura, como as de cima.
    seoPages: sanitizeSeoPages(row.seo_pages),
    openingHours: sanitizeOpeningHours(row.opening_hours),
    googleBusinessUrl: sanitizeGoogleBusinessUrl(row.google_business_url),
    // A coluna crua. O valor efetivo (sem recurso = tudo desligado) é aplicado
    // em `comLinksEfetivos`, que é quem sabe ler `tenant_features`.
    premiumSite: sanitizePremiumSite(row.premium_site),
    // Idem: a coluna crua; liberação aplicada em `comLinksEfetivos`. Não entra
    // em `toTenantUpdateRow` — quem grava é o /gestao, por rota própria.
    siteSections: sanitizeSiteSections(row.site_sections),
    active: row.active,
  }
}

/** Converte o payload de configurações do painel numa row de atualização. */
export function toTenantUpdateRow(input: TenantSettingsInput): TenantUpdate {
  const row: TenantUpdate = {}
  if (input.name !== undefined) row.name = input.name
  if (input.tagline !== undefined) row.tagline = input.tagline
  if (input.heroTitle !== undefined) row.hero_title = input.heroTitle
  if (input.heroSubtitle !== undefined) row.hero_subtitle = input.heroSubtitle
  if (input.heroImage !== undefined) row.hero_image = input.heroImage
  if (input.heroImagePosition !== undefined) row.hero_image_position = input.heroImagePosition
  if (input.siteTheme !== undefined) row.site_theme = input.siteTheme
  if (input.headerStyle !== undefined) row.header_style = input.headerStyle
  if (input.heroCtaLabel !== undefined) row.hero_cta_label = input.heroCtaLabel
  if (input.heroCtaHref !== undefined) row.hero_cta_href = input.heroCtaHref
  if (input.whatsapp !== undefined) row.whatsapp = input.whatsapp
  if (input.phone !== undefined) row.phone = input.phone
  if (input.email !== undefined) row.email = input.email
  if (input.creci !== undefined) row.creci = input.creci
  if (input.portalEnabled !== undefined) row.portal_enabled = input.portalEnabled
  if (input.aboutEnabled !== undefined) row.about_enabled = input.aboutEnabled
  if (input.city !== undefined) row.city = input.city
  if (input.state !== undefined) row.state = input.state
  if (input.addressStreet !== undefined) row.address_street = input.addressStreet
  if (input.addressNumber !== undefined) row.address_number = input.addressNumber
  if (input.addressComplement !== undefined) row.address_complement = input.addressComplement
  if (input.addressNeighborhood !== undefined) row.address_neighborhood = input.addressNeighborhood
  if (input.addressZip !== undefined) row.address_zip = input.addressZip
  if (input.latitude !== undefined) row.latitude = input.latitude
  if (input.longitude !== undefined) row.longitude = input.longitude
  if (input.brandPrimary !== undefined) row.brand_primary = input.brandPrimary
  if (input.brandAccent !== undefined) row.brand_accent = input.brandAccent
  if (input.whatsappButtonColor !== undefined) row.whatsapp_button_color = input.whatsappButtonColor
  if (input.logoUrl !== undefined) row.logo_url = input.logoUrl
  if (input.faviconUrl !== undefined) row.favicon_url = input.faviconUrl
  if (input.instagram !== undefined) row.instagram = input.instagram
  if (input.website !== undefined) row.website = input.website
  if (input.alternateNames !== undefined) row.alternate_names = input.alternateNames
  if (input.footerText !== undefined) row.footer_text = input.footerText
  // `undefined` não vira coluna no update do PostgREST: salvar outra seção da
  // tela de configurações, sem declarar `aiTone`, não sobrescreve o tom já
  // escolhido pela imobiliária com o default.
  if (input.aiTone !== undefined) row.ai_tone = input.aiTone
  // As casts para Json são o supabase-js exigindo um índice `[key: string]:
  // Json` que os tipos de domínio (FooterLink, AboutPageContent...) não têm por
  // serem interfaces com campos nomeados — a forma real gravada no JSONB já é
  // exatamente esta, o saneador é quem garante isso, não o TypeScript aqui.
  if (input.footerLinks !== undefined) row.footer_links = sanitizeFooterLinks(input.footerLinks) as unknown as Json
  if (input.footerPages !== undefined) row.footer_pages = sanitizeFooterPageOverrides(input.footerPages) as unknown as Json
  if (input.aboutContent !== undefined) row.about_content = sanitizeAboutContent(input.aboutContent) as unknown as Json
  if (input.premiumSite !== undefined) row.premium_site = sanitizePremiumSite(input.premiumSite) as unknown as Json
  return row
}
