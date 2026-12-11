import { describe, expect, test } from 'vitest'
import {
  algumaSecaoLigada,
  dataValida,
  mcmvPublicavel,
  NENHUMA_SECAO,
  premiumEfetivo,
  PREMIUM_SITE_OFF,
  secoesLigadas,
  sanitizePremiumSite,
  teaserPublicavel,
} from '~~/shared/utils/premium-site'
import { frasesDoResumo, resumoDoCatalogo } from '~~/shared/utils/catalogo-resumo'
import { trilhaDoImovel } from '~~/shared/utils/property-trilha'
import { dataBr, elegiveisMcmv, resumoMcmv } from '~~/shared/utils/mcmv'
import { marcaCurta } from '~~/shared/utils/marca'
import { lerReview, nomeAbreviado } from '~~/shared/utils/review'
import { instagramPermalink, sanitizeAboutContent } from '~~/shared/utils/about-content'
import { lugarDoImovel, propertyJsonLd } from '~~/shared/utils/property-jsonld'
import { realEstateAgentJsonLd } from '~~/shared/utils/tenant-jsonld'
import type { PropertyPurpose } from '~~/shared/models/property'
import type { PropertyType } from '~~/shared/models/property-type'
import type { Tenant } from '~~/shared/models/tenant'
import { imovelPublico } from '../helpers/imovel-publico'

type Item = { type: PropertyType; purpose: PropertyPurpose; price: number; neighborhood: string | null; acceptsMcmv?: boolean }
const item = (o: Partial<Item> = {}): Item => ({ type: 'casa', purpose: 'venda', price: 300000, neighborhood: 'Centro', ...o })
const varios = (n: number, o: Partial<Item>) => Array.from({ length: n }, () => item(o))

describe('premium_site: o que vai ao HTML é saneado', () => {
  test('seção só liga com `true` de verdade ("true", 1 não valem)', () => {
    const p = sanitizePremiumSite({ sections: { mcmv: 'true', reviews: 1, aboutTeaser: true, inventada: true } })
    expect(p.sections).toEqual({ mcmv: false, reviews: false, aboutTeaser: true, areaGuides: false })
  })

  test('data de calendário impossível não passa (é o campo que dá credibilidade às faixas)', () => {
    expect(dataValida('2026-02-31')).toBeNull()
    expect(dataValida('2026-13-01')).toBeNull()
    expect(dataValida('05/03/2026')).toBeNull()
    expect(dataValida('2026-03-05')).toBe('2026-03-05')
  })

  test('faixa sem renda some; lista tem teto', () => {
    const p = sanitizePremiumSite({
      mcmv: { faixas: [{ name: 'Faixa 1' }, ...Array.from({ length: 12 }, (_, i) => ({ name: `F${i}`, income: 'até X' }))] },
    })
    expect(p.mcmv.faixas.every((f) => f.income)).toBe(true)
    expect(p.mcmv.faixas).toHaveLength(8)
  })

  test('link só https: javascript: e http: viram null', () => {
    expect(sanitizePremiumSite({ googleReviewUrl: 'javascript:alert(1)' }).googleReviewUrl).toBeNull()
    expect(sanitizePremiumSite({ aboutTeaser: { photoUrl: 'http://x.com/a.jpg' } }).aboutTeaser.photoUrl).toBeNull()
    expect(sanitizePremiumSite({ googleReviewUrl: 'https://g.page/r/abc/review' }).googleReviewUrl).toBe('https://g.page/r/abc/review')
  })

  test('campo desconhecido não chega ao SSR', () => {
    expect(JSON.stringify(sanitizePremiumSite({ html: '<script>', mcmv: { html: '<b>' } }))).not.toContain('<')
  })

  test('pacote desligado não tem seção nenhuma', () => {
    expect(algumaSecaoLigada(PREMIUM_SITE_OFF)).toBe(false)
  })
})

