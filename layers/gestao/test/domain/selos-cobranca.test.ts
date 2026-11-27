import { describe, expect, test } from 'vitest'
import { comprovantesPendentes, selosDaCobranca } from '../../domain/selos-cobranca'
import { aceitarComprovanteCliente, pedirSegundaVia } from '../../domain/acoes-cobranca-cliente'
import { ator, cob, comBoletoNovembro, comBoletoVencido, comCobranca, comComprovantePendente, ID } from './fixtures-locacao'

const chaves = (c: Parameters<typeof selosDaCobranca>[0]) => selosDaCobranca(c).map((s) => s.chave)

describe('selos da cobrança no painel', () => {
  test('sem boleto, sem pedido e sem comprovante: nenhum selo', () => {
    expect(chaves(cob({ ok: true, estado: comCobranca() }))).toEqual([])
  })

  test('boleto anexado mostra o selo', () => {
    expect(chaves(cob({ ok: true, estado: comBoletoNovembro() }))).toEqual(['boleto'])
  })

  test('segunda via pedida traz o dia e o mês do pedido, sem a hora', () => {
    const r = pedirSegundaVia(comBoletoVencido(), ID, 'cb-2026-10', { nome: 'Bia' }, '05/11/2026 08:30')
    const selos = selosDaCobranca(cob(r, 'cb-2026-10'))
    expect(selos.map((s) => s.rotulo)).toEqual(['Boleto anexado', 'Segunda via pedida em 05/11'])
  })

  test('comprovante pendente pede conferência; o selo some depois de decidido', () => {
    const c = cob({ ok: true, estado: comComprovantePendente() })
    expect(chaves(c)).toEqual(['boleto', 'comprovante'])
    expect(comprovantesPendentes(c).map((x) => x.id)).toEqual(['cc-1'])

    const aceito = aceitarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', valor: 1500, data: '2026-11-24', forma: 'PIX' }, ator, '25/11/2026 11:00')
    const depois = cob(aceito)
    expect(comprovantesPendentes(depois)).toEqual([])
    expect(chaves(depois)).toEqual(['boleto'])
  })
})
