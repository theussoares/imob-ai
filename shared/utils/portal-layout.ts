import type { PropertyCard, PropertyPurpose, PropertyType } from '../models/property'
import { catalogFiltersFromQuery } from './catalog-query'
import { CATEGORY_MIN_PROPERTIES } from './category'
import { allNeighborhoods } from './neighborhood'
import { slugify } from './property-url'

/**
 * Lógica pura do layout Portal (busca, bairros, "novos esta semana").
 *
 * Vive fora dos componentes porque este repositório não tem teste de
 * componente (ver `vitest.config.ts`): o que tem regra — agregar por bairro,
 * decidir o que é "novo", filtrar — precisa poder ser coberto sem subir o Nuxt.
 *
 * Nada aqui lê `location`, coordenada ou endereço: o Portal agrega por BAIRRO,
 * texto que já é público e já tem página indexável. Mapa com pino por imóvel
 * foi descartado na spec (invariante 3 do CLAUDE.md: `location` é interna).
 */

// ---------------------------------------------------------------------------
// Bairros
// ---------------------------------------------------------------------------

export interface ResumoDoBairro {
  slug: string
  label: string
  count: number
  /** Menor e maior preço do bairro, na lista recebida (use uma finalidade só). */
  min: number
  max: number
  /**
   * O bairro tem página própria (`/imoveis/bairro/<slug>`).
   *
   * A página responde 404 abaixo de `CATEGORY_MIN_PROPERTIES`; link para ela
   * sem esta checagem entregaria 404 ao visitante. Bairro abaixo do piso ainda
   * aparece (a pessoa quer ver que ele existe), mas filtra a lista em vez de
   * navegar.
   */
  temPagina: boolean
}

/**
 * Bairros de uma lista com contagem e faixa de preço, maiores primeiro.
 *
 * Reaproveita `allNeighborhoods` para o agrupamento e o rótulo (a mesma regra
 * de "Bela Vista da Lagoa" = "Bela vista da Lagoa" do resto do site) e só
 * acrescenta a faixa de preço.
 *
 * Recebe UMA finalidade por vez na prática: misturar R$ 3.200/mês com
 * R$ 1.280.000 numa faixa não diz nada.
 */
export function resumoPorBairro(
  items: Pick<PropertyCard, 'neighborhood' | 'price'>[],
): ResumoDoBairro[] {
  const faixas = new Map<string, { min: number; max: number }>()
  for (const p of items) {
    const slug = p.neighborhood ? slugify(p.neighborhood) : ''
    if (!slug) continue
    const f = faixas.get(slug)
    if (!f) faixas.set(slug, { min: p.price, max: p.price })
    else {
      f.min = Math.min(f.min, p.price)
      f.max = Math.max(f.max, p.price)
    }
  }
  return allNeighborhoods(items).map((g) => {
    const f = faixas.get(g.slug) ?? { min: 0, max: 0 }
    return { ...g, min: f.min, max: f.max, temPagina: g.count >= CATEGORY_MIN_PROPERTIES }
  })
}

// ---------------------------------------------------------------------------
// Novos esta semana
// ---------------------------------------------------------------------------

export const NOVOS_DIAS = 7
const DIA_MS = 24 * 60 * 60 * 1000

/**
 * Imóveis cadastrados nos últimos `NOVOS_DIAS`, mais recentes primeiro.
 *
 * `createdAt` é opcional no card: o select do catálogo ainda não traz
 * `created_at` (ver `PropertyCard.createdAt`). Sem a data, o imóvel NÃO entra —
 * "novo" por palpite seria pior que seção vazia, e o componente esconde a
 * seção quando esta lista vem vazia. Data no futuro (relógio torto, importação)
 * também fica de fora, como em `isNovo`.
 */
export function novosDaSemana(
  items: PropertyCard[],
  agora: Date,
  limite = 8,
): PropertyCard[] {
  const comIdade = items.flatMap((p) => {
    const t = p.createdAt ? Date.parse(p.createdAt) : Number.NaN
    if (Number.isNaN(t)) return []
    const idade = agora.getTime() - t
    return idade >= 0 && idade < NOVOS_DIAS * DIA_MS ? [{ p, t }] : []
  })
  return comIdade
    .sort((a, b) => b.t - a.t)
    .slice(0, limite)
    .map((x) => x.p)
}

