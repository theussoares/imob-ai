import { describe, expect, test } from 'vitest'
import { hubDescricao, hubMarca, hubTitulo } from '~~/shared/utils/hub-local'

/**
 * Os helpers que sobraram do hub local alimentam o título e a descrição padrão
 * da home. As ameaças: a descrição prometer o que a imobiliária não tem e o
 * lugar sair duas vezes quando o nome já traz o complemento de SEO.
 */

describe('textos', () => {
  test('título com UF, e sem UF não deixa hífen solto', () => {
    expect(hubTitulo('Três Lagoas', 'MS')).toBe('Imobiliária em Três Lagoas - MS')
    expect(hubTitulo('Três Lagoas', null)).toBe('Imobiliária em Três Lagoas')
    expect(hubTitulo(' Três Lagoas ', ' MS ')).toBe('Imobiliária em Três Lagoas - MS')
  })

  test('a descrição usa a contagem real e não promete tipo de imóvel', () => {
    const d = hubDescricao({ name: 'OLMI Imóveis', city: 'Três Lagoas', state: 'MS', imoveis: 12 })
    expect(d).toContain('12 imóveis disponíveis')
    expect(d).toContain('Três Lagoas - MS')
    expect(d).not.toMatch(/casas|apartamentos|terrenos/i)
    expect(hubDescricao({ name: 'X', city: 'A', imoveis: 1 })).toContain('1 imóvel disponível')
    expect(hubDescricao({ name: 'X', city: 'A', imoveis: 0 })).not.toMatch(/\b0 im/)
  })
})

describe('hubMarca', () => {
  test('tira o complemento de SEO que o nome já traz, para o lugar não sair duas vezes', () => {
    expect(hubMarca('OLMI Imóveis | Imobiliária em Três Lagoas')).toBe('OLMI Imóveis')
    const d = hubDescricao({ name: 'OLMI Imóveis | Imobiliária em Três Lagoas', city: 'Três Lagoas', state: 'MS', imoveis: 3 })
    expect(d.match(/Três Lagoas/g)).toHaveLength(1)
  })

  test('nome sem barra fica como está (e "|" colado numa palavra não corta)', () => {
    expect(hubMarca('Aurora Imóveis')).toBe('Aurora Imóveis')
    expect(hubMarca('A|B Imóveis')).toBe('A|B Imóveis')
  })
})
