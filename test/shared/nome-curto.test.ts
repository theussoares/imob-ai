import { describe, expect, test } from 'vitest'
import { NOME_CURTO_MAX, letraDoIcone, nomeCurto } from '~~/shared/utils/nome-curto'

/**
 * O rótulo do app instalado comporta uns 12 caracteres, e o começo do nome de uma imobiliária quase sempre
 * é a parte que não distingue nada. Se a regra deixar «Imobiliária» no rótulo, todo app vira «Imobiliária…»
 * na tela de quem atende mais de uma, que é o problema que o nome curto existe para resolver.
 */
describe('nomeCurto', () => {
  test('tira as palavras do ramo das pontas', () => {
    expect(nomeCurto('Imobiliária Exemplo')).toBe('Exemplo')
    expect(nomeCurto('Casa Modelo Imóveis')).toBe('Casa Modelo')
    expect(nomeCurto('Corretora de Imóveis Horizonte')).toBe('Horizonte')
    expect(nomeCurto('Exemplo Negócios Imobiliários Ltda.')).toBe('Exemplo')
    expect(nomeCurto('IMOBILIARIA EXEMPLO')).toBe('EXEMPLO')
  })

  test('no meio a palavra genérica é parte do nome', () => {
    expect(nomeCurto('Casa e Lar')).toBe('Casa e Lar')
  })

  test('nunca passa do limite, e corta em palavra inteira', () => {
    expect(nomeCurto('Imobiliária Porto Seguro Exemplo')).toBe('Porto Seguro')
    expect(nomeCurto('Imobiliária Exemplonopolitana')!.length).toBeLessThanOrEqual(NOME_CURTO_MAX)
  })

  test('nome feito só de palavras genéricas fica como está, e vazio vira null', () => {
    expect(nomeCurto('Imóveis')).toBe('Imóveis')
    expect(nomeCurto('  ')).toBeNull()
    expect(nomeCurto(null)).toBeNull()
  })
})

describe('letraDoIcone', () => {
  test('vem do nome curto, não do nome: «Imobiliária» não vira «I»', () => {
    expect(letraDoIcone('Imobiliária Exemplo')).toBe('E')
    expect(letraDoIcone('Casa Modelo Imóveis')).toBe('C')
  })

  test('sem acento e em maiúscula, porque só há contorno para A–Z e 0–9', () => {
    expect(letraDoIcone('Imobiliária Éxito')).toBe('E')
    expect(letraDoIcone('Imóveis 3 Irmãos')).toBe('3')
  })

  test('fora de A–Z e 0–9 o ícone sai sem letra', () => {
    expect(letraDoIcone('Imobiliária Ωmega')).toBeNull()
    expect(letraDoIcone(null)).toBeNull()
  })
})
