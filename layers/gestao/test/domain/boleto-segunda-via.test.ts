import { describe, expect, test } from 'vitest'
import type { Estado } from '../../domain/acoes'
import { registrarPagamento } from '../../domain/acoes-locacao'
import { validarLinhaDigitavel } from '../../domain/cobranca'
import { anexarBoleto, pedirSegundaVia } from '../../domain/acoes-cobranca-cliente'
import {
  ator, cliente, cob, comBoleto, comBoletoAVencer, comBoletoVencido, comCobranca, comCobrancaPaga,
  DOC, DOC2, encerradaComBoletoVencido, ID, Q,
} from './fixtures-locacao'

describe('boleto e segunda via', () => {
  test('anexa boleto com linha digitável só de números', () => {
    const r = anexarBoleto(comCobranca(), ID, 'cb-2026-12', { documentoId: DOC, nome: 'boleto.pdf', linhaDigitavel: '23790.12345 60000.000003 00000.000400 1 99990000150000' }, ator, Q)
    expect(r.ok && cob(r).boleto).toEqual({ documentoId: DOC, nome: 'boleto.pdf', linhaDigitavel: '23790123456000000000300000000400199990000150000', anexadoEm: Q, anexadoPor: 'Paulo' })
    expect(r.ok && r.estado.locacoes[0]!.hist[0]!.acao).toBe('Anexou o boleto de 2026-12')
  })
  test('linha digitável com tamanho errado e cobrança paga são recusadas', () => {
    expect(anexarBoleto(comCobranca(), ID, 'cb-2026-12', { documentoId: DOC, nome: 'b.pdf', linhaDigitavel: '123' }, ator, Q))
      .toEqual({ ok: false, erro: 'A linha digitável deve ter 47 ou 48 números.' })
    expect(anexarBoleto(comCobrancaPaga(), ID, 'cb-2026-12', { documentoId: DOC, nome: 'b.pdf' }, ator, Q))
      .toEqual({ ok: false, erro: 'Esta cobrança já está paga.' })
  })
  test('linha digitável preenchida sem nenhum dígito é recusada, não descartada em silêncio', () => {
    expect(anexarBoleto(comCobranca(), ID, 'cb-2026-12', { documentoId: DOC, nome: 'b.pdf', linhaDigitavel: 'abc' }, ator, Q))
      .toEqual({ ok: false, erro: 'A linha digitável deve ter 47 ou 48 números.' })
  })
  test('substituir registra no histórico e atende a segunda via aberta', () => {
    const comPedido = pedirSegundaVia(comBoletoVencido(), ID, 'cb-2026-10', cliente, '05/11/2026 08:00')
    if (!comPedido.ok) throw new Error(comPedido.erro)
    const r = anexarBoleto(comPedido.estado, ID, 'cb-2026-10', { documentoId: DOC2, nome: 'novo.pdf' }, ator, Q)
    expect(r.ok && cob(r, 'cb-2026-10').segundaVia).toBeUndefined()
    expect(r.ok && r.estado.locacoes[0]!.hist[0]!.acao).toBe('Substituiu o boleto de 2026-10 (atendeu o pedido de segunda via)')
  })
  // O expurgo do prazo de guarda acha o boleto pelas referências da locação: o substituído que não fosse
  // anotado ficaria no bucket para sempre, com nome e CPF do pagador. Toda segunda via atendida é uma troca.
  test('substituir guarda o id do boleto anterior, e trocar de novo acumula', () => {
    const DOC3 = '33333333-3333-4333-8333-333333333333'
    const primeiro = anexarBoleto(comCobranca(), ID, 'cb-2026-12', { documentoId: DOC, nome: 'a.pdf' }, ator, Q)
    if (!primeiro.ok) throw new Error(primeiro.erro)
    expect(cob(primeiro).boleto).not.toHaveProperty('anteriores')
    const segundo = anexarBoleto(primeiro.estado, ID, 'cb-2026-12', { documentoId: DOC2, nome: 'b.pdf' }, ator, Q)
    if (!segundo.ok) throw new Error(segundo.erro)
    expect(cob(segundo).boleto!.anteriores).toEqual([DOC])
    const terceiro = anexarBoleto(segundo.estado, ID, 'cb-2026-12', { documentoId: DOC3, nome: 'c.pdf' }, ator, Q)
    if (!terceiro.ok) throw new Error(terceiro.erro)
    expect(cob(terceiro).boleto).toMatchObject({ documentoId: DOC3, anteriores: [DOC, DOC2] })
  })
  test('anexar de novo o MESMO arquivo não o anota como anterior (ele continua sendo o atual)', () => {
    // `comBoleto` já tem o boleto `DOC`.
    const r = anexarBoleto(comBoleto(), ID, 'cb-2026-12', { documentoId: DOC, nome: 'mesmo.pdf' }, ator, Q)
    expect(r.ok && cob(r).boleto).not.toHaveProperty('anteriores')
  })
  test('substituir sem pedido aberto não cita segunda via', () => {
    const r = anexarBoleto(comBoleto(), ID, 'cb-2026-12', { documentoId: DOC2, nome: 'novo.pdf' }, ator, Q)
    expect(r.ok && r.estado.locacoes[0]!.hist[0]!.acao).toBe('Substituiu o boleto de 2026-12')
  })
  test('segunda via só em cobrança vencida, não paga, com boleto', () => {
    expect(pedirSegundaVia(comCobranca(), ID, 'cb-2026-12', cliente, Q)).toEqual({ ok: false, erro: 'Esta cobrança ainda não tem boleto.' })
    expect(pedirSegundaVia(comBoletoAVencer(), ID, 'cb-2026-12', cliente, Q)).toEqual({ ok: false, erro: 'O boleto ainda não venceu.' })
  })
  test('parcial vencida aceita o pedido; parcial a vencer e cobrança paga não', () => {
    const parcial = (e: Estado, comp: string): Estado => {
      const r = registrarPagamento(e, ID, `cb-${comp}`, { valor: 100, data: '2026-11-19', forma: 'PIX' }, ator, Q)
      if (!r.ok) throw new Error(r.erro)
      return r.estado
    }
    expect(pedirSegundaVia(parcial(comBoletoVencido(), '2026-10'), ID, 'cb-2026-10', cliente, Q).ok).toBe(true)
    expect(pedirSegundaVia(parcial(comBoletoAVencer(), '2026-12'), ID, 'cb-2026-12', cliente, Q))
      .toEqual({ ok: false, erro: 'O boleto ainda não venceu.' })
    expect(pedirSegundaVia(comCobrancaPaga(), ID, 'cb-2026-12', cliente, Q))
      .toEqual({ ok: false, erro: 'Esta cobrança já está paga.' })
  })
  test('pedido registra quem e quando, e entra no histórico', () => {
    const r = pedirSegundaVia(comBoletoVencido(), ID, 'cb-2026-10', cliente, Q)
    expect(r.ok && cob(r).segundaVia).toEqual({ pedidoEm: Q, pedidoPor: 'Bia Souza (Área do Cliente)' })
    expect(r.ok && r.estado.locacoes[0]!.hist[0]!.acao).toBe('Pediu a segunda via do boleto de 2026-10')
  })
  test('segundo pedido não cria outro nem muda a data (Review Focus 2)', () => {
    const r1 = pedirSegundaVia(comBoletoVencido(), ID, 'cb-2026-10', cliente, '05/11/2026 08:00')
    if (!r1.ok) throw new Error(r1.erro)
    const r2 = pedirSegundaVia(r1.estado, ID, 'cb-2026-10', cliente, '06/11/2026 09:00')
    expect(r2.ok && r2.estado).toBe(r1.estado)
  })
  test('locação encerrada recusa pedido (Review Focus 4)', () => {
    expect(pedirSegundaVia(encerradaComBoletoVencido(), ID, 'cb-2026-10', cliente, Q)).toEqual({ ok: false, erro: 'Esta locação está encerrada e só aceita consulta.' })
  })
})

describe('validarLinhaDigitavel (regra única da tela e do domínio)', () => {
  const l47 = '1'.repeat(47)
  test('vazia ou só espaços é válida e não devolve dígitos', () => {
    expect(validarLinhaDigitavel(undefined)).toEqual({ ok: true })
    expect(validarLinhaDigitavel('  ')).toEqual({ ok: true })
  })
  test('47 e 48 números passam, com pontos e espaços removidos', () => {
    expect(validarLinhaDigitavel(l47)).toEqual({ ok: true, digitos: l47 })
    expect(validarLinhaDigitavel(`${'2'.repeat(24)}.${'2'.repeat(24)}`)).toEqual({ ok: true, digitos: '2'.repeat(48) })
  })
  test('tamanho errado e texto sem dígito são recusados com a mesma frase', () => {
    const erro = { ok: false, erro: 'A linha digitável deve ter 47 ou 48 números.' }
    expect(validarLinhaDigitavel('123')).toEqual(erro)
    expect(validarLinhaDigitavel('abc')).toEqual(erro)
    expect(validarLinhaDigitavel('1'.repeat(49))).toEqual(erro)
  })
})
