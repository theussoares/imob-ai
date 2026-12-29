import { describe, expect, it } from 'vitest'
import { fundoDoCabecalho, logoPorFundo } from '../../shared/utils/logo-por-fundo'

describe('logoPorFundo', () => {
  it('fundo claro usa a logo clara, nunca a escura', () => {
    expect(logoPorFundo({ logoUrl: 'c.png', logoDarkUrl: 'e.png' }, 'claro')).toBe('c.png')
  })

  it('fundo escuro usa a logo escura', () => {
    expect(logoPorFundo({ logoUrl: 'c.png', logoDarkUrl: 'e.png' }, 'escuro')).toBe('e.png')
  })

  // É o que mantém todo cliente existente igual: sem a logo escura o site faz o que já fazia.
  it('fundo escuro sem logo escura cai na clara', () => {
    expect(logoPorFundo({ logoUrl: 'c.png', logoDarkUrl: null }, 'escuro')).toBe('c.png')
    expect(logoPorFundo({ logoUrl: 'c.png' }, 'escuro')).toBe('c.png')
  })

  it('só a logo escura e fundo claro: sem logo, em vez de traço branco sobre branco', () => {
    expect(logoPorFundo({ logoUrl: null, logoDarkUrl: 'e.png' }, 'claro')).toBeNull()
  })

  it('texto vazio ou só espaços conta como ausente', () => {
    expect(logoPorFundo({ logoUrl: '  ', logoDarkUrl: '' }, 'escuro')).toBeNull()
  })

  it('cabeçalho Marca e Escuro pedem fundo escuro; Claro e valor estranho, claro', () => {
    expect(fundoDoCabecalho('marca')).toBe('escuro')
    expect(fundoDoCabecalho('escuro')).toBe('escuro')
    expect(fundoDoCabecalho('claro')).toBe('claro')
    expect(fundoDoCabecalho(undefined)).toBe('claro')
  })
})
