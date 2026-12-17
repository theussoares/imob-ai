import type { PropertyCard, PropertyPurpose, PropertyType } from '~~/shared/models/property'
import { PROPERTY_TYPE_REGISTRY } from '~~/shared/models/property-type'
import { categorySlug, qualifyingCategories, CATEGORY_MIN_PROPERTIES } from '~~/shared/utils/category'
import { qualifyingNeighborhoods, allNeighborhoods } from '~~/shared/utils/neighborhood'
import { slugify } from '~~/shared/utils/property-url'
import { luminancia } from '~~/shared/utils/contrast'

/**
 * Regras do layout Editorial que merecem teste e não cabem em componente.
 *
 * Este repositório não testa componente (decisão do `vitest.config.ts`), então
 * tudo que o Editorial decide — quais números aparecem, quais coleções existem,
 * para onde cada atalho aponta — mora aqui, em função pura sobre os cards que a
 * home já carregou.
 *
 * Regra de ouro do arquivo: só entra o que sai de `PropertyCard`. Condomínio,
 * texto de bairro, avaliação e agendamento são fase 2 (spec
 * 2026-12-17-layouts-vitrine-base-design). Um número ou coleção que dependesse
 * de dado que não existe teria de ser inventado — e o visitante leria como fato.
 */

export interface NumeroEditorial {
  valor: number
  rotulo: string
}

function plural(n: number, um: string, muitos: string): string {
  return n === 1 ? um : muitos
}

/**
 * A faixa de números da home. Número zero NÃO aparece: "0 para alugar" numa
 * capa de imobiliária que só vende diz ao visitante que algo está faltando.
 * Sem contagem animada, de propósito: contar do zero adia o número que o
 * visitante veio ler e mexe no LCP.
 */
export function numerosDaCarteira(cards: readonly PropertyCard[]): NumeroEditorial[] {
  const venda = cards.filter((c) => c.purpose === 'venda').length
  const aluguel = cards.filter((c) => c.purpose === 'aluguel').length
  const bairros = allNeighborhoods([...cards]).length
  const altoPadrao = cards.filter((c) => c.highStandard).length

  return [
    { valor: venda, rotulo: plural(venda, 'imóvel à venda', 'imóveis à venda') },
    { valor: aluguel, rotulo: plural(aluguel, 'para alugar', 'para alugar') },
    { valor: bairros, rotulo: plural(bairros, 'bairro atendido', 'bairros atendidos') },
    { valor: altoPadrao, rotulo: plural(altoPadrao, 'de alto padrão', 'de alto padrão') },
  ].filter((n) => n.valor > 0)
}

/** Quantos cabem na grade 1+4: o cartão grande ocupa duas linhas e fecha sem buraco com cinco. */
export const DESTAQUES_NA_GRADE = 5

export interface SelecaoDeDestaques {
  itens: PropertyCard[]
  /** `true` quando todos são destaque marcado pela imobiliária. */
  soDestaques: boolean
}

/**
 * Os imóveis da grade "1+4": destaques marcados primeiro; se não bastarem,
 * completa com alto padrão e depois com o resto, na ordem que veio.
 *
 * Completar, e não esconder a seção: uma imobiliária pequena com dois destaques
 * ficaria com a home sem o bloco principal. O preço é o título — quem completa
 * não pode se chamar "em destaque" (ver `tituloDosDestaques`).
 */
export function selecaoDeDestaques(
  cards: readonly PropertyCard[],
  purpose: PropertyPurpose,
  max = DESTAQUES_NA_GRADE,
): SelecaoDeDestaques {
  const daFinalidade = cards.filter((c) => c.purpose === purpose)
  const marcados = daFinalidade.filter((c) => c.featured)
  const altoPadrao = daFinalidade.filter((c) => !c.featured && c.highStandard)
  const resto = daFinalidade.filter((c) => !c.featured && !c.highStandard)
  const itens = [...marcados, ...altoPadrao, ...resto].slice(0, max)
  return { itens, soDestaques: itens.length > 0 && itens.every((c) => c.featured) }
}

export function tituloDosDestaques(soDestaques: boolean): string {
  return soDestaques ? 'Imóveis em destaque' : 'Para começar a procurar'
}

