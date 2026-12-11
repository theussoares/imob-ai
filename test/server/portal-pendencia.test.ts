import { describe, expect, test } from 'vitest'
import { pendenciaDoContrato } from '~~/layers/gestao/domain/portal-pendencia'
import { ROTULO_PENDENCIA, type PapelPortal } from '~~/shared/models/portal-gestao'
import type { Cobranca, ComprovanteCliente, Locacao } from '~~/layers/gestao/domain/types'
import { DOC, locacaoBase, Q } from '../../layers/gestao/test/domain/fixtures-locacao'

/**
 * A ameaça é a marca errada na troca de contrato: acender sem motivo (boleto no prazo, repasse pendente)
 * ensina a pessoa a ignorá-la; apagar com motivo esconde o aluguel atrasado. Cada caso fixa uma linha da
 * tabela da spec B2.
 */

const HOJE = '2026-12-11'
const PAPEIS: PapelPortal[] = ['inquilino', 'proprietario', 'fiador']

const comp = (id: string, estado: ComprovanteCliente['estado']): ComprovanteCliente => ({
  id, documentoId: DOC, nome: `${id}.png`, valor: 2500, data: '2026-12-01', enviadoEm: Q, enviadoPor: 'Bruno Costa (Área do Cliente)', estado,
})
const cob = (vencimento: string, extra: Partial<Cobranca> = {}): Cobranca => ({
  id: `cb-${vencimento}`, competencia: vencimento.slice(0, 7), valor: 2500, vencimento, ...extra,
})
const com = (cobrancas: Cobranca[], status: Locacao['status'] = 'Ativa'): Locacao => ({ ...locacaoBase(), status, cobrancas })

const paga = cob('2026-12-05', {
  pago: { data: '2026-12-04', comprovante: '' },
  pagamentos: [{ id: 'pg-1', valor: 2500, data: '2026-12-04', forma: 'PIX' }],
})

function todos(l: Locacao, esperado: Record<PapelPortal, ReturnType<typeof pendenciaDoContrato>>, vistoria = false) {
  for (const p of PAPEIS) expect(pendenciaDoContrato(l, p, HOJE, vistoria), p).toBe(esperado[p])
}
const igual = (v: ReturnType<typeof pendenciaDoContrato>) => ({ inquilino: v, proprietario: v, fiador: v })

describe('pendenciaDoContrato', () => {
  test('ROTULO_PENDENCIA tem os três rótulos da spec', () => {
    expect(ROTULO_PENDENCIA).toEqual({
      vistoria: 'Vistoria para conferir',
      'comprovante-recusado': 'Comprovante recusado',
      atraso: 'Aluguel em atraso',
    })
  })

  test('sem cobrança e sem vistoria: nada nos três papéis', () => {
    todos(com([]), igual(null))
  })

  test('boleto em aberto e no prazo não conta (anti-objetivo)', () => {
    todos(com([cob('2026-12-20')]), igual(null))
  })

  test('cobrança vencida e não paga é atraso nos três papéis', () => {
    todos(com([cob('2026-12-05')]), igual('atraso'))
  })

  test('parcial vencida é atraso nos três papéis', () => {
    const parcial = cob('2026-12-05', { pagamentos: [{ id: 'pg-p', valor: 500, data: '2026-12-01', forma: 'PIX' }] })
    todos(com([parcial]), igual('atraso'))
  })

  test('cobrança paga não conta', () => {
    todos(com([paga]), igual(null))
  })

  test('vencida com comprovante pendente: sem marca para o inquilino, atraso para quem recebe e quem garante', () => {
    const l = com([cob('2026-12-05', { comprovantesCliente: [comp('c1', 'pendente')] })])
    todos(l, { inquilino: null, proprietario: 'atraso', fiador: 'atraso' })
  })

  test('comprovante mais recente recusado no prazo: só o inquilino é marcado', () => {
    const l = com([cob('2026-12-20', { comprovantesCliente: [comp('c1', 'recusado')] })])
    todos(l, { inquilino: 'comprovante-recusado', proprietario: null, fiador: null })
  })

  test('recusado seguido de pendente mais novo: vale o último, sem marca para o inquilino', () => {
    const l = com([cob('2026-12-20', { comprovantesCliente: [comp('c1', 'recusado'), comp('c2', 'pendente')] })])
    expect(pendenciaDoContrato(l, 'inquilino', HOJE, false)).toBeNull()
  })

  test('recusado e vencida: o recusado vem antes porque diz o que fazer', () => {
    const l = com([cob('2026-12-05', { comprovantesCliente: [comp('c1', 'recusado')] })])
    expect(pendenciaDoContrato(l, 'inquilino', HOJE, false)).toBe('comprovante-recusado')
  })

  test('vistoria vence recusado e atraso para o inquilino; o booleano é ignorado nos outros papéis', () => {
    const l = com([cob('2026-12-05', { comprovantesCliente: [comp('c1', 'recusado')] })])
    todos(l, { inquilino: 'vistoria', proprietario: 'atraso', fiador: 'atraso' }, true)
  })

  test('encerrada com cobrança vencida continua em atraso nos três papéis', () => {
    todos(com([cob('2026-12-05')], 'Encerrada'), igual('atraso'))
  })

  test('encerrada: recusado não conta, cai no atraso para o inquilino', () => {
    const l = com([cob('2026-12-05', { comprovantesCliente: [comp('c1', 'recusado')] })], 'Encerrada')
    expect(pendenciaDoContrato(l, 'inquilino', HOJE, false)).toBe('atraso')
  })

  test('encerrada com vistoria para conferir marca o inquilino', () => {
    expect(pendenciaDoContrato(com([], 'Encerrada'), 'inquilino', HOJE, true)).toBe('vistoria')
  })

  test('repasse não feito numa cobrança paga não marca o proprietário', () => {
    const c = { ...paga, repasse: { valor: 2250, repassado: 0, feito: false } } as Cobranca
    expect(pendenciaDoContrato(com([c]), 'proprietario', HOJE, false)).toBeNull()
  })
})
