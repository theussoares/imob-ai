import { describe, expect, test } from 'vitest'
import { filaCobrancas } from '../../domain/fila-cobrancas'
import type { Cobranca, Locacao } from '../../domain/types'
import { DOC, locacaoBase } from './fixtures-locacao'

const boleto = { documentoId: DOC, nome: 'boleto.pdf', anexadoEm: '01/11/2026 09:00', anexadoPor: 'Paulo' }
const cb = (competencia: string, extra: Partial<Cobranca> = {}): Cobranca => ({
  id: `cb-${competencia}`, competencia, valor: 2500, vencimento: `${competencia}-10`, ...extra,
})
const loc = (id: string, imovel: string, cobrancas: Cobranca[], extra: Partial<Locacao> = {}): Locacao => ({
  ...locacaoBase(), id, imovel, status: 'Ativa', cobrancas, ...extra,
})
const pendente = (id: string) => ({
  id, documentoId: DOC, nome: 'pix.png', valor: 1500, data: '2026-11-24',
  enviadoEm: '25/11/2026 10:00', enviadoPor: 'Bia', estado: 'pendente' as const,
})

// Cobrança paga entra no cenário em todos os grupos possíveis: a regra é que nenhum a aceite.
const A = loc('L-A', 'Casa A', [
  cb('2026-12'),
  cb('2026-11'),
  cb('2026-10', { pago: { data: '2026-10-09', comprovante: '' } }),
])
const B = loc('L-B', 'Casa B', [
  cb('2026-11', { boleto, segundaVia: { pedidoEm: '24/11/2026 08:00', pedidoPor: 'Bia' }, comprovantesCliente: [pendente('cc-1')] }),
  cb('2026-10', {
    boleto, pago: { data: '2026-10-09', comprovante: '' },
    segundaVia: { pedidoEm: '01/10/2026 08:00', pedidoPor: 'Bia' }, comprovantesCliente: [pendente('cc-9')],
  }),
  cb('2026-09', { boleto, comprovantesCliente: [{ ...pendente('cc-2'), estado: 'aceito' }, { ...pendente('cc-3'), estado: 'recusado' }] }),
])
const C = loc('L-C', 'Casa C', [cb('2026-11', { comprovantesCliente: [pendente('cc-1'), pendente('cc-2')] })])
const ARQUIVADA = loc('L-X', 'Casa X', [cb('2026-08', { segundaVia: { pedidoEm: 'x', pedidoPor: 'y' } })], { arquivado: true })
const ENCERRADA = loc('L-Y', 'Casa Y', [cb('2026-08')], { status: 'Encerrada', encerradaEm: '2026-09-01' })

describe('fila de cobranças do Financeiro', () => {
  const fila = filaCobrancas([A, B, C, ARQUIVADA, ENCERRADA])

  test('semBoleto: só não paga e sem boleto, por vencimento, sem arquivada nem encerrada', () => {
    expect(fila.semBoleto.map((i) => [i.locacaoId, i.cobrancaId, i.vencimento])).toEqual([
      ['L-A', 'cb-2026-11', '2026-11-10'],
      ['L-C', 'cb-2026-11', '2026-11-10'],
      ['L-A', 'cb-2026-12', '2026-12-10'],
    ])
    expect(fila.semBoleto[0]).toMatchObject({ imovel: 'Casa A', locatario: 'Bruno Costa', competencia: '2026-11' })
  })

  test('segundaVia: desde é o pedidoEm; a paga não entra', () => {
    expect(fila.segundaVia).toEqual([
      { locacaoId: 'L-B', imovel: 'Casa B', locatario: 'Bruno Costa', cobrancaId: 'cb-2026-11', competencia: '2026-11', vencimento: '2026-11-10', desde: '24/11/2026 08:00' },
    ])
  })

  test('comprovantes: um item por comprovante pendente, com comprovanteId; aceito, recusado e de paga ficam de fora', () => {
    expect(fila.comprovantes.map((i) => [i.locacaoId, i.comprovanteId, i.desde])).toEqual([
      ['L-B', 'cc-1', '25/11/2026 10:00'],
      ['L-C', 'cc-1', '25/11/2026 10:00'],
      ['L-C', 'cc-2', '25/11/2026 10:00'],
    ])
  })

  test('sem locações, os três grupos vêm vazios', () => {
    expect(filaCobrancas([])).toEqual({ semBoleto: [], segundaVia: [], comprovantes: [] })
  })

  test('locação em «Contrato e aluguel» com cobrança sem boleto aparece em semBoleto', () => {
    const D = loc('L-D', 'Casa D', [cb('2026-11')], { status: 'Contrato e aluguel' })
    expect(filaCobrancas([D]).semBoleto.map((i) => i.locacaoId)).toEqual(['L-D'])
  })

  test('segundaVia e comprovantes saem ordenados por vencimento, mesmo com a entrada fora de ordem', () => {
    const pedido = { pedidoEm: 'p', pedidoPor: 'Bia' }
    const E = loc('L-E', 'Casa E', [
      cb('2026-12', { boleto, segundaVia: pedido, comprovantesCliente: [pendente('cc-d')] }),
      cb('2026-09', { boleto, segundaVia: pedido, comprovantesCliente: [pendente('cc-s')] }),
      cb('2026-11', { boleto, segundaVia: pedido, comprovantesCliente: [pendente('cc-n')] }),
    ])
    const f = filaCobrancas([E])
    expect(f.segundaVia.map((i) => i.competencia)).toEqual(['2026-09', '2026-11', '2026-12'])
    expect(f.comprovantes.map((i) => i.comprovanteId)).toEqual(['cc-s', 'cc-n', 'cc-d'])
  })

  test('cobrança sem boleto e com segunda via pedida aparece nos dois grupos', () => {
    const F = loc('L-F', 'Casa F', [cb('2026-11', { segundaVia: { pedidoEm: 'p', pedidoPor: 'Bia' } })])
    const f = filaCobrancas([F])
    expect(f.semBoleto.map((i) => i.cobrancaId)).toEqual(['cb-2026-11'])
    expect(f.segundaVia.map((i) => i.cobrancaId)).toEqual(['cb-2026-11'])
  })
})
