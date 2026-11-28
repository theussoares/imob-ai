import { describe, expect, test } from 'vitest'
import type { CobrancaInquilino, DocumentoPortal } from '~~/shared/models/portal-gestao'
import { documentosDoPortal, primeiroNome, proximoAluguel, tamanhoArquivo } from '~~/shared/utils/portal-visao'

/**
 * Visão geral e Documentos da Área do Cliente.
 *
 * O cartão «Próximo aluguel» é o primeiro número que o inquilino lê: se ele mostra o mês pago em vez do
 * atrasado, a pessoa acha que está em dia e leva multa. E a lista de Documentos é a segunda barreira (a
 * primeira é o repositório) contra boleto e comprovante aparecerem fora da cobrança, sem o recorte dela.
 */

const cob = (over: Partial<CobrancaInquilino>): CobrancaInquilino => ({
  id: 'C-1',
  competencia: '2026-11',
  vencimento: '2026-11-10',
  valor: 2000,
  atualizado: 2000,
  saldo: 2000,
  situacao: 'aberta',
  boleto: null,
  segundaViaPedidaEm: null,
  comprovantes: [],
  ...over,
})

describe('proximoAluguel', () => {
  test('o em aberto de vencimento mais antigo, mesmo com um mais novo antes na lista', () => {
    const r = proximoAluguel([
      cob({ id: 'nov', vencimento: '2026-11-10' }),
      cob({ id: 'out', vencimento: '2026-10-10', situacao: 'atrasada' }),
      cob({ id: 'set', vencimento: '2026-09-10', situacao: 'paga' }),
    ])
    expect(r?.id).toBe('out')
  })

  test('tudo pago: nenhum', () => {
    expect(proximoAluguel([cob({ situacao: 'paga' })])).toBeNull()
    expect(proximoAluguel([])).toBeNull()
  })
})

describe('primeiroNome', () => {
  test('só o primeiro nome, sem espaço sobrando', () => {
    expect(primeiroNome('  Maria   da Silva ')).toBe('Maria')
  })
  test('sem nome: vazio, e a tela diz só «Olá»', () => {
    expect(primeiroNome(null)).toBe('')
    expect(primeiroNome('   ')).toBe('')
  })
})

describe('documentosDoPortal', () => {
  const doc = (id: string, categoria: string, nome = id): DocumentoPortal => ({ id, nome, categoria, tamanho: 1 })

  test('financeiro nunca aparece em Documentos, mesmo que chegue', () => {
    const r = documentosDoPortal([doc('a', 'locacao'), doc('b', 'financeiro'), doc('c', 'vistoria')])
    expect(r.flatMap((g) => g.documentos.map((d) => d.id))).toEqual(['a', 'c'])
  })

  test('agrupa por categoria com o rótulo do painel, em ordem alfabética dentro do grupo', () => {
    const r = documentosDoPortal([doc('1', 'vistoria', 'Vistoria de saída'), doc('2', 'locacao', 'Contrato'), doc('3', 'locacao', 'Aditivo')])
    expect(r.map((g) => g.rotulo)).toEqual(['Locação', 'Vistoria'])
    expect(r[0]!.documentos.map((d) => d.nome)).toEqual(['Aditivo', 'Contrato'])
  })

  test('categoria desconhecida não some: cai em «Outros»', () => {
    expect(documentosDoPortal([doc('x', 'nova')])[0]!.rotulo).toBe('Outros')
  })
})

describe('tamanhoArquivo', () => {
  test('KB abaixo de 1 MB, MB com uma casa acima', () => {
    expect(tamanhoArquivo(0)).toBe('')
    expect(tamanhoArquivo(512)).toBe('1 KB')
    expect(tamanhoArquivo(250 * 1024)).toBe('250 KB')
    expect(tamanhoArquivo(1.5 * 1024 * 1024)).toBe('1,5 MB')
  })
})
