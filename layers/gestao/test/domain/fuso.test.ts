import { describe, expect, test } from 'vitest'
import { instanteDoRelogio, rotuloQuando } from '../../domain/fuso'

/**
 * O campo de data do painel é lido no fuso da imobiliária, não no da máquina de quem digita. Se isto voltar a
 * usar `new Date(valor)`, a contestação lançada de um computador em outro fuso muda de hora no histórico e
 * pode cair do lado errado do fim do prazo.
 */
describe('instanteDoRelogio', () => {
  test('o horário digitado é o de Campo Grande (UTC-4), qualquer que seja o fuso da máquina', () => {
    expect(instanteDoRelogio('2026-12-14T23:30')?.toISOString()).toBe('2026-12-15T03:30:00.000Z')
    expect(rotuloQuando(instanteDoRelogio('2026-12-14T23:30')!.toISOString())).toBe('14/12/2026 23:30')
  })

  test('outro fuso explícito, com horário de verão', () => {
    expect(instanteDoRelogio('2026-07-01T12:00', 'Europe/Lisbon')?.toISOString()).toBe('2026-07-01T11:00:00.000Z')
  })

  test.each(['', '14/12/2026 23:30', '2026-12-14', '2026-12-14T23:30:00Z'])('fora do formato do campo: %j → null', (v) => {
    expect(instanteDoRelogio(v)).toBeNull()
  })
})
