import { describe, expect, test } from 'vitest'
import { contagemDoPrazo, destinoDepoisDoLogin, frasePrazo, itensParaEnviar, rotuloSituacao } from '~~/shared/utils/portal-vistoria'

/**
 * A frase da situação é o que o inquilino lê para saber se ainda pode responder e até quando. O prazo é um
 * instante (UTC no banco) e a frase mostra o relógio da imobiliária (`FUSO_GESTAO`), não o do navegador: o
 * inquilino que viaja veria «até 13:00» num aparelho e «até 12:00» noutro, e a contestação das 12:30 seria
 * recusada a quem leu 13:00.
 *
 * O estado chega EFETIVO do servidor (publicada vencida já é decurso), então a frase não recalcula prazo.
 */
const PRAZO = '2026-12-07T16:00:00.000Z' // 12:00 em Campo Grande (UTC-4)

describe('rotuloSituacao', () => {
  test('publicada com prazo: o inquilino lê até quando responde; o proprietário, que o inquilino é quem responde', () => {
    expect(rotuloSituacao({ estado: 'publicada', prazoAte: PRAZO, desfecho: null }, 'inquilino')).toBe('Aguardando sua resposta até 07/12 às 12:00')
    expect(rotuloSituacao({ estado: 'publicada', prazoAte: PRAZO, desfecho: null }, 'proprietario')).toBe('Aguardando a resposta do inquilino até 07/12 às 12:00')
  })

  test('publicada sem prazo (o aviso ainda não saiu): sem data inventada', () => {
    expect(rotuloSituacao({ estado: 'publicada', prazoAte: null, desfecho: null }, 'inquilino')).toBe('Publicada')
  })

  test('aceite e decurso com a data do desfecho, no fuso da imobiliária', () => {
    expect(rotuloSituacao({ estado: 'aceita', prazoAte: PRAZO, desfecho: { tipo: 'aceite', em: '2026-12-04T15:00:00.000Z' } }, 'inquilino')).toBe('Aceita em 04/12')
    // 02:00 UTC do dia 8 ainda é dia 7 em Campo Grande.
    expect(rotuloSituacao({ estado: 'aprovada_por_decurso', prazoAte: PRAZO, desfecho: { tipo: 'decurso', em: '2026-12-08T02:00:00.000Z' } }, 'inquilino')).toBe(
      'Aprovada por decurso de prazo em 07/12',
    )
  })

  test('sem data do desfecho: a frase sem data, nunca «em undefined»', () => {
    expect(rotuloSituacao({ estado: 'aceita', prazoAte: PRAZO, desfecho: null }, 'inquilino')).toBe('Aceita')
    expect(rotuloSituacao({ estado: 'aprovada_por_decurso', prazoAte: null, desfecho: null }, 'proprietario')).toBe('Aprovada por decurso de prazo')
  })

  test('contestada e substituída', () => {
    expect(rotuloSituacao({ estado: 'contestada', prazoAte: PRAZO, desfecho: null }, 'inquilino')).toBe('Contestada: a imobiliária está analisando')
    expect(rotuloSituacao({ estado: 'substituida', prazoAte: PRAZO, desfecho: null }, 'proprietario')).toBe('Substituída por uma nova vistoria')
  })
})

