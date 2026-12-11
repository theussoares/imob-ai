import { MCMV_PATH, mcmvPublicavel } from '~~/shared/utils/premium-site'
import { dataBr, elegiveisMcmv } from '~~/shared/utils/mcmv'
import type { Tenant } from '~~/shared/models/tenant'
import type { Property } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import { temQuartos } from '~~/shared/models/property'
import { propertyPath } from '~~/shared/utils/property-url'
import { propertyTitle } from '~~/shared/utils/property-title'
import { propertySpecs } from '~~/shared/utils/property-specs'
import { quartosEfetivos } from '~~/shared/utils/quartos'
import { categoryLabel, categorySlug, qualifyingCategories } from '~~/shared/utils/category'
import { qualifyingNeighborhoods } from '~~/shared/utils/neighborhood'

/**
 * Texto do cadastro sem marcação HTML.
 *
 * O llms.txt da demo publicou `<b>negrito</b>` (11/12): o campo é texto livre,
 * e o markdown deixa HTML passar cru para quem lê o arquivo. Tira a tag e
 * mantém o conteúdo; entidades comuns viram o caractere. Não é sanitização de
 * segurança (o arquivo é `text/markdown`, não renderizado aqui): é para o
 * agente ler o que o corretor quis dizer, e não a marcação.
 */
