import { describe, expect, test } from 'vitest'
import { codigoImovelValido } from '~~/shared/utils/property-code'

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
