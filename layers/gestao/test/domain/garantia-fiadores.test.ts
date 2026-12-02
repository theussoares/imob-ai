import { describe, expect, test } from 'vitest'
import { salvarGarantia } from '../../domain/acoes-locacao'
import { ator, estadoCom, locacaoBase } from './fixtures-locacao'

const fiador = { nome: 'Ana Lima', cpf: '123.456.789-09', email: 'ana@ex.com' }
const salvar = (d: Parameters<typeof salvarGarantia>[2]) => salvarGarantia(estadoCom(locacaoBase()), 'L-2026-0001', d, ator)

describe('garantia com fiador como pessoa', () => {
  test('garantia Fiador guarda as pessoas', () => {
    const r = salvar({ tipo: 'Fiador', detalhe: '', fiadores: [fiador] })
    expect(r.ok && r.estado.locacoes[0]!.garantia).toEqual({ tipo: 'Fiador', detalhe: '', fiadores: [fiador] })
  })
  test('Fiador exige ao menos um fiador com nome', () => {
    expect(salvar({ tipo: 'Fiador', detalhe: '', fiadores: [] })).toEqual({ ok: false, erro: 'Cadastre ao menos um fiador.' })
    expect(salvar({ tipo: 'Fiador', detalhe: '' })).toEqual({ ok: false, erro: 'Cadastre ao menos um fiador.' })
    expect(salvar({ tipo: 'Fiador', detalhe: '', fiadores: [{ ...fiador, nome: '  ' }] })).toEqual({ ok: false, erro: 'Informe o nome do fiador 1.' })
  })
  test('no máximo três fiadores; CPF com 11 ou 14 dígitos', () => {
    const quatro = Array.from({ length: 4 }, () => fiador)
    expect(salvar({ tipo: 'Fiador', detalhe: '', fiadores: quatro })).toEqual({ ok: false, erro: 'No máximo 3 fiadores.' })
    expect(salvar({ tipo: 'Fiador', detalhe: '', fiadores: [{ ...fiador, cpf: '123' }] })).toEqual({
      ok: false,
      erro: 'CPF ou CNPJ do fiador 1 deve ter 11 ou 14 dígitos.',
    })
  })
  test('nome e e-mail do fiador são aparados', () => {
    const r = salvar({ tipo: 'Fiador', detalhe: '', fiadores: [{ ...fiador, nome: '  Ana Lima ', email: ' ana@ex.com ' }] })
    expect(r.ok && r.estado.locacoes[0]!.garantia?.fiadores).toEqual([fiador])
  })
  test('outro tipo de garantia descarta fiadores', () => {
    const r = salvar({ tipo: 'Caução', detalhe: '3 aluguéis', fiadores: [fiador] })
    expect(r.ok && r.estado.locacoes[0]!.garantia).toEqual({ tipo: 'Caução', detalhe: '3 aluguéis' })
  })
})
