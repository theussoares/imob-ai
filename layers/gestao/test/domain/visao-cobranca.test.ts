import { describe, expect, test } from 'vitest'
import { visaoDaCobranca } from '../../domain/visao-cobranca'
import type { Cobranca } from '../../domain/types'

const completa = (): Cobranca => ({
  id: 'cb-2026-12',
  competencia: '2026-12',
  valor: 2500,
  vencimento: '2026-12-10',
  pago: { data: '2026-12-09', comprovante: 'pix.pdf' },
  pagamentos: [{ id: 'p1', valor: 2500, data: '2026-12-09', forma: 'PIX', comprovante: 'pix.pdf' }],
  repasse: { valor: 2250, feito: true, repassado: 2250, data: '2026-12-12', comprovante: 'rep.pdf' },
  boleto: { documentoId: 'd1', nome: 'b.pdf', anexadoEm: '01/12/2026 09:00', anexadoPor: 'Paulo' },
  segundaVia: { pedidoEm: '05/12/2026 08:00', pedidoPor: 'Bia' },
  comprovantesCliente: [],
})

describe('o que cada perfil vê na cobrança', () => {
  test('quem vê valores recebe a cobrança inteira', () => {
    expect(visaoDaCobranca(completa(), true)).toEqual(completa())
  })

  test('cobrancasAluguel mantém valor, pagamentos, boleto, pedido e comprovantes, sem repasse', () => {
    const v = visaoDaCobranca(completa(), false)
    expect(v).not.toHaveProperty('repasse')
    expect(v).toMatchObject({ valor: 2500, vencimento: '2026-12-10', boleto: { documentoId: 'd1' }, segundaVia: { pedidoPor: 'Bia' }, comprovantesCliente: [] })
    expect(v.pagamentos).toHaveLength(1)
  })

  test('o marcador de pago perde o comprovante do pagamento (fica com quem vê valores)', () => {
    expect(visaoDaCobranca(completa(), false).pago).toEqual({ data: '2026-12-09', comprovante: '' })
  })

  test('aceita o recorte que o servidor já fez: sem repasse e sem comprovante no pago', () => {
    const doServidor = { ...completa(), repasse: undefined, pago: { data: '2026-12-09' } } as unknown as Cobranca
    const v = visaoDaCobranca(doServidor, false)
    expect(v.pago).toEqual({ data: '2026-12-09', comprovante: '' })
    expect(v).not.toHaveProperty('repasse')
  })

  test('campo que o domínio ganhe amanhã nasce escondido (allowlist)', () => {
    const v = visaoDaCobranca({ ...completa(), taxaInterna: 99 } as Cobranca, false)
    expect(JSON.stringify(v)).not.toMatch(/taxaInterna|2250/)
  })
})