describe('destinoDepoisDoLogin', () => {
  // O e-mail de publicação leva a /area-cliente/vistorias/<id>, e quem clica no celular quase nunca está logado.
  // Sem voltar ao link, o inquilino cai na Visão geral e tem de achar a vistoria sozinho, com o prazo correndo.
  // A ameaça do outro lado é o redirecionamento aberto: `?volta=` vem da URL, e um link de phishing mandaria a
  // pessoa, logo depois de digitar a senha, para um site que imita a imobiliária.
  test('caminho da Área do Cliente volta, com a query', () => {
    expect(destinoDepoisDoLogin('/area-cliente/vistorias/abc?l=L-2026-0001&p=inquilino')).toBe('/area-cliente/vistorias/abc?l=L-2026-0001&p=inquilino')
  })

  test.each([
    ['site externo', 'https://exemplo.test/area-cliente/'],
    ['protocolo relativo', '//exemplo.test/area-cliente/x'],
    ['barra invertida', '/\\exemplo.test'],
    ['fora da Área do Cliente', '/admin'],
    ['prefixo parecido', '/area-clientex/vistorias'],
    ['o próprio login', '/area-cliente/login'],
    ['subindo de pasta', '/area-cliente/../admin'],
    ['não texto', ['/area-cliente/vistorias']],
    ['vazio', ''],
  ])('%s: Visão geral', (_n, volta) => {
    expect(destinoDepoisDoLogin(volta)).toBe('/area-cliente')
  })
})

describe('itensParaEnviar', () => {
  // A tela acumula «Contestar este item» em vários itens antes de enviar. Item aberto e deixado em branco não
  // pode virar 422 para a contestação inteira, e item com foto ainda subindo não pode ir sem ela.
  test('só itens com texto, aparado, na ordem do laudo, com as fotos confirmadas', () => {
    const r = itensParaEnviar(['a', 'b', 'c'], {
      c: { texto: '  Riscado  ', midias: [{ id: 'm1', estado: 'confirmada' }] },
      a: { texto: 'Mancha', midias: [] },
      b: { texto: '   ', midias: [] },
    })
    expect(r).toEqual({ ok: true, itens: [{ itemId: 'a', texto: 'Mancha', midiaIds: [] }, { itemId: 'c', texto: 'Riscado', midiaIds: ['m1'] }] })
  })

  test('foto ainda subindo ou que falhou: não envia, e diz o porquê', () => {
    expect(itensParaEnviar(['a'], { a: { texto: 'x', midias: [{ id: 'm1', estado: 'enviando' }] } })).toEqual({ ok: false, erro: 'Aguarde as fotos terminarem de enviar.' })
    expect(itensParaEnviar(['a'], { a: { texto: 'x', midias: [{ id: 'm1', estado: 'falhou' }] } })).toEqual({ ok: false, erro: 'Remova ou reenvie as fotos que falharam.' })
  })

  test('nenhum item com texto: não envia', () => {
    expect(itensParaEnviar(['a'], { a: { texto: '', midias: [] } })).toEqual({ ok: false, erro: 'Escreva o que você contesta em ao menos um item.' })
  })
})

describe('contagemDoPrazo e frasePrazo', () => {
  const PRAZO_ATE = '2026-12-15T21:00:00Z'
  const contagem = (agora: string) => contagemDoPrazo(PRAZO_ATE, new Date(agora))

  test('a partir de 24 h conta dias inteiros para baixo', () => {
    expect(contagem('2026-12-10T21:00:00Z')).toBe('Faltam 5 dias')
    expect(contagem('2026-12-14T20:59:00Z')).toBe('Falta 1 dia')
  })
  test('abaixo de 24 h conta horas inteiras para baixo, e abaixo de 1 h não conta minutos', () => {
    expect(contagem('2026-12-15T12:01:00Z')).toBe('Faltam 8 horas')
    expect(contagem('2026-12-15T19:30:00Z')).toBe('Falta 1 hora')
    expect(contagem('2026-12-15T20:30:00Z')).toBe('Falta menos de 1 hora')
  })
  test('no instante do prazo ou depois, nada: o estado efetivo do servidor é quem diz que venceu', () => {
    expect(contagem('2026-12-15T21:00:00Z')).toBeNull()
    expect(contagem('2026-12-16T09:00:00Z')).toBeNull()
  })
  // 21:00Z é 17:00 em Campo Grande (UTC-4, sem horário de verão), e não 18:00.
  test('frasePrazo diz o dia e a hora no relógio da imobiliária', () => {
    expect(frasePrazo(PRAZO_ATE)).toBe('até 15/12 às 17:00 (horário de Mato Grosso do Sul)')
  })
})