describe('premium_site: uma flag por seção', () => {
  const tudoLigado = sanitizePremiumSite({
    sections: { mcmv: true, reviews: true, aboutTeaser: true, areaGuides: true },
    mcmv: { faixas: [{ name: 'Faixa 1', income: 'Até R$ 2.850' }], checkedOn: '2026-12-01' },
    aboutTeaser: { name: 'Fulano', text: 'Texto' },
    googleReviewUrl: 'https://g.page/r/abc/review',
  })

  test('seção ligada no painel mas não contratada não vai ao ar, e o conteúdo dela some', () => {
    // O painel guarda a config; o contrato decide. Sem zerar o conteúdo, o
    // texto do MCMV iria no payload de um tenant que não paga por ele.
    const p = premiumEfetivo(tudoLigado, { ...NENHUMA_SECAO, areaGuides: true, reviews: true })
    expect(p.sections).toEqual({ mcmv: false, reviews: true, aboutTeaser: false, areaGuides: true })
    expect(p.mcmv.faixas).toEqual([])
    expect(p.aboutTeaser.name).toBeFalsy()
    expect(p.googleReviewUrl).toBe('https://g.page/r/abc/review')
  })

  test('contratada mas desligada no painel também fica fora', () => {
    const p = premiumEfetivo(sanitizePremiumSite({ sections: { reviews: false }, googleReviewUrl: 'https://g.page/x' }), {
      ...NENHUMA_SECAO,
      reviews: true,
    })
    expect(p).toEqual(PREMIUM_SITE_OFF)
  })

  test('nenhuma contratada: pacote desligado inteiro', () => {
    expect(premiumEfetivo(tudoLigado, NENHUMA_SECAO)).toEqual(PREMIUM_SITE_OFF)
  })

  test('secoesLigadas lista só o que o painel ligou (é o que vai à consulta de entitlement)', () => {
    expect(secoesLigadas(sanitizePremiumSite({ sections: { mcmv: true, areaGuides: true } }))).toEqual(['mcmv', 'areaGuides'])
    expect(secoesLigadas(PREMIUM_SITE_OFF)).toEqual([])
  })
})

describe('MCMV: a página só existe com faixa e data', () => {
  const base = { sections: { mcmv: true }, mcmv: { faixas: [{ name: 'Faixa 1', income: 'Até R$ 2.850' }], checkedOn: '2026-12-01' } }

  test('completa: publicável', () => {
    expect(mcmvPublicavel(sanitizePremiumSite(base))).toBe(true)
  })

  test('sem data, sem faixa ou com a seção desligada: 404', () => {
    expect(mcmvPublicavel(sanitizePremiumSite({ ...base, mcmv: { ...base.mcmv, checkedOn: '' } }))).toBe(false)
    expect(mcmvPublicavel(sanitizePremiumSite({ ...base, mcmv: { ...base.mcmv, faixas: [] } }))).toBe(false)
    expect(mcmvPublicavel(sanitizePremiumSite({ ...base, sections: { mcmv: false } }))).toBe(false)
    expect(mcmvPublicavel(undefined)).toBe(false)
  })

  test('aluguel marcado como MCMV não entra (aluguel não se financia)', () => {
    const lista = [item({ acceptsMcmv: true }), item({ acceptsMcmv: true, purpose: 'aluguel' }), item({ acceptsMcmv: false })]
    expect(elegiveisMcmv(lista)).toHaveLength(1)
  })

  test('o retrato sai da carteira e cita a cidade', () => {
    const { frases } = resumoMcmv([item({ acceptsMcmv: true, price: 200000 }), item({ acceptsMcmv: true, price: 250000 })], 'Três Lagoas')
    expect(frases[0]).toBe('Hoje são 2 imóveis aceitando o programa em Três Lagoas: 2 à venda, de R$ 200.000 a R$ 250.000.')
  })

  test('data na página em dd/mm/aaaa', () => {
    expect(dataBr('2026-03-05')).toBe('05/03/2026')
  })
})

describe('chamada do corretor', () => {
  test('precisa de nome e texto; foto é opcional', () => {
    expect(teaserPublicavel(sanitizePremiumSite({ sections: { aboutTeaser: true }, aboutTeaser: { name: 'Olmiton', text: 'Atendo há 10 anos.' } }))).toBe(true)
    expect(teaserPublicavel(sanitizePremiumSite({ sections: { aboutTeaser: true }, aboutTeaser: { name: 'Olmiton' } }))).toBe(false)
  })
})

