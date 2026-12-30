import { describe, expect, test } from 'vitest'
import { assertPropertyInput } from '~~/server/utils/validate'

/**
 * `/admin` grava imóvel por aqui. Mesma regra do `/gestao` (`errosImovel`):
 * publicado com quarto, banheiro ou área zerados vira "0 quartos · 0 m²" no
 * llms.txt e casa sem quarto no Google (VD-102 e VD3315 da Olmi, 11/12).
 */
const casa = (over: Record<string, unknown> = {}) => ({
  code: 'VD-1', title: 'Casa', type: 'casa', purpose: 'venda', price: 300000,
  bedrooms: 2, suites: 0, bathrooms: 1, parking: 0, area: 120, status: 'active',
  ...over,
})

describe('publicar pelo /admin exige medida', () => {
  test('casa completa passa (vaga zero é permitida)', () => {
    expect(() => assertPropertyInput(casa())).not.toThrow()
  })

  test.each([
    ['área zero', { area: 0 }, /área/],
    ['quartos e suítes zerados', { bedrooms: 0, suites: 0 }, /quartos/],
    ['sem banheiro', { bathrooms: 0 }, /banheiros/],
  ])('%s é recusado', (_, over, msg) => {
    expect(() => assertPropertyInput(casa(over))).toThrow(msg)
  })

  test('suítes contam como quartos', () => {
    expect(() => assertPropertyInput(casa({ bedrooms: 0, suites: 3 }))).not.toThrow()
  })

  test('rascunho incompleto passa', () => {
    expect(() => assertPropertyInput(casa({ status: 'draft', area: 0, bedrooms: 0, bathrooms: 0 }))).not.toThrow()
  })

  test('terreno precisa de área, não de quarto', () => {
    expect(() => assertPropertyInput(casa({ type: 'terreno', bedrooms: 0, bathrooms: 0 }))).not.toThrow()
    expect(() => assertPropertyInput(casa({ type: 'terreno', bedrooms: 0, bathrooms: 0, area: 0 }))).toThrow(/área/)
  })
})
