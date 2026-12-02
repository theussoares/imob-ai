export interface SeoPageText {
  title?: string
  description?: string
  h1?: string
  intro?: string
}

/** Chave: `home`, slug de página de listagem ou `bairro:<slug>`. */
export type SeoPages = Record<string, SeoPageText>

const CHAVE_OK = /^(home|[a-z0-9]+(-[a-z0-9]+)*|bairro:[a-z0-9]+(-[a-z0-9]+)*)$/

// Lista fechada de campos com teto. Teto por campo e não global: título e
// descrição têm limite prático nos resultados do Google, o intro é texto corrido.
const LIMITES: Record<keyof SeoPageText, number> = {
  title: 120,
  description: 300,
  h1: 120,
  intro: 3000
}

/**
 * Normaliza o JSONB `tenants.seo_pages` (vindo do banco ou do painel).
 *
 * Descarta o que não serve em vez de recusar tudo: uma chave ruim não deve
 * impedir salvar as outras. A chave é lista fechada por regex porque vira
 * parte de lookup por URL; campo desconhecido (`html`) é descartado para que
 * markup nunca chegue ao SSR por este caminho.
 */
export function sanitizeSeoPages(raw: unknown): SeoPages {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: SeoPages = {}
  for (const [chave, valor] of Object.entries(raw as Record<string, unknown>)) {
    if (!CHAVE_OK.test(chave)) continue
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) continue
    const texto: SeoPageText = {}
    for (const campo of Object.keys(LIMITES) as (keyof SeoPageText)[]) {
      const v = (valor as Record<string, unknown>)[campo]
      if (typeof v !== 'string') continue
      const limpo = v.trim().slice(0, LIMITES[campo]).trim()
      if (limpo) texto[campo] = limpo
    }
    if (Object.keys(texto).length) out[chave] = texto
  }
  return out
}

function trocaTotal(s: string, total: number): string {
  return s.replaceAll('{total}', String(total))
}

/**
 * Texto próprio do cliente sobre o padrão da página, campo a campo.
 *
 * Campo a campo porque quem preenche só o título não pode perder a descrição
 * padrão (que carrega a contagem de imóveis). `titleProprio` avisa quem monta
 * o título final para não anexar o sufixo da marca em cima de um título que o
 * cliente já escreveu completo.
 */
export function resolveSeoText<P extends { title: string; description: string; h1?: string }>(
  proprio: SeoPageText | undefined,
  padrao: P,
  total: number
): P & { intro: string[]; titleProprio: boolean } {
  const p = proprio ?? {}
  return {
    ...padrao,
    title: p.title ? trocaTotal(p.title, total) : padrao.title,
    description: p.description ? trocaTotal(p.description, total) : padrao.description,
    h1: p.h1 ? trocaTotal(p.h1, total) : padrao.h1,
    intro: p.intro
      ? trocaTotal(p.intro, total)
          .split(/\n\s*\n/)
          .map((par) => par.trim())
          .filter(Boolean)
      : [],
    titleProprio: Boolean(p.title)
  }
}
