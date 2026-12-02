import { describe, expect, it, test } from 'vitest'
import { ETAPAS_LOCACAO, locacaoFinal, situacaoEtapaLocacao, statusPorEtapa, TOTAL_ETAPAS_LOCACAO } from '../../domain/locacao-status'

const feitas = (n: number) => Array.from({ length: 8 }, (_, i) => i < n)

describe('status e etapas da locação', () => {
  it('tem 8 etapas e nenhuma abrevia «Documentos»', () => {
    expect(ETAPAS_LOCACAO).toHaveLength(8)
    expect(TOTAL_ETAPAS_LOCACAO).toBe(8)
    expect(ETAPAS_LOCACAO.filter((e) => /\bDocs?\b/.test(e))).toEqual([])
  })

  it('deriva o status da etapa em andamento', () => {
    expect(statusPorEtapa(1, feitas(0))).toBe('Em abertura')
    expect(statusPorEtapa(2, feitas(1))).toBe('Aguardando documentação')
    expect(statusPorEtapa(3, feitas(2))).toBe('Aguardando documentação')
    expect(statusPorEtapa(4, feitas(3))).toBe('Aguardando documentação')
    expect(statusPorEtapa(5, feitas(4))).toBe('Aguardando garantia')
    expect(statusPorEtapa(6, feitas(5))).toBe('Aguardando vistoria de entrada')
    expect(statusPorEtapa(7, feitas(6))).toBe('Contrato e aluguel')
    expect(statusPorEtapa(8, feitas(7))).toBe('Ativa')
  })

  it('só «Encerrada» é final', () => {
    expect(locacaoFinal('Encerrada')).toBe(true)
    expect(locacaoFinal('Ativa')).toBe(false)
  })
})

describe('situacaoEtapaLocacao', () => {
  const concluidas = [true, true, true, true, true, true, true, false]
  const dispensadas = [2, 3, 4, 5, 6]

  test('etapa dispensada diz «Dispensada» e explica, mesmo marcada como concluída', () => {
    expect(situacaoEtapaLocacao(2, { concluidas, dispensadas, atual: 8 })).toEqual({
      texto: 'Dispensada',
      dica: 'Contrato anterior ao sistema',
      feita: true,
    })
  })
  test('etapa cumprida de verdade segue «concluída», sem dica', () => {
    expect(situacaoEtapaLocacao(1, { concluidas, dispensadas, atual: 8 })).toEqual({ texto: 'concluída', feita: true })
    expect(situacaoEtapaLocacao(7, { concluidas, dispensadas, atual: 8 })).toEqual({ texto: 'concluída', feita: true })
  })
  test('em andamento e pendente', () => {
    expect(situacaoEtapaLocacao(8, { concluidas, dispensadas, atual: 8 })).toEqual({ texto: 'em andamento', feita: false })
    expect(situacaoEtapaLocacao(5, { concluidas: [true, false, false, false, false, false, false, false], atual: 2 })).toEqual({ texto: 'pendente', feita: false })
  })
  test('locação sem dispensadas (venda e locação comum) não muda', () => {
    expect(situacaoEtapaLocacao(3, { concluidas: [true, true, true, false], atual: 4 })).toEqual({ texto: 'concluída', feita: true })
  })
  test('o progresso e o status contam a dispensada como concluída', () => {
    expect(concluidas.filter(Boolean).length).toBe(7)
    expect(statusPorEtapa(8, concluidas)).toBe('Ativa')
  })
})
