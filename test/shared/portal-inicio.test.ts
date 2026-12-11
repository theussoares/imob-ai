import { describe, expect, test } from 'vitest'
import type { CobrancaInquilino, LocacaoFiador, LocacaoInquilino, LocacaoProprietario } from '~~/shared/models/portal-gestao'
import type { ResumoVistoriaPortal } from '~~/shared/models/portal-vistoria'
import { acaoLegivel, linhasBoasVindas, resumoDoInicio, tituloDaPendencia } from '~~/shared/utils/portal-inicio'

/**
 * O «O que fazer agora» do Início. O risco é a ordem errada: o prazo da vistoria é o que corre sozinho (passou,
 * o laudo vale como aceito), então vem antes do boleto; e «Ver boleto» não pode aparecer onde a Área do
 * Cliente não deixa pagar (locação encerrada, sem boleto, comprovante já em conferência).
 */

const cob = (over: Partial<CobrancaInquilino> = {}): CobrancaInquilino => ({
  id: 'C-1',
  competencia: '2026-12',
  vencimento: '2026-12-10',
  valor: 1800,
  atualizado: 1800,
  saldo: 1800,
  situacao: 'atrasada',
  boleto: { nome: 'boleto.pdf', linhaDigitavel: null },
  segundaViaPedidaEm: null,
  comprovantes: [],
  ...over,
})
const vist = (over: Partial<ResumoVistoriaPortal> = {}): ResumoVistoriaPortal => ({
  id: 'v1',
  tipo: 'saida',
  estado: 'publicada',
  publicadaEm: '2026-12-08T10:00:00Z',
  prazoAte: '2026-12-15T21:00:00Z',
  ...over,
})
const base = {
  id: 'L-2026-0001',
  imovel: { titulo: 'Apartamento 12 · Edifício Aurora', endereco: 'Rua das Flores, 200', tipo: null, bairro: null, cidade: null, foto: null },
  encerrada: false,
  disponivelAte: null,
  contrato: { inicio: '2026-01-10', fim: '2028-01-09', diaVencimento: 10, valor: 1800 },
  documentos: [],
  atividades: [],
}
const inquilino = (over: Partial<LocacaoInquilino> = {}): LocacaoInquilino => ({ ...base, papel: 'inquilino', cobrancas: [], ...over })

