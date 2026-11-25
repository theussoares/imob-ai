import { describe, expect, test } from 'vitest'
import { abrirLocacaoVigente, encerrarLocacao } from '../../domain/acoes-locacao'
import { ativaComVistoriaSaida, ator, contrato, estadoCom, vazio, vigente } from './fixtures-locacao'

describe('contrato já vigente', () => {
  test('nasce Ativa, na etapa 8, com 2 a 6 dispensadas', () => {
    const r = abrirLocacaoVigente(vazio(), vigente(), ator, '25/11/2026 10:00')
    if (!r.ok) throw new Error(r.erro)
    const l = r.estado.locacoes[0]!
    expect(l).toMatchObject({ status: 'Ativa', etapa: 8, dispensadas: [2, 3, 4, 5, 6] })
    expect(l.concluidas).toEqual([true, true, true, true, true, true, true, false])
    expect(l.analiseFin).toBeUndefined()
    expect(l.hist[0]!.acao).toBe('Cadastrou contrato já vigente; etapas 2 a 6 dispensadas: contrato anterior ao sistema')
  })
  test('valida contrato e garantia com as mesmas frases das ações', () => {
    expect(abrirLocacaoVigente(vazio(), { ...vigente(), contrato: { ...contrato(), valor: 0 } }, ator))
      .toEqual({ ok: false, erro: 'Informe o valor do aluguel.' })
    expect(abrirLocacaoVigente(vazio(), { ...vigente(), garantia: { tipo: 'Fiador', detalhe: '', fiadores: [] } }, ator))
      .toEqual({ ok: false, erro: 'Cadastre ao menos um fiador.' })
  })
  test('valida o CPF da abertura com a frase de salvarAberturaLocacao', () => {
    const v = { ...vigente(), locador: { nome: 'Ana', cpf: '123' } }
    expect(abrirLocacaoVigente(vazio(), v, ator)).toEqual({ ok: false, erro: 'CPF ou CNPJ do locador deve ter 11 ou 14 dígitos.' })
  })
})

describe('encerramento', () => {
  test('encerrar grava encerradaEm com a data do painel', () => {
    const r = encerrarLocacao(estadoCom(ativaComVistoriaSaida()), 'L-2026-0001', ator, '03/12/2026 09:00')
    expect(r.ok && r.estado.locacoes[0]!.encerradaEm).toBe('2026-12-03')
  })
})