/** A finalidade que a home mostra primeiro: venda, salvo quando só há aluguel. */
export function finalidadePrincipal(cards: readonly PropertyCard[]): PropertyPurpose {
  return cards.some((c) => c.purpose === 'venda') || !cards.length ? 'venda' : 'aluguel'
}

/** Capa do card, na derivada de 640px quando existe. */
export function fotoDoCard(c: Pick<PropertyCard, 'images'>, grande = false): string | null {
  const capa = c.images[0]
  if (!capa) return null
  return grande ? capa.url : capa.urlSm || capa.url
}

export interface ColecaoEditorial {
  chave: string
  titulo: string
  descricao: string
  href: string
  foto: string | null
}

/** `?selecao=` — atalhos de curadoria que a página de busca do Editorial entende. */
export const SELECOES = ['alto-padrao'] as const
export type Selecao = (typeof SELECOES)[number]

export const SELECAO_LABELS: Record<Selecao, string> = { 'alto-padrao': 'Alto padrão' }

const MAX_COLECOES = 3

function primeiraFoto(itens: readonly PropertyCard[]): string | null {
  for (const c of itens) {
    const f = fotoDoCard(c)
    if (f) return f
  }
  return null
}

function purposeDominante(itens: readonly PropertyCard[]): PropertyPurpose {
  const aluguel = itens.filter((c) => c.purpose === 'aluguel').length
  return aluguel > itens.length - aluguel ? 'aluguel' : 'venda'
}

/**
 * Coleções curadas da home — atalhos para "quem já sabe como quer viver".
 *
 * Saem de três fontes que o card já traz: alto padrão, tipo e bairro. Cada uma
 * só vira coleção com o piso de conteúdo (`CATEGORY_MIN_PROPERTIES`) e SEMPRE
 * aponta para uma página que mostra exatamente aquele recorte:
 *
 * - tipo → a categoria (`/imoveis/casas-a-venda`), a mesma que o sitemap lista;
 * - bairro → a página de bairro;
 * - alto padrão → `/imoveis/<pretensão>?selecao=alto-padrao`, que a busca do
 *   Editorial lê. É a única que usa query, porque não existe página própria.
 *
 * Alternativa descartada: coleções por `features` ("Com quintal", "Com
 * piscina"), como o mock sugeria. O `PropertyCard` não carrega `features` (só o
 * `Property` completo, que a home não busca) e levar o campo ao card mexeria no
 * mapper e no payload da home de todo cliente. Fica para a fase 2.
 *
 * A ordem alterna tipo e bairro para as três não serem do mesmo tipo.
 */
export function colecoesEditorial(cards: readonly PropertyCard[]): ColecaoEditorial[] {
  const lista = [...cards]
  const out: ColecaoEditorial[] = []

  const alto = lista.filter((c) => c.highStandard)
  if (alto.length >= CATEGORY_MIN_PROPERTIES) {
    const fin = purposeDominante(alto)
    out.push({
      chave: 'alto-padrao',
      titulo: 'Alto padrão',
      descricao: `${alto.length} ${plural(alto.length, 'imóvel selecionado', 'imóveis selecionados')}`,
      href: `/imoveis/${categorySlug({ type: null, purpose: fin })}?selecao=alto-padrao`,
      foto: primeiraFoto(alto),
    })
  }

  const tipos = qualifyingCategories(lista)
    .filter((c) => c.type !== null)
    .map((c) => {
      const itens = lista.filter((i) => i.purpose === c.purpose && i.type === c.type)
      return { c, itens }
    })
    .sort((a, b) => b.itens.length - a.itens.length)
    .map(({ c, itens }): ColecaoEditorial => {
      const tipo = PROPERTY_TYPE_REGISTRY[c.type as PropertyType]
      return {
        chave: `tipo-${categorySlug(c)}`,
        titulo: tipo.plural,
        descricao: `${itens.length} ${c.purpose === 'aluguel' ? 'para alugar' : 'à venda'}`,
        href: `/imoveis/${categorySlug(c)}`,
        foto: primeiraFoto(itens),
      }
    })

  const bairros = qualifyingNeighborhoods(lista).map((b): ColecaoEditorial => {
    const itens = lista.filter((i) => i.neighborhood && slugify(i.neighborhood) === b.slug)
    return {
      chave: `bairro-${b.slug}`,
      titulo: b.label,
      descricao: `${b.count} ${plural(b.count, 'imóvel', 'imóveis')}`,
      href: `/imoveis/bairro/${b.slug}`,
      foto: primeiraFoto(itens),
    }
  })

  for (let i = 0; out.length < MAX_COLECOES && (i < tipos.length || i < bairros.length); i++) {
    if (tipos[i] && out.length < MAX_COLECOES) out.push(tipos[i]!)
    if (bairros[i] && out.length < MAX_COLECOES) out.push(bairros[i]!)
  }
  return out
}