describe('resumoDoInicio', () => {
  test('vistoria publicada vem antes do aluguel em atraso', () => {
    const r = resumoDoInicio(inquilino({ cobrancas: [cob()] }), [vist()])
    expect(r.pendencias.map((p) => p.tipo)).toEqual(['vistoria', 'cobranca'])
    expect(r.acao).toEqual({ rotulo: 'Conferir a vistoria', rota: '/area-cliente/vistorias/v1', regiao: 'Vistoria de saída' })
    expect(r.titulo).toBe('O que fazer agora')
  })

  test('com mais de uma vistoria publicada, só a primeira entra', () => {
    const r = resumoDoInicio(inquilino(), [vist({ id: 'a' }), vist({ id: 'b' })])
    expect(r.pendencias).toHaveLength(1)
    expect(r.acao?.rota).toBe('/area-cliente/vistorias/a')
  })

  test('atraso com boleto: Ver boleto no pé', () => {
    const r = resumoDoInicio(inquilino({ cobrancas: [cob()] }), [])
    expect(r.acao).toEqual({ rotulo: 'Ver boleto', rota: '/area-cliente/financeiro', regiao: 'Aluguel de dezembro de 2026' })
    expect(r.titulo).toBe('O que fazer agora')
  })

  test('em aberto sem boleto vira Resumo', () => {
    const r = resumoDoInicio(inquilino({ cobrancas: [cob({ situacao: 'aberta', boleto: null })] }), [])
    expect(r.titulo).toBe('Resumo')
    expect(r.acao).toBeNull()
    expect(r.pendencias).toHaveLength(1)
  })

  test('em conferência não tem ação: o comprovante já foi enviado', () => {
    const r = resumoDoInicio(inquilino({ cobrancas: [cob({ situacao: 'em-conferencia' })] }), [])
    expect(r.acao).toBeNull()
    expect(r.pendencias).toHaveLength(1)
  })

  test('conferência mais antiga e atrasada mais nova: a pendência é a atrasada, com Ver boleto', () => {
    const r = resumoDoInicio(
      inquilino({
        cobrancas: [
          cob({ id: 'nov', competencia: '2026-11', vencimento: '2026-11-10', situacao: 'em-conferencia' }),
          cob({ id: 'dez', competencia: '2026-12', vencimento: '2026-12-10', situacao: 'atrasada' }),
        ],
      }),
      [],
    )
    expect(r.titulo).toBe('O que fazer agora')
    expect(r.pendencias).toEqual([{ tipo: 'cobranca', cobranca: expect.objectContaining({ id: 'dez' }) }])
    expect(r.acao).toEqual({ rotulo: 'Ver boleto', rota: '/area-cliente/financeiro', regiao: 'Aluguel de dezembro de 2026' })
  })

  test('parcial vencida com boleto: Ver boleto, porque o Financeiro ainda deixa pagar o saldo', () => {
    const r = resumoDoInicio(inquilino({ cobrancas: [cob({ situacao: 'parcial', vencimento: '2026-11-10', competencia: '2026-11' })] }), [])
    expect(r.acao?.rotulo).toBe('Ver boleto')
    expect(r.titulo).toBe('O que fazer agora')
  })

  test('encerrada: sem Ver boleto, mas a vistoria no prazo segue', () => {
    const d = inquilino({ encerrada: true, cobrancas: [cob()] })
    expect(resumoDoInicio(d, []).acao).toBeNull()
    expect(resumoDoInicio(d, [vist()]).acao?.rotulo).toBe('Conferir a vistoria')
  })

  test('vistoria aceita ou por decurso não é pendência', () => {
    const r = resumoDoInicio(inquilino(), [vist({ estado: 'aceita' }), vist({ id: 'v2', estado: 'aprovada_por_decurso' })])
    expect(r.pendencias).toEqual([])
    expect(r.acao).toBeNull()
  })

  test('proprietário e fiador: Resumo sem pendências, mesmo com vistoria publicada', () => {
    const prop: LocacaoProprietario = { ...base, papel: 'proprietario', taxaPct: 10, cobrancas: [], repasses: [] }
    const fiador: LocacaoFiador = { ...base, papel: 'fiador', situacao: { emDia: true, mesesEmAtraso: 0, valorEmAtraso: 0 } }
    for (const d of [prop, fiador]) expect(resumoDoInicio(d, [vist()])).toEqual({ titulo: 'Resumo', pendencias: [], acao: null })
  })
})

describe('tituloDaPendencia', () => {
  test('vistoria pelo tipo, cobrança pelo mês da competência', () => {
    expect(tituloDaPendencia({ tipo: 'vistoria', vistoria: vist({ tipo: 'entrada' }) })).toBe('Vistoria de entrada')
    expect(tituloDaPendencia({ tipo: 'cobranca', cobranca: cob({ competencia: '2026-11-01' }) })).toBe('Aluguel de novembro de 2026')
  })
})

describe('linhasBoasVindas', () => {
  test('boas-vindas do fiador nunca tem Vistorias', () => {
    expect(linhasBoasVindas('fiador', true).map((l) => l.titulo)).toEqual(['Situação da locação', 'Documentos'])
  })
  test('inquilino sem vistorias tem 2 linhas, com vistorias 3', () => {
    expect(linhasBoasVindas('inquilino', false)).toHaveLength(2)
    const com = linhasBoasVindas('inquilino', true)
    expect(com).toHaveLength(3)
    expect(com[2]).toEqual({ titulo: 'Vistorias', texto: 'Leia o laudo e responda dentro do prazo.' })
  })
  test('proprietário: Repasses primeiro, Vistorias só com laudo', () => {
    expect(linhasBoasVindas('proprietario', false).map((l) => l.titulo)).toEqual(['Repasses', 'Documentos'])
    expect(linhasBoasVindas('proprietario', true)[2]?.texto).toBe('Os laudos do imóvel e a resposta do inquilino.')
  })
})

describe('acaoLegivel', () => {
  test('troca a competência pelo mês por extenso', () => {
    expect(acaoLegivel('Anexou o boleto de 2026-12')).toBe('Anexou o boleto de dezembro de 2026')
  })
  test('sem competência devolve igual', () => {
    expect(acaoLegivel('Enviou um comprovante')).toBe('Enviou um comprovante')
  })
})
