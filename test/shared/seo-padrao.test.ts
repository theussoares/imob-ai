import { describe, it, expect } from 'vitest'
import { homeSeoPadrao, listagemSeoTitulo } from '../../shared/utils/seo-padrao'
import { hubDescricao } from '../../shared/utils/hub-local'

describe('homeSeoPadrao', () => {
  it('usa título e descrição do hub local quando há cidade', () => {
    const r = homeSeoPadrao({ name: 'OLMI Imóveis', city: 'Três Lagoas', state: 'MS' }, 99)
    expect(r?.title).toBe('Imobiliária em Três Lagoas - MS')
    expect(r?.description).toBe(
      hubDescricao({ name: 'OLMI Imóveis', city: 'Três Lagoas', state: 'MS', imoveis: 99 })
    )
  })

  it('devolve null sem cidade utilizável', () => {
    expect(homeSeoPadrao({ name: 'X', city: null, state: 'MS' }, 3)).toBeNull()
    expect(homeSeoPadrao({ name: 'X', city: '  ', state: 'MS' }, 3)).toBeNull()
  })
})

describe('listagemSeoTitulo', () => {
  it('junta cidade e UF com barra', () => {
    expect(listagemSeoTitulo('Casas à venda', 'Três Lagoas', 'MS')).toBe('Casas à venda em Três Lagoas/MS')
  })
  it('sem UF, só a cidade', () => {
    expect(listagemSeoTitulo('Casas à venda', 'Três Lagoas', null)).toBe('Casas à venda em Três Lagoas')
  })
  it('sem cidade, só o rótulo', () => {
    expect(listagemSeoTitulo('Casas à venda', null, 'MS')).toBe('Casas à venda')
    expect(listagemSeoTitulo('Casas à venda', '  ', 'MS')).toBe('Casas à venda')
  })
})
