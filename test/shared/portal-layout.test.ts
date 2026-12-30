import { describe, expect, test } from 'vitest'
import type { PropertyCard } from '~~/shared/models/property'
import {
  buscaHref,
  contagemPorBairro,
  contagemPorTipo,
  filtrarPortal,
  filtrosAtivos,
  filtrosPortalDaQuery,
  filtrosPortalVazios,
  novosDaSemana,
  ordenarPortal,
  resumoPorBairro,
  temDataDeCadastro,
} from '~~/shared/utils/portal-layout'

/**
 * Lógica do layout Portal. O que estes testes guardam:
 * - o "mapa" agrega por BAIRRO e nunca carrega nada além de contagem e preço
 *   (invariante 3: sem coordenada/endereço de imóvel);
 * - "novos esta semana" não inventa novidade quando o catálogo não traz a data;
 * - a busca da home só aponta para rota que existe (bairro abaixo do piso é 404).
 */

let n = 0
function card(over: Partial<PropertyCard> = {}): PropertyCard {
  n++
  return {
    id: `id-${n}`,
    code: `IP-${1000 + n}`,
    title: `Imóvel ${n}`,
    type: 'casa',
    purpose: 'venda',
    price: 500_000,
    neighborhood: 'Centro',
    city: 'Campo Grande',
    bedrooms: 3,
    suites: 1,
    bathrooms: 2,
    parking: 2,
    area: 120,
    highStandard: false,
    featured: false,
    images: [],
    ...over,
  }
}

const AGORA = new Date('2026-12-17T12:00:00Z')
const diasAtras = (d: number) => new Date(AGORA.getTime() - d * 86_400_000).toISOString()

describe('resumoPorBairro', () => {
  test('junta as grafias do mesmo bairro e calcula contagem e faixa de preço', () => {
    const r = resumoPorBairro([
      card({ neighborhood: 'Bela Vista da Lagoa', price: 300_000 }),
      card({ neighborhood: 'Bela vista da Lagoa ', price: 900_000 }),
      card({ neighborhood: 'Centro', price: 100_000 }),
    ])
    const bela = r.find((b) => b.slug === 'bela-vista-da-lagoa')!
    expect(bela).toMatchObject({ count: 2, min: 300_000, max: 900_000, label: 'Bela Vista da Lagoa' })
    expect(r[0]!.slug).toBe('bela-vista-da-lagoa') // maior primeiro
  })

  test('só o bairro com imóveis suficientes tem página; o resto filtra a lista', () => {
    const r = resumoPorBairro([
      ...Array.from({ length: 3 }, () => card({ neighborhood: 'Centro' })),
      card({ neighborhood: 'Santa Fé' }),
    ])
    expect(r.find((b) => b.slug === 'centro')!.temPagina).toBe(true)
    expect(r.find((b) => b.slug === 'santa-fe')!.temPagina).toBe(false)
  })

  test('imóvel sem bairro não cria bairro fantasma', () => {
    expect(resumoPorBairro([card({ neighborhood: null }), card({ neighborhood: '  ' })])).toEqual([])
  })

  test('o resumo não carrega nada além de bairro, contagem e preço', () => {
    const [b] = resumoPorBairro([card()])
    expect(Object.keys(b!).sort()).toEqual(['count', 'label', 'max', 'min', 'slug', 'temPagina'])
  })
})

describe('novosDaSemana', () => {
  test('só os dos últimos 7 dias, do mais recente para o mais antigo', () => {
    const a = card({ createdAt: diasAtras(5) })
    const b = card({ createdAt: diasAtras(1) })
    const velho = card({ createdAt: diasAtras(8) })
    expect(novosDaSemana([a, velho, b], AGORA)).toEqual([b, a])
  })

  test('sem data de cadastro não é novo — o catálogo de hoje não traz a data', () => {
    expect(novosDaSemana([card(), card({ createdAt: undefined })], AGORA)).toEqual([])
  })

  test('data inválida ou no futuro não vira novidade', () => {
    expect(
      novosDaSemana([card({ createdAt: 'ontem' }), card({ createdAt: diasAtras(-2) })], AGORA),
    ).toEqual([])
  })

  test('respeita o limite', () => {
    const lote = Array.from({ length: 5 }, (_, i) => card({ createdAt: diasAtras(i) }))
    expect(novosDaSemana(lote, AGORA, 3)).toHaveLength(3)
  })

  test('temDataDeCadastro diz se a ordenação por recentes faz sentido', () => {
    expect(temDataDeCadastro([card()])).toBe(false)
    expect(temDataDeCadastro([card({ createdAt: diasAtras(1) })])).toBe(true)
  })
})

