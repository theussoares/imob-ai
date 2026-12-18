import { describe, expect, test } from 'vitest'
import { dominioDeReferencia, ehRobo, filtrosDeBusca, origemValida } from '~~/shared/utils/classificados-rastreio'

describe('ehRobo', () => {
  test('crawlers e prévia de link não contam como visita', () => {
    expect(ehRobo('Googlebot/2.1')).toBe(true)
    expect(ehRobo('WhatsApp/2.23.20 A')).toBe(true)
    expect(ehRobo('facebookexternalhit/1.1')).toBe(true)
  })
  test('UA ausente ou vazio é robô', () => {
    expect(ehRobo(undefined)).toBe(true)
    expect(ehRobo('')).toBe(true)
  })
  test('navegador de celular é gente', () => {
    expect(ehRobo('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36')).toBe(false)
  })
})

describe('origemValida', () => {
  test('slug aceito', () => expect(origemValida('grupo-centro')).toBe('grupo-centro'))
  test('maiúscula e espaço recusados', () => expect(origemValida('Grupo Centro')).toBeNull())
  test('41 caracteres recusados', () => expect(origemValida('a'.repeat(41))).toBeNull())
  test('não string recusado', () => expect(origemValida(42)).toBeNull())
})

describe('dominioDeReferencia', () => {
  test('devolve só o host de quem indicou', () => {
    expect(dominioDeReferencia('https://www.google.com/search?q=casa', 'classificados.exemplo.com')).toBe('www.google.com')
  })
  test('o próprio host e referrer ausente ou inválido dão null', () => {
    expect(dominioDeReferencia('https://classificados.exemplo.com/x', 'classificados.exemplo.com')).toBeNull()
    expect(dominioDeReferencia(undefined, 'a.com')).toBeNull()
    expect(dominioDeReferencia('não é url', 'a.com')).toBeNull()
  })
})

describe('filtrosDeBusca', () => {
  test('descarta chaves desconhecidas e valores inválidos', () => {
    expect(filtrosDeBusca({ purpose: 'aluguel', x: 1, precoMax: 'abc' })).toEqual({ purpose: 'aluguel' })
  })
  test('aceita número vindo de query string', () => {
    expect(filtrosDeBusca({ type: 'casa', precoMax: '2000', quartosMin: 2, neighborhood: 'Centro' }))
      .toEqual({ type: 'casa', precoMax: 2000, quartosMin: 2, neighborhood: 'Centro' })
  })
  test('sem filtro válido devolve null', () => {
    expect(filtrosDeBusca({ foo: 'bar' })).toBeNull()
    expect(filtrosDeBusca('x')).toBeNull()
  })
})
