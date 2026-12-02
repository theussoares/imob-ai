import { describe, expect, test } from 'vitest'
import { legacyRedirectFor } from '~~/server/utils/legacy-urls'

const imovel = { type: 'casa' as const, bedrooms: 3, neighborhood: 'Centro', code: 'NC-0231' }
const lookup = (code: string) => (code.toLowerCase() === 'nc-0231' ? imovel : null)

describe('legacyRedirectFor', () => {
  test('/imovel/{codigo} vai para a URL nova', () => {
    expect(legacyRedirectFor('/imovel/NC-0231', {}, lookup)).toBe('/casa-3-quartos-centro/NC-0231')
  })

  // A busca por código sempre foi case-insensitive; o redirect não pode
  // introduzir um 404 que não existia.
  test('código em caixa diferente também redireciona', () => {
    expect(legacyRedirectFor('/imovel/nc-0231', {}, lookup)).toBe('/casa-3-quartos-centro/NC-0231')
  })

  test('código com espaço, vindo percent-encoded', () => {
    const outro = { type: 'terreno' as const, bedrooms: 0, neighborhood: null, code: 'V.D 005' }
    const l = (c: string) => (c === 'V.D 005' ? outro : null)
    expect(legacyRedirectFor('/imovel/V.D%20005', {}, l)).toBe('/terreno/V.D%20005')
  })

  test('código inexistente não redireciona — segue para o 404 normal', () => {
    expect(legacyRedirectFor('/imovel/NAO-EXISTE', {}, lookup)).toBeNull()
  })

  test('?purpose=aluguel na home vai para a página de pretensão', () => {
    expect(legacyRedirectFor('/', { purpose: 'aluguel' }, lookup)).toBe('/imoveis/para-alugar')
  })

  test('?purpose=venda também, para não deixar duas URLs do mesmo conteúdo', () => {
    expect(legacyRedirectFor('/', { purpose: 'venda' }, lookup)).toBe('/imoveis/a-venda')
  })

  test('home sem query não redireciona', () => {
    expect(legacyRedirectFor('/', {}, lookup)).toBeNull()
  })

  test('purpose desconhecido é ignorado', () => {
    expect(legacyRedirectFor('/', { purpose: 'qualquer' }, lookup)).toBeNull()
  })

  test('outras rotas passam batido', () => {
    expect(legacyRedirectFor('/imoveis/a-venda', {}, lookup)).toBeNull()
    expect(legacyRedirectFor('/casa-3-quartos-centro/NC-0231', {}, lookup)).toBeNull()
  })

  // fbclid/gclid vêm de Instagram, Facebook e Google Ads em todo link de saída:
  // perder o parâmetro no 301 apaga a atribuição de tráfego pago.
  test('/imovel/{codigo}?fbclid=... preserva o fbclid no destino', () => {
    expect(legacyRedirectFor('/imovel/NC-0231', { fbclid: 'abc' }, lookup)).toBe(
      '/casa-3-quartos-centro/NC-0231?fbclid=abc',
    )
  })

  test('?purpose=aluguel&fbclid=... vira a categoria com fbclid, sem o purpose', () => {
    const destino = legacyRedirectFor('/', { purpose: 'aluguel', fbclid: 'abc' }, lookup)
    expect(destino).toBe('/imoveis/para-alugar?fbclid=abc')
  })

  test('sem query nenhuma, o destino não sobra com "?" no fim', () => {
    expect(legacyRedirectFor('/imovel/NC-0231', {}, lookup)).toBe('/casa-3-quartos-centro/NC-0231')
    expect(legacyRedirectFor('/', { purpose: 'venda' }, lookup)).toBe('/imoveis/a-venda')
  })

  // A página da cidade saiu: qualquer /imobiliaria-<x> de um segmento vai para
  // a home, não só a da cidade do tenant (antes, slug desconhecido dava 404).
  test('/imobiliaria-<cidade> vai para a home', () => {
    expect(legacyRedirectFor('/imobiliaria-tres-lagoas', {}, () => null)).toBe('/')
    expect(legacyRedirectFor('/imobiliaria-qualquer', {}, () => null)).toBe('/')
  })

  test('/imobiliaria-<cidade>/ com barra final também vai para a home', () => {
    expect(legacyRedirectFor('/imobiliaria-tres-lagoas/', {}, () => null)).toBe('/')
    expect(legacyRedirectFor('/imobiliaria-tres-lagoas/', { fbclid: 'x' }, () => null)).toBe('/?fbclid=x')
    expect(legacyRedirectFor('/imobiliaria-a/b/', {}, () => null)).toBeNull()
  })

  test('/imobiliaria-<cidade> preserva a query (utm, fbclid)', () => {
    expect(legacyRedirectFor('/imobiliaria-tres-lagoas', { utm_source: 'x' }, () => null)).toBe('/?utm_source=x')
  })

  test('dois segmentos não são a página da cidade', () => {
    expect(legacyRedirectFor('/imobiliaria-a/b', {}, () => null)).toBeNull()
  })
})