describe('filtrarPortal / ordenarPortal', () => {
  const lista = [
    card({ type: 'casa', neighborhood: 'Centro', price: 400_000, bedrooms: 2, area: 90 }),
    card({ type: 'apartamento', neighborhood: 'Santa Fé', price: 300_000, bedrooms: 3, area: 70, highStandard: true }),
    card({ type: 'terreno', neighborhood: 'Centro', price: 200_000, bedrooms: 0, area: 450, parking: 0, suites: 0 }),
    card({ type: 'casa', neighborhood: 'Centro', purpose: 'aluguel', price: 3_000 }),
  ]

  test('sem filtro devolve tudo', () => {
    expect(filtrarPortal(lista, filtrosPortalVazios())).toHaveLength(4)
  })

  test('cada critério restringe', () => {
    const f = filtrosPortalVazios()
    expect(filtrarPortal(lista, { ...f, tipos: ['casa'] })).toHaveLength(2)
    expect(filtrarPortal(lista, { ...f, bairros: ['santa-fe'] })).toHaveLength(1)
    expect(filtrarPortal(lista, { ...f, quartos: 3 })).toHaveLength(2)
    expect(filtrarPortal(lista, { ...f, areaMin: 100 })).toHaveLength(2)
    expect(filtrarPortal(lista, { ...f, precoMax: 300_000 })).toHaveLength(3)
    expect(filtrarPortal(lista, { ...f, precoMin: 350_000 })).toHaveLength(1)
    expect(filtrarPortal(lista, { ...f, altoPadrao: true })).toHaveLength(1)
    expect(filtrarPortal(lista, { ...f, finalidade: 'aluguel' })).toHaveLength(1)
  })

  test('texto livre ignora acento e caixa', () => {
    expect(filtrarPortal(lista, { ...filtrosPortalVazios(), q: 'SANTA FE' })).toHaveLength(1)
  })

  test('a contagem de uma faceta não conta o próprio filtro dela', () => {
    const f = { ...filtrosPortalVazios(), tipos: ['casa' as const] }
    // Com "casa" marcada, "apartamento" ainda mostra quantos teria — não zero.
    expect(contagemPorTipo(lista, f).get('apartamento')).toBe(1)
    const g = { ...filtrosPortalVazios(), bairros: ['centro'] }
    expect(contagemPorBairro(lista, g).get('santa-fe')).toBe(1)
  })

  test('ordenações não alteram a lista original', () => {
    const copia = [...lista]
    expect(ordenarPortal(lista, 'menor')[0]!.price).toBe(3_000)
    expect(ordenarPortal(lista, 'maior')[0]!.price).toBe(400_000)
    expect(ordenarPortal(lista, 'area')[0]!.area).toBe(450)
    expect(lista).toEqual(copia)
  })

  test('"recente" põe o sem data por último', () => {
    const a = card({ createdAt: diasAtras(3) })
    const b = card({ createdAt: diasAtras(1) })
    const c = card()
    expect(ordenarPortal([c, a, b], 'recente')).toEqual([b, a, c])
  })

  test('filtrosAtivos conta faixa de preço como um só', () => {
    expect(filtrosAtivos(filtrosPortalVazios())).toBe(0)
    expect(
      filtrosAtivos({ ...filtrosPortalVazios(), precoMin: 1, precoMax: 2, tipos: ['casa', 'kitnet'], quartos: 2 }),
    ).toBe(4)
  })
})

describe('filtrosPortalDaQuery', () => {
  test('lê os parâmetros da busca da home', () => {
    const f = filtrosPortalDaQuery({ tipo: 'casa', quartos: '3', ate: '500000', q: 'centro', ordem: 'menor' })
    expect(f).toMatchObject({ tipos: ['casa'], quartos: 3, precoMax: 500_000, q: 'centro', ordem: 'menor' })
  })

  test('link adulterado não quebra nem filtra à toa', () => {
    expect(filtrosPortalDaQuery({ tipo: 'casaa', quartos: 'abc', ate: '-1' })).toEqual(filtrosPortalVazios())
  })
})

describe('buscaHref', () => {
  const bairros = [
    { slug: 'centro', label: 'Centro', temPagina: true },
    { slug: 'santa-fe', label: 'Santa Fé', temPagina: false },
  ]
  const base = { finalidade: 'venda' as const, bairro: '', tipo: '' as const, quartos: 0, ate: 0 }

  test('sem bairro vai para a página da finalidade, sem query', () => {
    expect(buscaHref(base, bairros)).toEqual({ path: '/imoveis/a-venda', query: {} })
    expect(buscaHref({ ...base, finalidade: 'aluguel' }, bairros).path).toBe('/imoveis/para-alugar')
  })

  test('bairro com página vai para ela, levando a finalidade', () => {
    expect(buscaHref({ ...base, finalidade: 'aluguel', bairro: 'centro' }, bairros)).toEqual({
      path: '/imoveis/bairro/centro',
      query: { finalidade: 'aluguel' },
    })
  })

  test('bairro abaixo do piso NÃO vira rota (daria 404): filtra por texto', () => {
    expect(buscaHref({ ...base, bairro: 'santa-fe' }, bairros)).toEqual({
      path: '/imoveis/a-venda',
      query: { q: 'Santa Fé' },
    })
  })

  test('slug desconhecido é ignorado', () => {
    expect(buscaHref({ ...base, bairro: 'inventado' }, bairros)).toEqual({ path: '/imoveis/a-venda', query: {} })
  })

  test('tipo, quartos e teto vão com os nomes de catalog-query; padrão não entra', () => {
    expect(buscaHref({ ...base, tipo: 'casa', quartos: 2, ate: 400_000 }, bairros).query).toEqual({
      tipo: 'casa',
      quartos: '2',
      ate: '400000',
    })
  })
})
