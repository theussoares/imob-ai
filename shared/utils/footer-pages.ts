/**
 * Recurso opcional de que uma página pode depender.
 *
 * Mesma chave de `tenant_features.feature`, e isso é de propósito: quem lê o
 * registro precisa achar a linha no banco sem tradução no meio.
 */
export type FooterPageFeature = 'about' | 'classificados'

/** Quais recursos estão ligados para esta imobiliária. */
export type FooterPageFeatures = Partial<Record<FooterPageFeature, boolean>>

/** Uma página do site que pode ser linkada no rodapé. */
export interface FooterPage {
  path: string
  label: string
  /**
   * Recurso que precisa estar ligado para a página existir. Ausente = a página
   * serve a qualquer imobiliária.
   */
  requires?: FooterPageFeature
  /**
   * A imobiliária pode trocar o rótulo, mas não esconder. Existe para a
   * política de privacidade: a LGPD (art. 9º) pede acesso "claro, adequado e
   * ostensivo", e um interruptor no painel deixaria qualquer cliente tirá-la
   * do ar com um clique, sem saber o que isso significa.
   */
  obrigatoria?: boolean
  /**
   * Destino no site de classificados. Lá quem vende anuncia sozinho: a página de captação para corretor levaria o
   * proprietário a um serviço que o site não presta. O ajuste do cliente continua indexado pelo `path`, então rótulo
   * e "esconder" valem igual; só o destino do link muda.
   */
  noClassificados?: string
}

/** O que o cliente ajustou numa página. Ausente = padrão. */
export interface FooterPageOverride {
  label?: string
  visible?: boolean
}

export type FooterPageOverrides = Record<string, FooterPageOverride>

const LABEL_MAX = 40

/**
 * Páginas fixas que sempre podem ir ao rodapé.
 *
 * O REGISTRO é a fonte de verdade sobre quais páginas existem — não o banco. É
 * o que permite ao cliente descobrir uma página que ele nunca saberia digitar, e
 * o que faz uma página nova aparecer sozinha para todo mundo quando a criarmos.
 *
 * Estar aqui já é a decisão de que a página pode ser linkada; por isso o padrão
 * é visível, e esconder é escolha do cliente.
 */
export const STATIC_FOOTER_PAGES: FooterPage[] = [
  { path: '/quero-vender', label: 'Quero vender ou alugar', noClassificados: '/anunciar' },
  // O Quem somos é o único que depende de recurso. Sem a marca, ele volta ao
  // rodapé de TODA imobiliária — e três das quatro têm `about_content` vazio,
  // ou seja, receberiam um link para uma página em branco.
  { path: '/quem-somos', label: 'Quem somos', requires: 'about' },
  { path: '/privacidade', label: 'Privacidade', obrigatoria: true },
]

/**
 * Junta o registro do código com os ajustes do cliente.
 *
 * Guardamos só os ajustes, nunca a lista inteira: uma cópia no banco deixaria
 * de fora toda página criada depois, e o cliente que salvou uma vez nunca mais
 * veria novidade.
 */
/**
 * Só as páginas cujo recurso está ligado.
 *
 * Separada de `resolveFooterPages` porque o painel precisa dela SEM os ajustes
 * do cliente: em "Meu site" a linha tem que aparecer mesmo quando a imobiliária
 * escondeu a página, senão não há como reexibi-la.
 */
export function paginasDisponiveis(
  registro: FooterPage[],
  features: FooterPageFeatures = {},
): FooterPage[] {
  // O recurso vem ANTES do ajuste do cliente: ter o recurso é poder mostrar, e
  // não ter é a página não existir — nem para o cliente esconder.
  return registro.filter((p) => !p.requires || features[p.requires] === true)
}

export function resolveFooterPages(
  registro: FooterPage[],
  overrides: FooterPageOverrides,
  // Omitir = nenhum recurso ligado. Falha fechado de propósito: o erro barato é
  // o link sumir de quem tem direito; o caro é a página vazia ficar no ar.
  features: FooterPageFeatures = {},
): FooterPage[] {
  const out: FooterPage[] = []
  for (const page of paginasDisponiveis(registro, features)) {
    const ajuste = overrides[page.path]
    if (ajuste?.visible === false && !page.obrigatoria) continue
    const label = ajuste?.label?.trim()
    // Rótulo apagado volta ao padrão: link em branco no rodapé é pior que o
    // texto que o cliente não gostou.
    const path = features.classificados === true && page.noClassificados ? page.noClassificados : page.path
    out.push({ path, label: label || page.label })
  }
  return out
}

/** Normaliza o que vem do banco (JSONB) ou do painel. */
export function sanitizeFooterPageOverrides(value: unknown): FooterPageOverrides {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: FooterPageOverrides = {}
  for (const [path, raw] of Object.entries(value as Record<string, unknown>)) {
    // A chave vira o destino de um link. Só caminho interno passa — o registro
    // já limita na prática, mas o JSONB aceita qualquer coisa, inclusive
    // gravada por SQL direto.
    if (!path.startsWith('/') || path.startsWith('//')) continue
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const { label, visible } = raw as { label?: unknown; visible?: unknown }
    const ajuste: FooterPageOverride = {}
    if (typeof label === 'string' && label.trim()) ajuste.label = label.trim().slice(0, LABEL_MAX)
    if (typeof visible === 'boolean') ajuste.visible = visible
    if (Object.keys(ajuste).length) out[path] = ajuste
  }
  return out
}