/** Algum card traz data de cadastro? Sem isso a ordenação "recentes" não existe. */
export function temDataDeCadastro(items: Pick<PropertyCard, 'createdAt'>[]): boolean {
  return items.some((p) => !!p.createdAt && !Number.isNaN(Date.parse(p.createdAt)))
}

// ---------------------------------------------------------------------------
// Filtros da busca
// ---------------------------------------------------------------------------

export type OrdemPortal = 'rel' | 'menor' | 'maior' | 'area' | 'recente'

export interface FiltrosPortal {
  /** Texto livre: bairro, cidade, título ou código. */
  q: string
  /**
   * Só a página de bairro usa: ela lista venda e aluguel juntos, e preço de
   * venda ao lado de aluguel/mês não se compara nem se ordena. Na categoria a
   * finalidade vem da rota e este campo fica vazio.
   */
  finalidade: '' | PropertyPurpose
  /** Vazio = todos os tipos. */
  tipos: PropertyType[]
  /** Slugs de bairro (`slugify`), não o texto cru. Vazio = todos. */
  bairros: string[]
  quartos: number
  suites: number
  vagas: number
  areaMin: number
  precoMin: number
  precoMax: number
  altoPadrao: boolean
  ordem: OrdemPortal
}

export function filtrosPortalVazios(): FiltrosPortal {
  return {
    q: '',
    finalidade: '',
    tipos: [],
    bairros: [],
    quartos: 0,
    suites: 0,
    vagas: 0,
    areaMin: 0,
    precoMin: 0,
    precoMax: 0,
    altoPadrao: false,
    ordem: 'rel',
  }
}

