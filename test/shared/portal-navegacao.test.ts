import { describe, expect, test } from 'vitest'
import type { ResumoLocacaoPortal } from '../../shared/models/portal-gestao'
import { abaAtiva, abasDoPortal, imovelCurto, itensDoMais, opcoesDeContrato, outroTemPendencia } from '../../shared/utils/portal-navegacao'

describe('abasDoPortal', () => {
  test('inquilino e proprietário: Início, Financeiro, Documentos, Mais', () => {
    expect(abasDoPortal('inquilino').map((a) => a.chave)).toEqual(['inicio', 'financeiro', 'documentos', 'mais'])
    expect(abasDoPortal('proprietario').map((a) => a.chave)).toEqual(['inicio', 'financeiro', 'documentos', 'mais'])
    expect(abasDoPortal('inquilino')[1].rotulo.replace(/\u00ad/g, '')).toBe('Financeiro')
  })
  test('Financeiro e Documentos têm hífen suave em toda sílaba (3 linhas a 200% sem ele)', () => {
    const abas = abasDoPortal('inquilino')
    expect(abas[1].rotulo).toContain('\u00ad')
    expect(abas[2].rotulo).toContain('\u00ad')
    expect(abas[1].rotulo.split('\u00ad')).toHaveLength(4)
    expect(abas[2].rotulo.split('\u00ad')).toHaveLength(4)
    expect(abas[2].rotulo.replace(/\u00ad/g, '')).toBe('Documentos')
  })
  test('fiador: a segunda aba é Situação, na mesma rota', () => {
    const fin = abasDoPortal('fiador')[1]
    expect(fin.rotulo).toContain('\u00ad')
    expect(fin.rotulo.replace(/\u00ad/g, '')).toBe('Situação')
    expect(fin.rota).toBe('/area-cliente/financeiro')
  })
  test('«Mais» não tem rota', () => expect(abasDoPortal(null)[3].rota).toBeNull())
})

describe('itensDoMais', () => {
  test('ordem com vistorias: Imóvel, Vistorias, Solicitações, Ajuda, Atividades', () => {
    expect(itensDoMais('inquilino', true).map((i) => i.rotulo)).toEqual(['Meu imóvel', 'Vistorias', 'Solicitações', 'Ajuda', 'Atividades'])
  })
  test('sem vistorias o item some', () => {
    expect(itensDoMais('inquilino', false).some((i) => i.rotulo === 'Vistorias')).toBe(false)
  })
  test('fiador nunca recebe Vistorias, mesmo com itens', () => {
    expect(itensDoMais('fiador', true).some((i) => i.rotulo === 'Vistorias')).toBe(false)
  })
  test('Atividades leva à âncora da Visão geral', () => {
    expect(itensDoMais('inquilino', false).at(-1)).toMatchObject({ rota: '/area-cliente', hash: '#vg-ativ' })
  })
})

describe('abaAtiva', () => {
  test.each([
    ['/area-cliente', 'inicio'],
    ['/area-cliente/financeiro', 'financeiro'],
    ['/area-cliente/documentos', 'documentos'],
    ['/area-cliente/imovel', 'mais'],
    ['/area-cliente/vistorias/abc', 'mais'],
    ['/area-cliente/solicitacoes', 'mais'],
    ['/area-cliente/ajuda', 'mais'],
    ['/area-cliente/login', null],
  ])('%s → %s', (path, chave) => expect(abaAtiva(path)).toBe(chave))
})

const resumo = (over: Partial<ResumoLocacaoPortal> = {}): ResumoLocacaoPortal => ({
  id: 'L1', papel: 'inquilino', imovel: 'Apto 12', encerrada: false, disponivelAte: null, pendencia: null, ...over,
})