/**
 * Faixas do "Preço até" da busca da capa. Só as que fazem sentido para o
 * acervo: uma faixa abaixo do imóvel mais barato devolve lista vazia, e uma
 * acima do mais caro não filtra nada. Fixas por finalidade porque o valor vai
 * para a URL (`?ate=`) e um número redondo é o que a pessoa compartilha.
 */
const FAIXAS: Record<PropertyPurpose, number[]> = {
  venda: [200_000, 300_000, 500_000, 800_000, 1_200_000, 2_000_000, 5_000_000],
  aluguel: [1_000, 1_500, 2_500, 4_000, 6_000, 10_000],
}

export function faixasDePreco(cards: readonly PropertyCard[], purpose: PropertyPurpose): number[] {
  const precos = cards.filter((c) => c.purpose === purpose && c.price > 0).map((c) => c.price)
  if (!precos.length) return []
  const min = Math.min(...precos)
  const max = Math.max(...precos)
  const faixas = FAIXAS[purpose]
  // Primeira faixa que já comporta o mais barato, até a primeira que comporta
  // o mais caro (essa última entra: "até R$ X" cobre tudo, é a opção "teto").
  const ini = faixas.findIndex((f) => f >= min)
  if (ini === -1) return []
  const fim = faixas.findIndex((f) => f >= max)
  return faixas.slice(ini, fim === -1 ? undefined : fim + 1)
}

/** Atalhos de bairro da busca: o mesmo agrupamento das páginas de bairro, sem o piso. */
export function bairrosDaBusca(cards: readonly PropertyCard[]) {
  return allNeighborhoods([...cards])
}

/**
 * Lê `?bairro=` e `?selecao=` da query. Valor inválido é ignorado, como no
 * resto da busca (`catalogFiltersFromQuery`): link colado e editado à mão não
 * pode zerar a lista.
 */
export function recortesDaQuery(query: Record<string, unknown>): { bairro: string; selecao: Selecao | '' } {
  const um = (v: unknown) => (Array.isArray(v) ? v[0] : v)
  const b = um(query.bairro)
  const s = um(query.selecao)
  return {
    bairro: typeof b === 'string' ? slugify(b).slice(0, 80) : '',
    selecao: typeof s === 'string' && (SELECOES as readonly string[]).includes(s) ? (s as Selecao) : '',
  }
}

/** Recortes que o `useCatalog` não conhece: bairro e seleção curada. */
export function aplicarRecortes<T extends Pick<PropertyCard, 'neighborhood' | 'highStandard'>>(
  itens: readonly T[],
  r: { bairro: string; selecao: Selecao | '' },
): T[] {
  return itens.filter(
    (c) =>
      (!r.bairro || (!!c.neighborhood && slugify(c.neighborhood) === r.bairro)) &&
      (r.selecao !== 'alto-padrao' || c.highStandard),
  )
}

/**
 * Cor do texto sobre a cor de destaque do cliente.
 *
 * O mock fixava texto escuro sobre dourado; o tenant real escolhe a própria
 * cor de destaque, e escuro sobre azul-marinho (ou branco sobre amarelo)
 * reprova no contraste. Escolhe o lado com mais contraste, pela mesma
 * luminância que o painel usa para avisar o cliente (`contrast.ts`).
 */
export function corSobre(hex: string | null | undefined): '#ffffff' | '#1c1e1b' {
  const l = hex ? luminancia(hex) : null
  if (l === null) return '#ffffff'
  // Razão de contraste com branco (1.05/(l+.05)) contra a com o texto escuro
  // (luminância ≈ .012): o ponto de virada é l ≈ .18.
  return l > 0.18 ? '#1c1e1b' : '#ffffff'
}

const DIAS_CURTOS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
const DIAS_SIGLA = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