export function textoPuro(texto: string): string {
  return texto
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/**
 * Neutraliza marcação no INÍCIO de linha de um texto que vai para dentro do
 * catálogo markdown.
 *
 * Só início de linha: escapar `-` no meio da frase transformaria
 * "bem-localizada" em "bem\-localizada" na saída, que é pior que o problema.
 *
 * O prompt da IA já proíbe markdown, e isso NÃO basta — prompt não é garantia,
 * e a descrição também pode ter sido digitada à mão pelo corretor.
 *
 * Quantificadores (`#+`, `>+`) são necessários porque markdown permite `##`,
 * `###`, etc., e `[#>*+-]` (classe de um caractere) não casaria `## ` ou `### `.
 * Alternativa descartada: `[#>*+-]` deixaria passar `## Sobre`, reintroduzindo
 * silenciosamente o bug.
 */
export function escaparMarkdown(texto: string): string {
  // Escapar headings, blockquotes e listas com `-*+`: escapar a marcação inteira.
  texto = texto.replace(/^(\s*)(#+|>+|[-*+])(\s)/gm, '$1\\$2$3')

  // Escapar listas numeradas: apenas o PONTO, não o dígito.
  // Em CommonMark apenas pontuação ASCII é escapável; dígito não é.
  // Logo `\1` permaneceria visível no texto publicado e no llms.txt.
  // Escapar o `.` é válido (pontuação escapável) e destrói a sequência `\d+\.`
  // que o parser reconheceria como marcador de lista — o backslash desaparece
  // na renderização, e a descrição fica legível.
  // Alternativa descartada: caractere invisível (zero-width space) — pior porque
  // corrompe a description no llms.txt servido a agentes de IA.
  texto = texto.replace(/^(\s*)(\d+)(\.)(\s)/gm, '$1$2\\$3$4')

  return texto
}

function brl(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
}

function priceLabel(p: Property): string {
  return brl(p.price) + (p.purpose === 'aluguel' ? '/mês' : '')
}

/**
 * Medidas em texto, só as que existem.
 *
 * Antes eram interpoladas cruas, e o llms.txt da Olmi publicava "0 quartos ·
 * 0 m² · 0 vagas" para cadastro incompleto: o agente lia zero como medida. A
 * regra de "zero não é medida" é a mesma da ficha (`propertySpecs`), e o quarto
 * é o efetivo (suítes contam quando quartos ficou zerado).
 */
export function specsLine(p: Property): string {
  if (!temQuartos(p.type)) return p.area > 0 ? `${p.area} m² de área` : ''
  return propertySpecs({ ...p, bedrooms: quartosEfetivos(p) })
    .map((s) => `${s.value} ${s.long}`)
    .join(' · ')
}

function contactBlock(t: Tenant): string {
  const parts: string[] = []
  if (t.whatsapp) parts.push(`WhatsApp: ${t.whatsapp}`)
  if (t.phone) parts.push(`Telefone: ${t.phone}`)
  if (t.email) parts.push(`E-mail: ${t.email}`)
  const local = [t.city, t.state].filter(Boolean).join('/')
  if (local) parts.push(`Local: ${local}`)
  if (t.creci) parts.push(`CRECI: ${t.creci}`)
  return parts.join(' · ')
}

/** Markdown do catálogo completo (home) para consumo por agentes/IA. */
export function tenantCatalogMarkdown(tenant: Tenant, properties: Property[], origin: string): string {
  const lines: string[] = []
  lines.push(`# ${tenant.name}`)
  if (tenant.tagline) lines.push(`\n_${tenant.tagline}_`)
  if (tenant.heroSubtitle) lines.push(`\n${tenant.heroSubtitle}`)
  const contact = contactBlock(tenant)
  if (contact) lines.push(`\n**Contato:** ${contact}`)

  const venda = properties.filter((p) => p.purpose === 'venda')
  const aluguel = properties.filter((p) => p.purpose === 'aluguel')

  const section = (title: string, list: Property[]) => {
    if (!list.length) return
    lines.push(`\n## ${title} (${list.length})`)
    for (const p of list) {
      lines.push(`\n### ${propertyTitle(p)} — ${priceLabel(p)}`)
      lines.push(`- Código: ${p.code}`)
      lines.push(`- Tipo: ${PROPERTY_TYPE_LABELS[p.type]}`)
      const loc = [p.neighborhood, p.city, p.state].filter(Boolean).join(', ')
      if (loc) lines.push(`- Localização: ${loc}`)
      const specs = specsLine(p)
      if (specs) lines.push(`- Características: ${specs}`)
      if (p.highStandard) lines.push(`- Alto padrão`)
      if (p.features.length) lines.push(`- Diferenciais: ${p.features.join(', ')}`)
      if (p.description) lines.push(`- ${escaparMarkdown(textoPuro(p.description))}`)
      lines.push(`- Página: ${origin}${propertyPath(p)}`)
    }
  }

  section('Imóveis à venda', venda)
  section('Imóveis para alugar', aluguel)

  if (!properties.length) lines.push('\n_Nenhum imóvel publicado no momento._')
  return lines.join('\n') + '\n'
}

/** /llms.txt (llmstxt.org): índice em Markdown do site para LLMs. */
export function buildLlmsTxt(tenant: Tenant, properties: Property[], origin: string): string {
  const lines: string[] = []
  lines.push(`# ${tenant.name}`)
  const summary = tenant.heroSubtitle || tenant.tagline
  if (summary) lines.push(`\n> ${summary}`)

  const local = [tenant.city, tenant.state].filter(Boolean).join('/')
  lines.push(
    `\nImobiliária/corretor de imóveis${local ? ` em ${local}` : ''} — compra, venda e locação. ` +
      `Este arquivo lista os imóveis disponíveis e os recursos do site.`,
  )
  const contact = contactBlock(tenant)
  if (contact) lines.push(`\n**Contato:** ${contact}`)

  const venda = properties.filter((p) => p.purpose === 'venda')
  const aluguel = properties.filter((p) => p.purpose === 'aluguel')

  const section = (title: string, list: Property[]) => {
    if (!list.length) return
    lines.push(`\n## ${title}`)
    for (const p of list) {
      const loc = [p.neighborhood, p.city].filter(Boolean).join(', ')
      const specs = specsLine(p)
      lines.push(
        `- [${propertyTitle(p)} — ${priceLabel(p)}](${origin}${propertyPath(p)}): ` +
          `${PROPERTY_TYPE_LABELS[p.type]}${loc ? ` em ${loc}` : ''}.${specs ? ` ${specs}.` : ''}`,
      )
    }
  }
  section('Imóveis à venda', venda)
  section('Imóveis para alugar', aluguel)

  // As páginas do site, com a mesma regra do sitemap (piso de conteúdo nas
  // listagens e bairros, Quem somos só quando responde 200). Antes o arquivo só
  // listava imóveis, e o agente não tinha como saber que existe página de bairro.
  lines.push(`\n## Páginas`)
  lines.push(`- [Quero vender ou alugar meu imóvel](${origin}/quero-vender)`)
  if (tenant.aboutEnabled) lines.push(`- [Quem somos](${origin}/quem-somos)`)
  if (mcmvPublicavel(tenant.premiumSite)) {
    const n = elegiveisMcmv(properties).length
    lines.push(
      `- [Minha Casa Minha Vida${tenant.city ? ` em ${tenant.city}` : ''}](${origin}${MCMV_PATH}): ` +
        `faixas conferidas em ${dataBr(tenant.premiumSite.mcmv.checkedOn!)}` +
        (n ? `, ${n} ${n === 1 ? 'imóvel aceita' : 'imóveis aceitam'} o programa` : ''),
    )
  }
  for (const c of qualifyingCategories(properties)) {
    lines.push(`- [${categoryLabel(c)}](${origin}/imoveis/${categorySlug(c)})`)
  }
  for (const b of qualifyingNeighborhoods(properties)) {
    lines.push(`- [Imóveis no bairro ${b.label}](${origin}/imoveis/bairro/${b.slug}): ${b.count} imóveis`)
  }
  lines.push(`- [Política de privacidade](${origin}/privacidade)`)

  lines.push(`\n## Recursos`)
  lines.push(`- [Catálogo completo (Markdown)](${origin}/): peça com \`Accept: text/markdown\``)
  lines.push(`- [API de imóveis (JSON)](${origin}/api/properties)`)
  lines.push(`- [Sitemap](${origin}/sitemap.xml)`)

  return lines.join('\n') + '\n'
}

/** Markdown da página de um imóvel. */
export function propertyMarkdown(tenant: Tenant, p: Property, origin: string): string {
  const lines: string[] = []
  lines.push(`# ${propertyTitle(p)}`)
  lines.push(`\n**${priceLabel(p)}** — ${p.purpose === 'aluguel' ? 'Para alugar' : 'À venda'} · Código ${p.code}`)
  const loc = [p.neighborhood, p.city, p.state].filter(Boolean).join(', ')
  if (loc) lines.push(`\nLocalização: ${loc}`)
  const specs = specsLine(p)
  if (specs) lines.push(`\nCaracterísticas: ${specs}`)
  if (p.highStandard) lines.push(`\nAlto padrão.`)
  if (p.description) lines.push(`\n## Sobre o imóvel\n\n${escaparMarkdown(textoPuro(p.description))}`)
  if (p.features.length) lines.push(`\n## Diferenciais\n\n${p.features.map((f) => `- ${f}`).join('\n')}`)
  const contact = contactBlock(tenant)
  if (contact) lines.push(`\n## Contato\n\n${contact}`)
  lines.push(`\nPágina: ${origin}${propertyPath(p)}`)
  return lines.join('\n') + '\n'
}