describe('guia de bairro e categoria: só o que dá para contar', () => {
  test('preço zero ("sob consulta") não vira "a partir de R$ 0"', () => {
    const r = resumoDoCatalogo([item({ price: 0 }), item({ price: 400000 })], [])
    expect(r.finalidades[0]).toMatchObject({ count: 2, min: 400000, max: 400000 })
    expect(frasesDoResumo(r, 'no Centro')[0]).toBe('Hoje são 2 imóveis no Centro: 2 à venda, por R$ 400.000.')
  })

  test('todos sem preço: conta sem faixa', () => {
    const r = resumoDoCatalogo([item({ price: 0 })], [])
    expect(frasesDoResumo(r, 'aqui')[0]).toBe('Hoje são 1 imóvel aqui: 1 à venda.')
  })

  test('aluguel diz "por mês"; composição só com mais de um tipo, no singular certo', () => {
    const r = resumoDoCatalogo(
      [item({ purpose: 'aluguel', price: 1200 }), item({ purpose: 'aluguel', price: 2500, type: 'apartamento' })],
      [],
    )
    const [f1, f2] = frasesDoResumo(r, 'no Centro')
    expect(f1).toContain('2 para alugar, de R$ 1.200 a R$ 2.500 por mês')
    expect(f2).toBe('Por tipo: 1 apartamento e 1 casa.')
    expect(frasesDoResumo(resumoDoCatalogo([item()], []), 'x')).toHaveLength(1)
  })

  test('outros bairros: só os que têm página, sem o atual', () => {
    const catalogo = [...varios(3, { neighborhood: 'Centro' }), ...varios(4, { neighborhood: 'Vila Nova' }), ...varios(2, { neighborhood: 'Ipê' })]
    const r = resumoDoCatalogo(catalogo.slice(0, 3), catalogo, { excluirBairroSlug: 'centro' })
    expect(r.bairros.map((b) => b.slug)).toEqual(['vila-nova'])
  })

  test('na categoria, o bairro conta só o que é da categoria', () => {
    const catalogo = [...varios(3, { neighborhood: 'Centro' }), ...varios(3, { neighborhood: 'Centro', type: 'terreno' })]
    const casas = catalogo.filter((i) => i.type === 'casa')
    expect(resumoDoCatalogo(casas, catalogo, { bairrosDosItens: true }).bairros[0]).toMatchObject({ slug: 'centro', count: 3 })
  })

  test('vazio não gera frase', () => {
    expect(frasesDoResumo(resumoDoCatalogo([], []), 'x')).toEqual([])
  })
})

describe('trilha do imóvel', () => {
  test('tipo e bairro com página entram; sem página, cai na pretensão e some o bairro', () => {
    const catalogo = varios(3, { neighborhood: 'Jardim dos Ipês' })
    expect(trilhaDoImovel(catalogo[0]!, catalogo)).toEqual({
      categoria: { label: 'Casas à venda', href: '/imoveis/casas-a-venda' },
      bairro: { label: 'Jardim dos Ipês', href: '/imoveis/bairro/jardim-dos-ipes' },
    })
    const magro = [item({ neighborhood: 'Lapa' })]
    expect(trilhaDoImovel(magro[0]!, magro)).toEqual({
      categoria: { label: 'Imóveis à venda', href: '/imoveis/a-venda' },
      bairro: null,
    })
  })
})

describe('marca no título', () => {
  test('o slogan depois de " | " sai; hífen colado fica', () => {
    expect(marcaCurta('OLMI Imóveis | Imobiliária em Três Lagoas')).toBe('OLMI Imóveis')
    expect(marcaCurta('Aurora Imóveis - Desde 1998')).toBe('Aurora Imóveis')
    expect(marcaCurta('Casa-Forte Imóveis')).toBe('Casa-Forte Imóveis')
    expect(marcaCurta('')).toBe('')
  })

  test('RealEstateAgent leva a marca curta e guarda o nome inteiro em alternateName', () => {
    const t = { name: 'OLMI Imóveis | Imobiliária em Três Lagoas', alternateNames: [], city: 'Três Lagoas' } as unknown as Tenant
    const ld = realEstateAgentJsonLd(t, 'https://olmi.com.br')
    expect(ld.name).toBe('OLMI Imóveis')
    expect(ld.alternateName).toEqual(['OLMI Imóveis | Imobiliária em Três Lagoas'])
  })
})

