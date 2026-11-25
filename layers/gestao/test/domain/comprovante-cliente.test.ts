import { describe, expect, test } from 'vitest'
import { aceitarComprovanteCliente, enviarComprovanteCliente, MAX_COMPROVANTES_CLIENTE, recusarComprovanteCliente } from '../../domain/acoes-cobranca-cliente'
import { situacaoCobranca, situacaoParaCliente } from '../../domain/cobranca'
import type { ComprovanteCliente } from '../../domain/types'
import { ator, cliente, cob, comBoletoNovembro, comComprovantePendente, DOC, DOC2, ID } from './fixtures-locacao'

/** Os pagamentos dos testes são de 2026-11-24 e «hoje» é 2026-11-25: o `Q` das fixtures (20/11) os tornaria futuros. */
const QC = '25/11/2026 10:00'
const enviar = (e = comBoletoNovembro(), d: Partial<Parameters<typeof enviarComprovanteCliente>[3]> = {}) =>
  enviarComprovanteCliente(e, ID, 'cb-2026-11', { documentoId: DOC, nome: 'pix.png', valor: 1500, data: '2026-11-24', ...d }, cliente, QC)

describe('comprovante enviado pelo cliente', () => {
  test('envio cria comprovante pendente e a cobrança fica Em conferência para o cliente', () => {
    const r = enviarComprovanteCliente(comBoletoNovembro(), ID, 'cb-2026-11', { documentoId: DOC, nome: 'pix.png', valor: 1500, data: '2026-11-24' }, cliente, QC)
    if (!r.ok) throw new Error(r.erro)
    expect(cob(r, 'cb-2026-11').comprovantesCliente).toEqual([{ id: 'cc-1', documentoId: DOC, nome: 'pix.png', valor: 1500, data: '2026-11-24', enviadoEm: QC, enviadoPor: 'Bia Souza (Área do Cliente)', estado: 'pendente' }])
    expect(situacaoParaCliente(cob(r, 'cb-2026-11'), '2026-11-25')).toBe('em-conferencia')
    expect(situacaoCobranca(cob(r, 'cb-2026-11'), '2026-11-25')).not.toBe('paga')
  })
  test('um pendente por vez; data futura e valor zero recusados', () => {
    const r = enviarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { documentoId: DOC2, nome: 'b.pdf', valor: 10, data: '2026-11-24' }, cliente, QC)
    expect(r).toEqual({ ok: false, erro: 'Já há um comprovante em conferência para este mês.' })
    expect(enviarComprovanteCliente(comBoletoNovembro(), ID, 'cb-2026-11', { documentoId: DOC, nome: 'a.pdf', valor: 0, data: '2026-11-24' }, cliente, QC))
      .toEqual({ ok: false, erro: 'Informe um valor maior que zero.' })
    expect(enviar(comBoletoNovembro(), { data: '2026-11-26' })).toEqual({ ok: false, erro: 'A data não pode ser futura.' })
  })
  test('envio recusa arquivo ausente e cobrança já paga', () => {
    expect(enviar(comBoletoNovembro(), { documentoId: '' })).toEqual({ ok: false, erro: 'Escolha o arquivo do comprovante.' })
    const paga = aceitarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', valor: 2561.67, data: '2026-11-24', forma: 'PIX' }, ator, QC)
    if (!paga.ok) throw new Error(paga.erro)
    expect(situacaoCobranca(cob(paga, 'cb-2026-11'), '2026-11-25')).toBe('paga')
    expect(enviar(paga.estado)).toEqual({ ok: false, erro: 'Esta cobrança já está paga.' })
  })
  test('aceitar registra o pagamento com o comprovante e marca aceito', () => {
    const r = aceitarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', valor: 1500, data: '2026-11-24', forma: 'PIX' }, ator, QC)
    if (!r.ok) throw new Error(r.erro)
    const c = cob(r, 'cb-2026-11')
    expect(c.pagamentos?.[0]).toMatchObject({ valor: 1500, forma: 'PIX', comprovante: 'pix.png' })
    expect(c.comprovantesCliente?.[0]).toMatchObject({ estado: 'aceito', decididoPor: 'Paulo', decididoEm: QC })
    // Duas linhas de propósito: a baixa continua num só caminho (`registrarPagamento`).
    expect(r.estado.locacoes[0]!.hist.slice(0, 2).map((h) => h.acao)).toEqual([
      'Aceitou o comprovante do cliente de 2026-11',
      'Registrou pagamento parcial de 2026-11 (PIX)',
    ])
  })
  test('aceitar parcial deixa a cobrança parcial; recusar exige motivo', () => {
    const r = aceitarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', valor: 500, data: '2026-11-24', forma: 'PIX' }, ator, QC)
    expect(r.ok && situacaoCobranca(cob(r, 'cb-2026-11'), '2026-11-25')).toBe('parcial')
    expect(recusarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', motivo: ' ' }, ator, QC))
      .toEqual({ ok: false, erro: 'Informe o motivo da recusa.' })
  })
  test('recusado libera novo envio e guarda o motivo', () => {
    const r = recusarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', motivo: 'Valor não confere' }, ator, QC)
    if (!r.ok) throw new Error(r.erro)
    expect(cob(r, 'cb-2026-11').comprovantesCliente?.[0]).toMatchObject({ estado: 'recusado', motivo: 'Valor não confere' })
    expect(situacaoParaCliente(cob(r, 'cb-2026-11'), '2026-11-25')).not.toBe('em-conferencia')
    expect(enviarComprovanteCliente(r.estado, ID, 'cb-2026-11', { documentoId: DOC2, nome: 'b.pdf', valor: 1500, data: '2026-11-24' }, cliente, QC).ok).toBe(true)
  })
  test('motivo curto demais ou longo demais é recusado', () => {
    const rec = (motivo: string) => recusarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', motivo }, ator, QC)
    expect(rec('ab')).toEqual({ ok: false, erro: 'O motivo deve ter ao menos 3 caracteres.' })
    expect(rec('x'.repeat(501))).toEqual({ ok: false, erro: 'O motivo passa de 500 caracteres.' })
    expect(rec('x'.repeat(500)).ok).toBe(true)
  })
  test('decidir comprovante que não está pendente é recusado', () => {
    const aceito = aceitarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', valor: 1500, data: '2026-11-24', forma: 'PIX' }, ator, QC)
    if (!aceito.ok) throw new Error(aceito.erro)
    expect(recusarComprovanteCliente(aceito.estado, ID, 'cb-2026-11', { comprovanteId: 'cc-1', motivo: 'x' }, ator, QC))
      .toEqual({ ok: false, erro: 'Este comprovante já foi conferido.' })
    expect(aceitarComprovanteCliente(aceito.estado, ID, 'cb-2026-11', { comprovanteId: 'cc-1', valor: 10, data: '2026-11-24', forma: 'PIX' }, ator, QC))
      .toEqual({ ok: false, erro: 'Este comprovante já foi conferido.' })
    expect(recusarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-9', motivo: 'Valor não confere' }, ator, QC))
      .toEqual({ ok: false, erro: 'Comprovante não encontrado.' })
  })
  test('aceite inválido não grava nada (o pagamento falha, o comprovante segue pendente)', () => {
    const e = comComprovantePendente()
    expect(aceitarComprovanteCliente(e, ID, 'cb-2026-11', { comprovanteId: 'cc-1', valor: 0, data: '2026-11-24', forma: 'PIX' }, ator, QC))
      .toEqual({ ok: false, erro: 'Informe um valor maior que zero.' })
  })
  test(`limite de ${MAX_COMPROVANTES_CLIENTE} comprovantes por cobrança, contando os já decididos`, () => {
    let e = comBoletoNovembro()
    for (let i = 0; i < MAX_COMPROVANTES_CLIENTE; i++) {
      const r = enviar(e)
      if (!r.ok) throw new Error(`${i}: ${r.erro}`)
      const rec = recusarComprovanteCliente(r.estado, ID, 'cb-2026-11', { comprovanteId: `cc-${i + 1}`, motivo: 'Ilegível' }, ator, QC)
      if (!rec.ok) throw new Error(rec.erro)
      e = rec.estado
    }
    expect(enviar(e)).toEqual({ ok: false, erro: 'Limite de comprovantes deste mês atingido. Fale com a imobiliária.' })
  })
  test('situacaoParaCliente: paga vence a conferência; sem pendente devolve a situação normal', () => {
    const base = cob({ ok: true, estado: comBoletoNovembro() }, 'cb-2026-11')
    expect(situacaoParaCliente(base, '2026-11-25')).toBe('atrasada')
    const pendente: ComprovanteCliente = { id: 'cc-1', documentoId: DOC, nome: 'p.png', valor: 1, data: '2026-11-24', enviadoEm: QC, enviadoPor: 'x', estado: 'pendente' }
    expect(situacaoParaCliente({ ...base, comprovantesCliente: [pendente] }, '2026-11-25')).toBe('em-conferencia')
    expect(situacaoParaCliente({ ...base, pago: { data: '2026-11-24', comprovante: '' }, comprovantesCliente: [pendente] }, '2026-11-25')).toBe('paga')
  })
})
