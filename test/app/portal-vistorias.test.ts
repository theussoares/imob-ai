import { describe, expect, test } from 'vitest'
import type { LaudoVistoria } from '~~/layers/gestao/domain/types'
import type { LaudoVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import {
  ambienteParaContestar,
  contadorDeCaracteres,
  contagemDoPrazo,
  destinoDepoisDoLogin,
  falhaDaResposta,
  fraseAte,
  frasePrazo,
  itensParaEnviar,
  itensQueMudaram,
  msAtePrazo,
  ordenarParaLista,
  resumoDosRelatos,
  rotuloDoAmbiente,
  rotuloSituacao,
  simboloDaSituacao,
  TEXTO_VISTORIA,
} from '~~/shared/utils/portal-vistoria'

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

  // O e-mail de «acesso liberado» (D12) aponta para a Início com `?l=&p=`; sem aceitá-la, o login a descartava.
  test('a Início com query volta; prefixo parecido e query com destino externo, não', () => {
    expect(destinoDepoisDoLogin('/area-cliente?l=L1&p=inquilino')).toBe('/area-cliente?l=L1&p=inquilino')
    expect(destinoDepoisDoLogin('/area-cliente-falso')).toBe('/area-cliente')
    expect(destinoDepoisDoLogin('/area-cliente?x=//outro.site')).toBe('/area-cliente')
    expect(destinoDepoisDoLogin('/area-cliente?x=\\outro')).toBe('/area-cliente')
    expect(destinoDepoisDoLogin('/area-cliente/login?erro=sessao')).toBe('/area-cliente')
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

/** Laudo de entrada/saída mínimo: o item tem só o que `compararLaudos` lê. */
const item = (id: string, estado: string, refEntradaId?: string) => ({ id, nome: id, campos: ['estado' as const], estado, observacao: '', refEntradaId })
const entradaVigente: LaudoVigente = {
  ambientes: [
    { id: 'a1', nome: 'Banheiro', itens: [{ ...item('e1', 'bom'), origem: {} }, { ...item('e2', 'bom'), origem: {} }] },
    { id: 'a2', nome: 'Cozinha', itens: [{ ...item('e3', 'bom'), origem: {} }] },
  ],
}
const saida: LaudoVistoria = {
  ambientes: [
    { id: 's1', nome: 'Banheiro', itens: [item('x1', 'bom', 'e1'), item('x2', 'bom', 'e2')] },
    { id: 's2', nome: 'Cozinha', itens: [item('x3', 'ruim', 'e3')] },
  ],
}

describe('textos jurídicos da vistoria', () => {
  test('iguais, palavra por palavra, ao que a sessão jurídica aprovou na spec', () => {
    expect(TEXTO_VISTORIA.semPrazo).toBe('Publicada. O prazo de 5 dias não está correndo. Você já pode conferir e responder.')
    expect(TEXTO_VISTORIA.ciencia).toBe(
      'Registramos a data e a hora em que você abriu este laudo pela primeira vez. O prazo de 5 dias conta do envio do aviso por e-mail, não da abertura.',
    )
    expect(TEXTO_VISTORIA.folhaContestacao).toBe(
      'Depois de enviada, a contestação não pode ser editada nem retirada. A imobiliária analisa e pode corrigir o laudo por adendo ou por nova vistoria; se corrigir, você recebe um e-mail e um novo prazo para responder.',
    )
    expect(TEXTO_VISTORIA.contestada).toBe('Contestada: a imobiliária está analisando. Se ela corrigir o laudo, você recebe um e-mail.')
    expect(TEXTO_VISTORIA.tituloAceite).toBe('Aceitar o laudo como está?')
    expect(TEXTO_VISTORIA.folhaAceite).toBe(
      'Depois do aceite, este laudo não pode mais ser contestado pela Área do Cliente. Defeito que não dava para ver na vistoria pode ser informado à imobiliária a qualquer momento.',
    )
  })
})

describe('simboloDaSituacao', () => {
  test('um símbolo por situação, além da cor', () => {
    expect(simboloDaSituacao('publicada', PRAZO)).toBe('↑')
    expect(simboloDaSituacao('publicada', null)).toBe('i')
    expect(simboloDaSituacao('aceita', PRAZO)).toBe('✓')
    expect(simboloDaSituacao('aprovada_por_decurso', PRAZO)).toBe('✓')
    expect(simboloDaSituacao('contestada', PRAZO)).toBe('↑')
    expect(simboloDaSituacao('substituida', PRAZO)).toBe('→')
    expect(simboloDaSituacao('rascunho', null)).toBe('')
    expect(simboloDaSituacao('revisao', null)).toBe('')
  })
})

describe('fraseAte', () => {
  test('é a frase do prazo com inicial maiúscula', () => {
    expect(fraseAte(PRAZO)).toBe('Até 07/12 às 12:00 (horário de Mato Grosso do Sul)')
  })
})

describe('ordenarParaLista', () => {
  test('publicadas primeiro, ordem do servidor mantida em cada grupo, entrada intacta', () => {
    const entrada = [
      { id: 'a', estado: 'aceita' },
      { id: 'b', estado: 'publicada' },
      { id: 'c', estado: 'substituida' },
      { id: 'd', estado: 'publicada' },
    ] as const
    expect(ordenarParaLista(entrada).map((i) => i.id)).toEqual(['b', 'd', 'a', 'c'])
    expect(entrada.map((i) => i.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('itensQueMudaram', () => {
  test('ids dos itens da saída com tipo mudou', () => {
    expect([...itensQueMudaram(entradaVigente, saida)]).toEqual(['x3'])
  })
  test('sem entrada, conjunto vazio', () => {
    expect(itensQueMudaram(undefined, saida).size).toBe(0)
  })
})

describe('rotuloDoAmbiente', () => {
  const amb = { itens: [{ id: 'i1' }, { id: 'i2' }] }
  test('itens, fotos, vídeos e mudança', () => {
    const midias = [
      { alvoTipo: 'item', alvoId: 'i1', tipo: 'foto' },
      { alvoTipo: 'item', alvoId: 'i2', tipo: 'foto' },
      { alvoTipo: 'item', alvoId: 'i2', tipo: 'video' },
    ] as const
    expect(rotuloDoAmbiente(amb, midias, new Set(['i1']))).toBe('2 itens · 2 fotos · 1 vídeo · 1 mudou')
    expect(rotuloDoAmbiente(amb, midias, new Set(['i1', 'i2']))).toBe('2 itens · 2 fotos · 1 vídeo · 2 mudaram')
    expect(rotuloDoAmbiente(amb, midias, new Set())).toBe('2 itens · 2 fotos · 1 vídeo · nada mudou')
  })
  test('parte com zero some; singular; sem parte de mudança na entrada', () => {
    expect(rotuloDoAmbiente({ itens: [{ id: 'i1' }] }, [], null)).toBe('1 item')
    expect(rotuloDoAmbiente(amb, [{ alvoTipo: 'item', alvoId: 'i1', tipo: 'foto' }], null)).toBe('2 itens · 1 foto')
  })
  test('só conta mídia de item deste ambiente', () => {
    const midias = [
      { alvoTipo: 'adendo', alvoId: 'i1', tipo: 'foto' },
      { alvoTipo: 'contestacao', alvoId: 'i1', tipo: 'foto' },
      { alvoTipo: 'item', alvoId: 'outro', tipo: 'foto' },
    ] as const
    expect(rotuloDoAmbiente(amb, midias, null)).toBe('2 itens')
  })
})

describe('ambienteParaContestar', () => {
  test('ambiente do primeiro item que mudou; senão o primeiro; laudo vazio, null', () => {
    expect(ambienteParaContestar(saida, new Set(['x3']))).toBe('s2')
    expect(ambienteParaContestar(saida, new Set(['x2', 'x3']))).toBe('s1')
    expect(ambienteParaContestar(saida, new Set())).toBe('s1')
    expect(ambienteParaContestar({ ambientes: [] }, new Set())).toBeNull()
  })
})

describe('msAtePrazo', () => {
  const agora = new Date('2026-12-01T12:00:00.000Z')
  test('sem prazo, no instante e vencido: null', () => {
    expect(msAtePrazo(null, agora)).toBeNull()
    expect(msAtePrazo(agora.toISOString(), agora)).toBeNull()
    expect(msAtePrazo('2026-12-01T11:00:00.000Z', agora)).toBeNull()
  })
  test('1 ms no futuro é 1; 30 dias é limitado ao teto do setTimeout', () => {
    expect(msAtePrazo('2026-12-01T12:00:00.001Z', agora)).toBe(1)
    expect(msAtePrazo('2026-12-31T12:00:00.000Z', agora)).toBe(2_147_483_647)
  })
})

describe('falhaDaResposta', () => {
  test('409 de prazo encerrado', () => {
    expect(falhaDaResposta({ statusCode: 409, data: { statusMessage: 'O prazo para responder terminou.' } })).toEqual({
      mensagem: 'O prazo para responder terminou.',
      saida: 'prazo',
    })
  })
  test('outro 409 manda recarregar', () => {
    expect(falhaDaResposta({ statusCode: 409, data: { statusMessage: 'Já foi contestada.' } })).toEqual({ mensagem: 'Já foi contestada.', saida: 'recarregar' })
    expect(falhaDaResposta({ statusCode: 409 })).toEqual({ mensagem: 'A vistoria mudou enquanto você respondia. Recarregue a página.', saida: 'recarregar' })
  })
  test('422 e 503 reenviam, com a frase do servidor ou a padrão', () => {
    expect(falhaDaResposta({ statusCode: 422, data: { statusMessage: 'Escreva o que contesta.' } })).toEqual({ mensagem: 'Escreva o que contesta.', saida: 'reenviar' })
    expect(falhaDaResposta({ statusCode: 503 })).toEqual({
      mensagem: 'Não foi possível registrar sua resposta agora. Nada foi gravado: envie de novo.',
      saida: 'reenviar',
    })
  })
  test('rede, 404 e 500 não mostram texto do servidor', () => {
    const esperado = { mensagem: 'Não foi possível registrar sua resposta agora. Verifique sua conexão e tente de novo.', saida: 'reenviar' }
    expect(falhaDaResposta(new Error('Failed to fetch'))).toEqual(esperado)
    expect(falhaDaResposta({ statusCode: 404, data: { statusMessage: 'Locação não encontrada.' } })).toEqual(esperado)
    expect(falhaDaResposta({ statusCode: 500 })).toEqual(esperado)
  })
})

describe('resumoDosRelatos', () => {
  test('vazio, todos vistos e com não vistos', () => {
    expect(resumoDosRelatos([])).toBe('Nenhum relato ainda')
    expect(resumoDosRelatos([{ vistaEm: 'x' }])).toBe('1 relato')
    expect(resumoDosRelatos([{ vistaEm: 'x' }, { vistaEm: 'y' }])).toBe('2 relatos')
    expect(resumoDosRelatos([{ vistaEm: 'x' }, { vistaEm: null }])).toBe('2 relatos · 1 ainda não visto')
    expect(resumoDosRelatos([{ vistaEm: null }, { vistaEm: null }])).toBe('2 relatos · 2 ainda não vistos')
  })
})

describe('contadorDeCaracteres', () => {
  test('mostra o teto', () => {
    expect(contadorDeCaracteres(79, 2000)).toBe('79 de 2000 caracteres')
  })
})
