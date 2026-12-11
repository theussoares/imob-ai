import { describe, expect, test } from 'vitest'
import { quartosEfetivos } from '~~/shared/utils/quartos'
import { propertySlug } from '~~/shared/utils/property-url'
import { propertyTitle } from '~~/shared/utils/property-title'
import { propertyJsonLd } from '~~/shared/utils/property-jsonld'
import { erroCodigoNovo } from '~~/shared/utils/property-code'
import { errosImovel, formImovelVazio, type NovoImovel } from '~~/layers/gestao/domain/imoveis-acoes'
import { imovelPublico } from '../helpers/imovel-publico'

/**
 * Fase 1 do SEO local da Olmi (spec 2026-12-11). Cada caso aqui é um dado real
 * do banco de 11/12, não exemplo inventado: o VD-102 (3 suítes, quartos 0), o
 * "CASA BAIRRO SANTA HELENA" no campo bairro, o "LC 012" com espaço.
 */

describe('quartos efetivos: suíte conta quando quartos ficou zerado', () => {
  test('VD-102: 3 suítes e quartos 0 anuncia 3 quartos', () => {
    expect(quartosEfetivos({ type: 'casa', bedrooms: 0, suites: 3 })).toBe(3)
  })

  // Somar contaria a mesma suíte duas vezes em todo cadastro bem preenchido.
  test('com quartos preenchido, as suítes não somam', () => {
    expect(quartosEfetivos({ type: 'casa', bedrooms: 3, suites: 1 })).toBe(3)
  })

  // Em produção há terreno com `suites: 400` (a metragem no campo errado).
  test('tipo sem quarto não anuncia quarto, nem com suíte gravada', () => {
    expect(quartosEfetivos({ type: 'terreno', bedrooms: 0, suites: 400 })).toBe(0)
  })
})

describe('slug do imóvel', () => {
  const base = { type: 'casa' as const, bedrooms: 0, suites: 0, code: 'X-1' }

  test('suítes entram no slug quando quartos ficou zerado', () => {
    expect(propertySlug({ ...base, suites: 3, neighborhood: 'Jardim dos Ipês' })).toBe('casa-3-quartos-jardim-dos-ipes')
  })

  // A auditoria achou "casa-1-quartos" no sitemap.
  test('um quarto sai no singular', () => {
    expect(propertySlug({ ...base, bedrooms: 1, neighborhood: 'Centro' })).toBe('casa-1-quarto-centro')
  })

  test('o tipo repetido no começo do bairro some', () => {
    expect(propertySlug({ ...base, bedrooms: 2, neighborhood: 'CASA BAIRRO SANTA HELENA' })).toBe(
      'casa-2-quartos-bairro-santa-helena',
    )
  })

  // "Vila Casa Verde" é um nome; só o prefixo igual ao tipo deste imóvel sai.
  test('a palavra do tipo no meio do bairro fica', () => {
    expect(propertySlug({ ...base, bedrooms: 2, neighborhood: 'Vila Casa Verde' })).toBe('casa-2-quartos-vila-casa-verde')
  })

  test('tipo diferente do prefixo não corta nada', () => {
    expect(propertySlug({ ...base, type: 'apartamento', bedrooms: 2, neighborhood: 'Casa Branca' })).toBe(
      'apartamento-2-quartos-casa-branca',
    )
  })
})

describe('título e JSON-LD', () => {
  test('título da busca conta as suítes', () => {
    expect(propertyTitle(imovelPublico({ bedrooms: 0, suites: 3 }))).toBe(
      'Casa 3 quartos à venda no Jardim dos Ipês, Três Lagoas',
    )
  })

  test('JSON-LD: numberOfRooms com as suítes', () => {
    const ld = propertyJsonLd(imovelPublico({ bedrooms: 0, suites: 3 }), { canonical: 'https://x/c' })
    expect(ld.numberOfRooms).toBe(3)
  })

  // `p.title` é texto interno ("CASA ALTO PADRAO..."): o nome do JSON-LD é o
  // mesmo título composto do <title>, e não o grito do cadastro.
  test('JSON-LD: o nome é o título composto, não o do cadastro', () => {
    const ld = propertyJsonLd(imovelPublico(), { canonical: 'https://x/c' })
    expect(ld.name).toBe('Casa 3 quartos à venda no Jardim dos Ipês, Três Lagoas')
    expect(JSON.stringify(ld)).not.toContain('PADRAO')
  })
})

describe('código de imóvel novo', () => {
  test.each(['IM-0001', 'VD-102', 'LC-012', 'VD3315', '102'])('%s é aceito', (c) => {
    expect(erroCodigoNovo(c)).toBeNull()
  })

  // "LC 012" virava `LC%20012` na URL.
  test.each(['LC 012', 'V.D- 0010', 'A.V 0011', 'VD--1', '-VD1', 'VD-'])('%s é recusado', (c) => {
    expect(erroCodigoNovo(c)).not.toBeNull()
  })
})

describe('publicar exige medida (/gestao)', () => {
  const casa = (over: Partial<NovoImovel>): NovoImovel => ({
    ...formImovelVazio('b1'),
    title: 'Casa', type: 'casa', purpose: 'venda', price: 300000, neighborhood: 'Centro', city: 'Três Lagoas',
    state: 'MS', area: 120, bedrooms: 2, bathrooms: 1, ownerName: 'Fulano',
    ...over,
  })

  test('casa ativa com quartos zerado é recusada', () => {
    expect(errosImovel(casa({ bedrooms: 0 })).bedrooms).toMatch(/quartos/)
  })

  test('casa ativa sem banheiro é recusada', () => {
    expect(errosImovel(casa({ bathrooms: 0 })).bathrooms).toMatch(/banheiros/)
  })

  // Rascunho é cadastro em andamento: pode ficar incompleto.
  test('rascunho incompleto passa', () => {
    const e = errosImovel(casa({ status: 'draft', bedrooms: 0, bathrooms: 0 }))
    expect(e.bedrooms).toBeUndefined()
    expect(e.bathrooms).toBeUndefined()
  })

  test('terreno ativo não precisa de quarto', () => {
    const e = errosImovel(casa({ type: 'terreno', bedrooms: 0, bathrooms: 0 }))
    expect(e.bedrooms).toBeUndefined()
    expect(e.bathrooms).toBeUndefined()
  })

  // Casa sem garagem existe; zero de vaga não aparece em lugar nenhum.
  test('vaga zero não impede publicar', () => {
    expect(errosImovel(casa({ parking: 0 })).parking).toBeUndefined()
  })
})