function hora(h: string): string {
  const [hh, mm] = h.split(':')
  return mm === '00' ? `${Number(hh)}h` : `${Number(hh)}h${mm}`
}

/**
 * Horário de atendimento em texto corrido: "Seg a sex, 8h às 18h".
 *
 * O cadastro guarda as siglas do schema.org (`Mo`, `Tu`...) porque o valor vai
 * direto para o JSON-LD; a tela precisa do português. Dias seguidos viram
 * intervalo ("Seg a sex") e, com dois, "Sáb e dom" — "Sáb a dom" soa errado.
 * Uma linha por faixa de horário, na ordem em que o cliente cadastrou.
 */
export function horariosEmTexto(
  horarios: readonly { days: readonly string[]; opens: string; closes: string }[],
): string[] {
  return horarios.map((h) => {
    const idx = [...new Set(h.days.map((d) => DIAS_SIGLA.indexOf(d)).filter((i) => i >= 0))].sort((a, b) => a - b)
    const trechos: number[][] = []
    for (const i of idx) {
      const ultimo = trechos[trechos.length - 1]
      if (ultimo && ultimo[ultimo.length - 1] === i - 1) ultimo.push(i)
      else trechos.push([i])
    }
    const dias = trechos
      .map((t) => {
        const a = DIAS_CURTOS[t[0]!]!
        const b = DIAS_CURTOS[t[t.length - 1]!]!
        if (t.length === 1) return a
        return t.length === 2 ? `${a} e ${b.toLowerCase()}` : `${a} a ${b.toLowerCase()}`
      })
      .join(', ')
    return `${dias}, ${hora(h.opens)} às ${hora(h.closes)}`
  })
}

export type IntencaoEditorial = 'comprar' | 'alugar' | 'vender' | 'colocar'

export const INTENCOES: { chave: IntencaoEditorial; rotulo: string }[] = [
  { chave: 'comprar', rotulo: 'Comprar' },
  { chave: 'alugar', rotulo: 'Alugar' },
  { chave: 'vender', rotulo: 'Vender' },
  { chave: 'colocar', rotulo: 'Colocar para alugar' },
]

/**
 * O que o formulário de atendimento manda ao servidor, por intenção.
 *
 * Reaproveita o contrato do LeadForm e do `/quero-vender` (mesmos `leadType` e
 * `source`), então o funil do painel não ganha categoria nova: quem oferece um
 * imóvel chega como `quero_vender`, quem procura chega como `outro` (não há
 * origem "home" na lista fechada, e criar uma é migration — fora do escopo).
 */
export function leadDaIntencao(i: IntencaoEditorial): {
  leadType: 'busca_compra' | 'busca_aluguel' | 'oferta_venda' | 'oferta_aluguel'
  source: 'outro' | 'quero_vender'
  oferece: boolean
  purpose: PropertyPurpose
} {
  switch (i) {
    case 'comprar':
      return { leadType: 'busca_compra', source: 'outro', oferece: false, purpose: 'venda' }
    case 'alugar':
      return { leadType: 'busca_aluguel', source: 'outro', oferece: false, purpose: 'aluguel' }
    case 'vender':
      return { leadType: 'oferta_venda', source: 'quero_vender', oferece: true, purpose: 'venda' }
    case 'colocar':
      return { leadType: 'oferta_aluguel', source: 'quero_vender', oferece: true, purpose: 'aluguel' }
  }
}

/**
 * Mensagem do lead no mesmo formato do `/quero-vender` para quem oferece
 * ("Quer vender · Casa · Centro — nota") e, para quem procura, o espelho dele
 * ("Procura comprar · Casa · Centro — nota"). Campo vazio some, sem separador
 * solto: o corretor lê isto no card do funil.
 */
export function mensagemDoAtendimento(
  i: IntencaoEditorial,
  campos: { tipo: string; bairro: string },
  nota: string,
): string {
  const l = leadDaIntencao(i)
  const verbo = {
    comprar: 'Procura comprar',
    alugar: 'Procura alugar',
    vender: 'Quer vender',
    colocar: 'Quer alugar',
  }[i]
  const base = [verbo, campos.tipo, campos.bairro.trim()].filter(Boolean).join(' · ')
  const n = nota.trim()
  return n ? `${base} — ${n}` : base
}