describe('JSON-LD do imóvel: bairro em containedInPlace, não no endereço', () => {
  test('bairro dentro da cidade', () => {
    expect(lugarDoImovel({ neighborhood: 'Jardim dos Ipês', city: 'Três Lagoas' })).toEqual({
      '@type': 'Place',
      name: 'Jardim dos Ipês',
      containedInPlace: { '@type': 'City', name: 'Três Lagoas' },
    })
    expect(lugarDoImovel({ neighborhood: null, city: 'Três Lagoas' })).toBeUndefined()
  })

  test('o endereço continua só com cidade e UF', () => {
    const ld = propertyJsonLd(imovelPublico(), { canonical: 'https://x/y' })
    expect(ld.address).not.toHaveProperty('streetAddress')
    expect(ld.containedInPlace?.name).toBe('Jardim dos Ipês')
  })
})

describe('avaliações', () => {
  test('nome no site: primeiro nome e inicial do último', () => {
    expect(nomeAbreviado('Maria da Silva Souza')).toBe('Maria S.')
    expect(nomeAbreviado('  joana  ')).toBe('joana')
    expect(nomeAbreviado('Ana élida')).toBe('Ana É.')
  })

  test('validação: nota 1–5, data real e não futura, texto obrigatório', () => {
    const ok = { authorName: 'Maria', rating: 5, body: 'Ótimo', reviewedOn: '2026-01-10' }
    expect(lerReview(ok)).toMatchObject({ ok: true, review: { status: 'pending', source: 'manual' } })
    expect(lerReview({ ...ok, rating: 6 }).ok).toBe(false)
    expect(lerReview({ ...ok, rating: 4.5 }).ok).toBe(false)
    expect(lerReview({ ...ok, reviewedOn: '2999-01-01' }).ok).toBe(false)
    expect(lerReview({ ...ok, reviewedOn: '2026-02-31' }).ok).toBe(false)
    expect(lerReview({ ...ok, body: '  ' }).ok).toBe(false)
    expect(lerReview({ ...ok, status: 'publicada' })).toMatchObject({ ok: true, review: { status: 'pending' } })
  })
})

describe('bloco de vídeos do Instagram', () => {
  test('só post/reel do Instagram, normalizado e sem rastreio', () => {
    expect(instagramPermalink('https://www.instagram.com/reel/C1a2B3c4D5e/?igsh=abc')).toBe('https://www.instagram.com/reel/C1a2B3c4D5e/')
    expect(instagramPermalink('https://instagram.com/olmi/reels/C1a2B3c4D5e')).toBe('https://www.instagram.com/reel/C1a2B3c4D5e/')
    expect(instagramPermalink('https://www.instagram.com/p/C1a2B3c4D5e/')).toBe('https://www.instagram.com/p/C1a2B3c4D5e/')
    expect(instagramPermalink('https://evil.com/reel/C1a2B3c4D5e/')).toBeNull()
    expect(instagramPermalink('https://www.instagram.com.evil.com/reel/C1a2B3c4D5e/')).toBeNull()
    expect(instagramPermalink('javascript:alert(1)')).toBeNull()
  })

  test('bloco sem link válido some; repetido entra uma vez', () => {
    const c = sanitizeAboutContent({
      blocks: [
        { type: 'instagram', title: '', urls: ['x', ''] },
        { type: 'instagram', title: 'Tour', urls: ['https://www.instagram.com/reel/AAAAA1/', 'https://instagram.com/reel/AAAAA1'] },
      ],
    })
    expect(c.blocks).toEqual([{ type: 'instagram', title: 'Tour', urls: ['https://www.instagram.com/reel/AAAAA1/'] }])
  })
})
