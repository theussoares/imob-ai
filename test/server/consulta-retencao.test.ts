import { describe, expect, test } from 'vitest'
import { CONSULTA_RETENCAO_MESES, corteDeRetencaoDeConsultas } from '~~/shared/models/consulta'

/**
 * O prazo que a política de privacidade promete ao consultado é o que o expurgo
 * aplica: os dois leem esta constante. Mudar o número aqui muda a política junto
 * — e é por isso que o teste o fixa, para a mudança aparecer na revisão.
 */
describe('retenção da consulta cadastral', () => {
  test('6 meses, decisão do usuário em 17/12/2026', () => {
    expect(CONSULTA_RETENCAO_MESES).toBe(6)
  })

  test('o corte é a mesma hora, 6 meses antes', () => {
    expect(corteDeRetencaoDeConsultas(new Date('2026-12-17T12:00:00Z')).toISOString()).toBe('2026-06-17T12:00:00.000Z')
  })
})
