import { describe, expect, test } from 'vitest'
import type { ResumoVistoriaPortal } from '../../shared/models/portal-vistoria'
import { TEXTO_VISTORIA } from '../../shared/utils/portal-vistoria'
import { MENSAGEM_DE_FALHA } from '../../shared/utils/session-error'
import {
  faixaDoPortal, linhasDaEncerrada, MOTIVO_SEM_CONEXAO, motivoDoBloqueio, TEXTO_SEM_CONEXAO,
  type AcaoComRede,
} from '../../shared/utils/portal-estados'

const ACOES = ['cobranca', 'documento', 'vistoria', 'problema', 'atualizar'] as const satisfies readonly AcaoComRede[]

const vistoria = (estado: string, tipo = 'saida') => ({ estado, tipo }) as unknown as ResumoVistoriaPortal

describe('motivoDoBloqueio', () => {
  test('com rede e sessão em dia, nada bloqueia', () => {
    expect(motivoDoBloqueio({ online: true, expirada: false }, 'cobranca')).toBeNull()
  })

  test.each(ACOES)('sem rede, %s devolve o texto da tabela', (acao) => {
    expect(motivoDoBloqueio({ online: false, expirada: false }, acao)).toBe(MOTIVO_SEM_CONEXAO[acao])
  })

  test('os textos são os do canvas, palavra por palavra', () => {
    expect(TEXTO_SEM_CONEXAO).toBe('Sem conexão. Os dados podem estar desatualizados.')
    expect(MOTIVO_SEM_CONEXAO).toEqual({
      cobranca: 'Sem conexão: baixar o boleto e enviar o comprovante precisam de internet.',
      documento: 'Sem conexão: baixar o arquivo precisa de internet.',
      vistoria: 'Sem conexão: responder à vistoria precisa de internet.',
      problema: 'Sem conexão: registrar um problema precisa de internet.',
      atualizar: 'Sem conexão: tente de novo quando a internet voltar.',
    })
  })

  // Entrar de novo também precisa de rede: dizer «entre novamente» a quem está offline seria um beco.
  test.each(ACOES)('sem rede e expirada juntas, %s devolve o de sem rede', (acao) => {
    expect(motivoDoBloqueio({ online: false, expirada: true }, acao)).toBe(MOTIVO_SEM_CONEXAO[acao])
  })

  test.each(ACOES)('só expirada, %s devolve a frase da sessão', (acao) => {
    expect(motivoDoBloqueio({ online: true, expirada: true }, acao)).toBe(MENSAGEM_DE_FALHA.sessao)
  })
})

describe('faixaDoPortal', () => {
  test('sem rede vence sessão e recarga', () => {
    expect(faixaDoPortal({ online: false, expirada: true, erroComDetalhe: true })).toBe('sem-conexao')
  })
  test('sessão vence recarga', () => {
    expect(faixaDoPortal({ online: true, expirada: true, erroComDetalhe: true })).toBe('sessao')
  })
  test('recarga só com erro e detalhe', () => {
    expect(faixaDoPortal({ online: true, expirada: false, erroComDetalhe: true })).toBe('recarga')
    expect(faixaDoPortal({ online: true, expirada: false, erroComDetalhe: false })).toBeNull()
  })
})

describe('linhasDaEncerrada', () => {
  test('inquilino com data', () =>
    expect(linhasDaEncerrada('inquilino', [], '2027-03-08')).toEqual([
      'Locação encerrada: boleto e comprovante ficam só para consulta. Disponível até 08/03/2027.',
    ]))
  test.each(['proprietario', 'fiador'] as const)('%s com data', (papel) =>
    expect(linhasDaEncerrada(papel, [], '2027-03-08')).toEqual([
      'Locação encerrada: os dados ficam só para consulta. Disponível até 08/03/2027.',
    ]))
  test('sem data, o texto de hoje', () => {
    expect(linhasDaEncerrada('inquilino', [], null)).toEqual(['Locação encerrada: boleto e comprovante ficam só para consulta.'])
    expect(linhasDaEncerrada('fiador', [], null)).toEqual(['Locação encerrada: os dados ficam só para consulta.'])
  })
  test('a linha da vistoria de saída não muda', () =>
    expect(linhasDaEncerrada('inquilino', [vistoria('publicada')], '2027-03-08')[1]).toBe(TEXTO_VISTORIA.encerradaPodeResponder))
  test('proprietário com vistoria de saída publicada: uma linha só, quem responde é o inquilino', () => {
    expect(linhasDaEncerrada('proprietario', [vistoria('publicada')], null)).toHaveLength(1)
  })
  test('inquilino com vistoria de entrada publicada: uma linha', () => {
    expect(linhasDaEncerrada('inquilino', [vistoria('publicada', 'entrada')], null)).toHaveLength(1)
  })
  test('vistoria publicada ainda pode ser respondida', () => {
    expect(linhasDaEncerrada('inquilino', [vistoria('publicada')], null)).toEqual([
      'Locação encerrada: boleto e comprovante ficam só para consulta.',
      'A vistoria de saída ainda pode ser aceita ou contestada até o fim do prazo.',
    ])
  })
  test('vistorias em outros estados não acrescentam linha', () => {
    expect(linhasDaEncerrada('inquilino', [vistoria('aceita'), vistoria('contestada')], null)).toHaveLength(1)
  })
})
