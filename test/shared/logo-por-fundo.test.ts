import { describe, expect, test } from 'vitest'
import { fundoDoCabecalho, logoDoRodape, logoPorFundo } from '~~/shared/utils/logo-por-fundo'

const azul = '#1e3a8a'
const amarelo = '#f2b705'
const duas = { logoUrl: 'clara.png', logoDarkUrl: 'escura.png' }

describe('logoPorFundo', () => {
  test('cada fundo com a sua logo', () => {
    expect(logoPorFundo(duas, 'claro')).toBe('clara.png')
    expect(logoPorFundo(duas, 'escuro')).toBe('escura.png')
  })

  // É a garantia de que ninguém muda de aparência antes de enviar a logo nova.
  test.each([null, undefined, '', '  '])('sem logo escura (%j), o fundo escuro segue com a clara', (logoDarkUrl) => {
    expect(logoPorFundo({ logoUrl: 'clara.png', logoDarkUrl }, 'escuro')).toBe('clara.png')
  })

  test('só com a escura, o fundo claro fica sem logo em vez de mostrar uma que some', () => {
    expect(logoPorFundo({ logoDarkUrl: 'escura.png' }, 'claro')).toBeNull()
  })

  test('sem tenant ou sem logo nenhuma: null', () => {
    expect(logoPorFundo(null, 'escuro')).toBeNull()
    expect(logoPorFundo({ logoUrl: '' }, 'claro')).toBeNull()
  })
})

describe('fundoDoCabecalho', () => {
  test('claro e escuro não dependem da cor da marca', () => {
    expect(fundoDoCabecalho({ headerStyle: 'claro', brandPrimary: azul })).toBe('claro')
    expect(fundoDoCabecalho({ headerStyle: 'escuro', brandPrimary: amarelo })).toBe('escuro')
  })

  // Logo branca sobre amarelo some tanto quanto preta sobre azul-marinho.
  test('cor da marca: decide pela cor', () => {
    expect(fundoDoCabecalho({ headerStyle: 'marca', brandPrimary: azul })).toBe('escuro')
    expect(fundoDoCabecalho({ headerStyle: 'marca', brandPrimary: amarelo })).toBe('claro')
  })

  test('cor inválida conta como escura, que é o que o texto branco do cabeçalho supõe', () => {
    expect(fundoDoCabecalho({ headerStyle: 'marca', brandPrimary: 'azul' })).toBe('escuro')
  })
})

describe('logoDoRodape', () => {
  test.each(['vitrine', 'portal', 'editorial'] as const)('%s: sem a escura, continua o nome em texto', (layout) => {
    expect(logoDoRodape({ logoUrl: 'clara.png', brandPrimary: azul }, layout)).toBeNull()
  })

  test.each(['vitrine', 'portal', 'editorial'] as const)('%s: com a escura, mostra a escura', (layout) => {
    expect(logoDoRodape({ ...duas, brandPrimary: azul }, layout)).toBe('escura.png')
  })

  test('marca clara só afeta a Vitrine, e nem ela no tema Alto padrão, de rodapé preto', () => {
    const t = { ...duas, brandPrimary: amarelo }
    expect(logoDoRodape(t, 'vitrine')).toBeNull()
    expect(logoDoRodape({ ...t, siteTheme: 'alto_padrao' }, 'vitrine')).toBe('escura.png')
    expect(logoDoRodape(t, 'portal')).toBe('escura.png')
    expect(logoDoRodape(t, 'editorial')).toBe('escura.png')
  })
})
