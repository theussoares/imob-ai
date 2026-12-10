import { describe, expect, test } from 'vitest'
import { acaoDoSino, fraseDasNovas, quandoDoSino, rotuloDoSino } from '~~/shared/utils/portal-sino'

// 15:00Z é 11:00 em Campo Grande (UTC-4): 10/12/2026.
const agora = new Date('2026-12-10T15:00:00Z')

describe('sino da Área do Cliente', () => {
  test('hoje e ontem com a hora; antes disso dd/mm', () => {
    expect(quandoDoSino('10/12/2026 09:12', agora)).toEqual({ texto: 'hoje, 09:12', datetime: '2026-12-10T09:12-04:00' })
    expect(quandoDoSino('09/12/2026 16:05', agora)).toEqual({ texto: 'ontem, 16:05', datetime: '2026-12-09T16:05-04:00' })
    expect(quandoDoSino('01/12/2026 10:40', agora).texto).toBe('01/12')
  })
  test('«hoje» é o dia de Campo Grande, não o de UTC', () => {
    // 02:30Z do dia 11 ainda é dia 10 em Campo Grande (UTC-4).
    expect(quandoDoSino('10/12/2026 20:00', new Date('2026-12-11T02:30:00Z')).texto).toBe('hoje, 20:00')
  })
  test('virada de ano: 31/12 é ontem em 01/01, e ano anterior mostra o ano', () => {
    const ano = new Date('2027-01-01T15:00:00Z')
    expect(quandoDoSino('31/12/2026 22:00', ano).texto).toBe('ontem, 22:00')
    expect(quandoDoSino('28/11/2026 10:00', ano).texto).toBe('28/11/2026')
  })
  test('virada de mês: 30/11 é ontem em 01/12', () => {
    expect(quandoDoSino('30/11/2026 08:00', new Date('2026-12-01T15:00:00Z')).texto).toBe('ontem, 08:00')
  })
  test('fora do formato: texto cru, sem datetime', () => {
    expect(quandoDoSino('', agora)).toEqual({ texto: '', datetime: null })
    expect(quandoDoSino('10/12/2026', agora)).toEqual({ texto: '10/12/2026', datetime: null })
  })
  test('competência AAAA-MM vira mês por extenso; o resto fica', () => {
    expect(acaoDoSino('Recusou o comprovante do cliente de 2026-12')).toBe('Recusou o comprovante do cliente de dezembro de 2026')
    expect(acaoDoSino('Registrou o pagamento de 2026-11 (boleto)')).toBe('Registrou o pagamento de novembro de 2026 (boleto)')
    expect(acaoDoSino('Gerou a cobrança de 2026-13')).toBe('Gerou a cobrança de 2026-13')
    expect(acaoDoSino('Gerou a cobrança de 2026')).toBe('Gerou a cobrança de 2026')
    expect(acaoDoSino('Encerrou a locação')).toBe('Encerrou a locação')
    expect(acaoDoSino('Vencimento alterado para 2026-12-10')).toBe('Vencimento alterado para 2026-12-10')
  })
  test('rótulo do botão e frase das novas, com singular', () => {
    expect(rotuloDoSino(0)).toBe('Atividades recentes')
    expect(rotuloDoSino(1)).toBe('Atividades recentes, 1 nova')
    expect(rotuloDoSino(2)).toBe('Atividades recentes, 2 novas')
    expect(fraseDasNovas(0)).toBeNull()
    expect(fraseDasNovas(1)).toBe('1 nova desde a última vez que você abriu, neste aparelho.')
    expect(fraseDasNovas(2)).toBe('2 novas desde a última vez que você abriu, neste aparelho.')
  })
})
