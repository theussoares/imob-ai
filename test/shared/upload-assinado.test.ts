import { expect, test } from 'vitest'
import { percentualEnviado } from '~~/shared/utils/upload-assinado'

test('percentualEnviado: inteiro para baixo, entre 0 e 100, total desconhecido dá 0', () => {
  expect(percentualEnviado(0, 1000)).toBe(0)
  expect(percentualEnviado(599, 1000)).toBe(59)
  expect(percentualEnviado(1000, 1000)).toBe(100)
  expect(percentualEnviado(1200, 1000)).toBe(100)
  expect(percentualEnviado(10, 0)).toBe(0)
})