describe('opcoesDeContrato', () => {
  test('uma opção por vínculo, chave id:papel, papel em rótulo', () => {
    const lista = [
      { id: 'L1', papel: 'inquilino', imovel: 'Apto 12', encerrada: false, disponivelAte: null, pendencia: null },
      { id: 'L2', papel: 'proprietario', imovel: 'Casa · Rua dos Ipês, 45', encerrada: false, disponivelAte: null, pendencia: null },
      { id: 'L3', papel: 'inquilino', imovel: 'Casa antiga', encerrada: true, disponivelAte: null, pendencia: null },
    ] as const
    expect(opcoesDeContrato(lista)).toEqual([
      expect.objectContaining({ chave: 'L1:inquilino', papelRotulo: 'Inquilino', encerrada: false }),
      expect.objectContaining({ chave: 'L2:proprietario', papelRotulo: 'Proprietário' }),
      expect.objectContaining({ chave: 'L3:inquilino', encerrada: true }),
    ])
  })
  test('encerradas vão para o fim, mantendo a ordem do servidor entre as ativas', () => {
    const lista = [
      { id: 'A', papel: 'inquilino', imovel: 'a', encerrada: true, disponivelAte: null, pendencia: null },
      { id: 'B', papel: 'inquilino', imovel: 'b', encerrada: false, disponivelAte: null, pendencia: null },
    ] as const
    expect(opcoesDeContrato(lista).map((o) => o.id)).toEqual(['B', 'A'])
  })
  test('encerrada com data leva o dia e o mês', () =>
    expect(opcoesDeContrato([resumo({ encerrada: true, disponivelAte: '2027-03-08' })])[0]!.ateCurto).toBe('08/03'))
  test('encerrada sem data e locação em curso: sem «até»', () => {
    expect(opcoesDeContrato([resumo({ encerrada: true, disponivelAte: null })])[0]!.ateCurto).toBeNull()
    expect(opcoesDeContrato([resumo({ encerrada: false, disponivelAte: null })])[0]!.ateCurto).toBeNull()
  })
})

describe('opcoesDeContrato: pendência', () => {
  test('três grupos: pendentes, em curso, encerradas, cada um na ordem de entrada', () => {
    const lista = [
      resumo({ id: 'A' }),
      resumo({ id: 'B', encerrada: true, pendencia: 'atraso' }),
      resumo({ id: 'C', pendencia: 'vistoria' }),
      resumo({ id: 'D', encerrada: true }),
    ]
    expect(opcoesDeContrato(lista).map((o) => o.id)).toEqual(['B', 'C', 'A', 'D'])
  })
  test('a opção traz o rótulo pronto, ou nulo sem pendência', () => {
    expect(opcoesDeContrato([resumo({ pendencia: 'atraso' })])[0]!.pendencia).toBe('Aluguel em atraso')
    expect(opcoesDeContrato([resumo()])[0]!.pendencia).toBeNull()
  })
})

describe('outroTemPendencia', () => {
  test('só a atual pendente: falso', () =>
    expect(outroTemPendencia([resumo({ pendencia: 'atraso' }), resumo({ id: 'L2' })], 'L1:inquilino')).toBe(false))
  test('outra pendente: verdadeiro', () =>
    expect(outroTemPendencia([resumo(), resumo({ id: 'L2', pendencia: 'vistoria' })], 'L1:inquilino')).toBe(true))
  test('nenhuma pendente: falso', () =>
    expect(outroTemPendencia([resumo(), resumo({ id: 'L2' })], 'L1:inquilino')).toBe(false))
  test('chave atual vazia com uma pendente: verdadeiro', () =>
    expect(outroTemPendencia([resumo({ pendencia: 'atraso' })], '')).toBe(true))
})

describe('imovelCurto', () => {
  test('corta no primeiro « · »', () => {
    expect(imovelCurto('Apartamento 12 · Edifício Aurora · Rua das Flores, 200')).toBe('Apartamento 12')
  })
  test('sem separador fica igual, e aparando espaços', () => {
    expect(imovelCurto('Casa 3')).toBe('Casa 3')
    expect(imovelCurto('  Casa 3  ')).toBe('Casa 3')
  })
})
