import { describe, expect, test } from 'vitest'
import { codigoImovelValido, codigosEquivalentes, padraoCodigoEquivalente } from '~~/shared/utils/property-code'

describe('codigoImovelValido', () => {
  test.each(['LC-010', 'VD-63', 'VD-055', 'LC-009', 'LC-007', 'NC-0231', 'IM-0001', 'nc-0231'])(
    'aceita %s',
    (c) => expect(codigoImovelValido(c)).toBe(true),
  )

  test('recusa código longo demais', () => {
    expect(codigoImovelValido('A'.repeat(33))).toBe(false)
    expect(codigoImovelValido('A'.repeat(32))).toBe(true)
  })

  test.each(['a%b', 'a_b', 'a/b', 'a b', '', '-X', 'a\\b', '../x'])('recusa %j', (c) =>
    expect(codigoImovelValido(c)).toBe(false),
  )
})

// O link `VD-63` do handoff da Olmi apontava para `VD-063` e dava 404. A
// equivalência é estreita de propósito: o 301 é permanente, e mandar o
// visitante para outro imóvel é pior que o 404.
describe('codigosEquivalentes', () => {
  test.each([
    ['VD-63', 'VD-063'],
    ['VD-063', 'VD-63'],
    ['vd-63', 'VD-0063'],
    ['IM-1', 'IM-0001'],
    ['VD-0', 'VD-000'],
    ['VD63', 'VD063'],
  ])('%s equivale a %s', (a, b) => expect(codigosEquivalentes(a, b)).toBe(true))

  test.each([
    ['VD-63', 'VD-163'],
    ['VD-63', 'VD-630'],
    ['VD-63', 'LC-063'],
    ['VD63', 'VD-063'],
    ['VD-63', 'VDA-063'],
    ['VD-63', 'VD-A63'],
    ['63', '063'],
    ['VD-63-B', 'VD-063-B'],
  ])('%s não equivale a %s', (a, b) => expect(codigosEquivalentes(a, b)).toBe(false))
})

describe('padraoCodigoEquivalente', () => {
  test('troca os zeros à esquerda por curinga, prefixo em maiúsculas', () => {
    expect(padraoCodigoEquivalente('VD-63')).toBe('VD-%63')
    expect(padraoCodigoEquivalente('vd-063')).toBe('VD-%63')
    expect(padraoCodigoEquivalente('IM-0001')).toBe('IM-%1')
    expect(padraoCodigoEquivalente('VD-000')).toBe('VD-%0')
    expect(padraoCodigoEquivalente('VD063')).toBe('VD%63')
  })

  // Sem padrão, nenhuma query sai: é o que impede código arbitrário de virar
  // varredura no banco.
  test.each(['63', 'VD-63-B', 'a%b', 'VD-6_3', '', 'A'.repeat(31) + '-1', '../x'])('recusa %j', (c) =>
    expect(padraoCodigoEquivalente(c)).toBeNull(),
  )
})
