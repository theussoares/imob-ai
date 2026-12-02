/**
 * Textos de "Imobiliária em <cidade>" que a home usa como título e descrição
 * padrão (`seo-padrao.ts`).
 *
 * A página própria /imobiliaria-<cidade> saiu: ela e a home disputavam a mesma
 * busca no Google e a home rendia mais, então a URL virou 301 para `/`. Os
 * helpers ficaram porque o termo continua valendo, agora no title da home; o
 * caminho, o slug e a checagem de rota foram embora com a página.
 */

/**
 * A marca, sem o complemento de SEO que muita imobiliária já põe no nome: o da
 * OLMI é "OLMI Imóveis | Imobiliária em Três Lagoas", e na frase "a <nome> é uma
 * imobiliária em Três Lagoas" o lugar saía duas vezes. Só o trecho antes do
 * primeiro " | " — sem barra, o nome fica como está.
 */
export function hubMarca(name: string): string {
  const [marca] = name.split(/\s+\|\s+/)
  return marca?.trim() || name.trim()
}

/** "Três Lagoas - MS", ou só a cidade quando não há UF. */
export function hubLugar(city: string, state: string | null | undefined): string {
  const uf = (state || '').trim()
  return uf ? `${city.trim()} - ${uf}` : city.trim()
}

/** H1 e título (o `titleTemplate` do app acrescenta "· <imobiliária>"). */
export function hubTitulo(city: string, state: string | null | undefined): string {
  return `Imobiliária em ${hubLugar(city, state)}`
}

/**
 * Descrição da página. Só afirma o que o cadastro sabe: o nome, o lugar e a
 * quantidade REAL de imóveis. "Casas, apartamentos e terrenos" seria promessa
 * de uma imobiliária que talvez só trabalhe com aluguel.
 */
export function hubDescricao(opts: { name: string; city: string; state?: string | null; imoveis: number }): string {
  const lugar = hubLugar(opts.city, opts.state)
  const base = `Imóveis para comprar ou alugar em ${lugar} com a ${hubMarca(opts.name)}`
  if (opts.imoveis <= 0) return `${base}. Fale com a equipe e encontre o imóvel certo.`
  const n = opts.imoveis === 1 ? '1 imóvel disponível' : `${opts.imoveis} imóveis disponíveis`
  return `${base}: ${n}, com fotos, valores e atendimento direto pelo WhatsApp.`
}