function semAcento(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/**
 * Filtros iniciais a partir da query da URL — os mesmos parâmetros da busca da
 * home (`catalog-query.ts`): `q`, `tipo`, `quartos`, `ate`, `ordem`.
 *
 * Passa por `catalogFiltersFromQuery` justamente para herdar a validação de
 * link colado e editado à mão; aqui só se traduz para o vocabulário do Portal.
 * `finalidade` só vale na página de bairro (ver `FiltrosPortal.finalidade`); na
 * de categoria o componente a ignora, porque a rota já decide.
 */
export function filtrosPortalDaQuery(
  query: Record<string, string | null | undefined | (string | null)[]>,
): FiltrosPortal {
  const q = catalogFiltersFromQuery(query)
  const f = filtrosPortalVazios()
  if (q.q) f.q = q.q
  if (q.purpose) f.finalidade = q.purpose
  if (q.type) f.tipos = [q.type]
  if (q.bedrooms) f.quartos = q.bedrooms
  if (q.maxPrice) f.precoMax = q.maxPrice
  if (q.sort) f.ordem = q.sort
  return f
}

/**
 * Aplica os filtros. `ignorar` tira UM critério da conta — é o que permite
 * mostrar, ao lado de cada opção de tipo, quantos imóveis ela traria SEM
 * contar o próprio filtro de tipo (a contagem de uma faceta que já está
 * marcada não pode cair para zero só por estar marcada).
 */
export function filtrarPortal(
  items: PropertyCard[],
  f: FiltrosPortal,
  ignorar?: 'tipos' | 'bairros',
): PropertyCard[] {
  const termo = semAcento(f.q.trim())
  return items.filter((p) => {
    if (termo && !semAcento(`${p.neighborhood ?? ''} ${p.city ?? ''} ${p.title} ${p.code}`).includes(termo)) {
      return false
    }
    if (f.finalidade && p.purpose !== f.finalidade) return false
    if (ignorar !== 'tipos' && f.tipos.length && !f.tipos.includes(p.type)) return false
    if (ignorar !== 'bairros' && f.bairros.length) {
      const slug = p.neighborhood ? slugify(p.neighborhood) : ''
      if (!f.bairros.includes(slug)) return false
    }
    if (f.quartos && p.bedrooms < f.quartos) return false
    if (f.suites && p.suites < f.suites) return false
    if (f.vagas && p.parking < f.vagas) return false
    if (f.areaMin && p.area < f.areaMin) return false
    if (f.precoMin && p.price < f.precoMin) return false
    if (f.precoMax && p.price > f.precoMax) return false
    if (f.altoPadrao && !p.highStandard) return false
    return true
  })
}

/** Ordena sem mexer na lista recebida. `rel` = destaques primeiro, como o catálogo. */
export function ordenarPortal(items: PropertyCard[], ordem: OrdemPortal): PropertyCard[] {
  const arr = [...items]
  if (ordem === 'menor') arr.sort((a, b) => a.price - b.price)
  else if (ordem === 'maior') arr.sort((a, b) => b.price - a.price)
  else if (ordem === 'area') arr.sort((a, b) => b.area - a.area)
  else if (ordem === 'recente') {
    const t = (p: PropertyCard) => (p.createdAt ? Date.parse(p.createdAt) || 0 : 0)
    arr.sort((a, b) => t(b) - t(a))
  } else arr.sort((a, b) => Number(b.featured) - Number(a.featured))
  return arr
}

/** Quantos critérios estão ligados — o número do botão "Filtros" no celular. */
export function filtrosAtivos(f: FiltrosPortal): number {
  return (
    (f.q.trim() ? 1 : 0) +
    (f.finalidade ? 1 : 0) +
    f.tipos.length +
    f.bairros.length +
    (f.quartos ? 1 : 0) +
    (f.suites ? 1 : 0) +
    (f.vagas ? 1 : 0) +
    (f.areaMin ? 1 : 0) +
    (f.precoMin || f.precoMax ? 1 : 0) +
    (f.altoPadrao ? 1 : 0)
  )
}

/** Contagem por tipo, sem contar o próprio filtro de tipo. */
export function contagemPorTipo(
  items: PropertyCard[],
  f: FiltrosPortal,
): Map<PropertyType, number> {
  const out = new Map<PropertyType, number>()
  for (const p of filtrarPortal(items, f, 'tipos')) out.set(p.type, (out.get(p.type) ?? 0) + 1)
  return out
}

/** Contagem por bairro (slug), sem contar o próprio filtro de bairro. */
export function contagemPorBairro(items: PropertyCard[], f: FiltrosPortal): Map<string, number> {
  const out = new Map<string, number>()
  for (const p of filtrarPortal(items, f, 'bairros')) {
    const slug = p.neighborhood ? slugify(p.neighborhood) : ''
    if (slug) out.set(slug, (out.get(slug) ?? 0) + 1)
  }
  return out
}

// ---------------------------------------------------------------------------
// Busca da home -> URLs que já existem
// ---------------------------------------------------------------------------

export interface BuscaDaHome {
  finalidade: PropertyPurpose
  /** Slug do bairro escolhido, ou ''. */
  bairro: string
  tipo: '' | PropertyType
  quartos: number
  ate: number
}

/** Opções do seletor "Preço" da home, por finalidade. Valores redondos, sem faixa aberta. */
export const FAIXAS_DE_PRECO: Record<PropertyPurpose, number[]> = {
  venda: [200_000, 350_000, 500_000, 750_000, 1_000_000, 2_000_000],
  aluguel: [1_000, 1_500, 2_500, 3_500, 5_000, 8_000],
}

/**
 * Para onde a busca da home leva.
 *
 * Só rotas que existem:
 * - bairro com página (`temPagina`) -> `/imoveis/bairro/<slug>`;
 * - senão, a página da finalidade -> `/imoveis/a-venda` ou `/imoveis/para-alugar`.
 *
 * O bairro sem página não vira rota inventada: vai como `q=<nome>` na página da
 * finalidade, que já filtra por texto. A página de bairro NÃO sabe a finalidade
 * (lista venda e aluguel juntos), então ela vai na query — `finalidade` é um
 * dos parâmetros de `catalog-query.ts`.
 *
 * Os parâmetros são os de `catalog-query.ts` (`q`, `tipo`, `quartos`, `ate`);
 * valor padrão não entra, como lá.
 */
export function buscaHref(
  b: BuscaDaHome,
  bairros: Pick<ResumoDoBairro, 'slug' | 'label' | 'temPagina'>[],
): { path: string; query: Record<string, string> } {
  const query: Record<string, string> = {}
  const bairro = b.bairro ? bairros.find((x) => x.slug === b.bairro) : undefined

  let path = b.finalidade === 'aluguel' ? '/imoveis/para-alugar' : '/imoveis/a-venda'
  if (bairro?.temPagina) {
    path = `/imoveis/bairro/${bairro.slug}`
    // A página de bairro lista os dois; sem isto "Alugar" chegaria mostrando venda.
    query.finalidade = b.finalidade
  } else if (bairro) query.q = bairro.label

  if (b.tipo) query.tipo = b.tipo
  if (b.quartos) query.quartos = String(b.quartos)
  if (b.ate) query.ate = String(b.ate)
  return { path, query }
}
