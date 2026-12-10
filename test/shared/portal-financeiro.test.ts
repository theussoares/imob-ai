import { describe, expect, test } from 'vitest'
import type { CobrancaInquilino, LocacaoProprietario } from '~~/shared/models/portal-gestao'
import { LIMITE_BYTES_GESTAO_DOC } from '~~/server/utils/gestao-documento-regras'
import {
  acoesDaCobranca,
  avisoDoBoleto,
  cobrancaDaBarra,
  comprovanteAtual,
  conferirArquivoComprovante,
  diaMesDoPedido,
  extratoRepasses,
  hojeNoFuso,
  LIMITE_BYTES_COMPROVANTE,
  mesesDoProprietario,
  mimeDoArquivo,
  preencherComprovante,
  proximoRepasse,
  resumoFiador,
  separarCobrancas,
  SIMBOLO_SITUACAO_CLIENTE,
  SIMBOLO_SITUACAO_PROPRIETARIO,
  TEXTO_SEM_BOLETO,
  TEXTO_SO_PDF,
  valorDoRepasse,
} from '~~/shared/utils/portal-financeiro'

/**
 * O que o Financeiro do portal mostra e oferece. A tela só desenha; estas regras decidem, e cada erro aqui é
 * dinheiro: botão de comprovante numa cobrança paga faz o inquilino pagar duas vezes, e a cobrança vencida
 * escondida no fim do histórico vira multa que ele não viu.
 */

const HOJE = '2026-11-27'

function cobranca(over: Partial<CobrancaInquilino> = {}): CobrancaInquilino {
  return {
    id: 'cb-2026-11',
    competencia: '2026-11',
    vencimento: '2026-11-10',
    valor: 2450,
    atualizado: 2450,
    saldo: 2450,
    situacao: 'aberta',
    boleto: { nome: 'boleto.pdf', linhaDigitavel: '23790.00000 00000.000000 00000.000000 1 00000000245000' },
    segundaViaPedidaEm: null,
    comprovantes: [],
    ...over,
  }
}

describe('separarCobrancas — em aberto primeiro', () => {
  test('o que falta pagar vem antes do histórico, do vencimento mais antigo para o mais novo', () => {
    const lista = [
      cobranca({ id: 'cb-2026-09', competencia: '2026-09', vencimento: '2026-09-10', situacao: 'paga' }),
      cobranca({ id: 'cb-2026-11', competencia: '2026-11', vencimento: '2026-11-10', situacao: 'aberta' }),
      cobranca({ id: 'cb-2026-10', competencia: '2026-10', vencimento: '2026-10-10', situacao: 'atrasada' }),
      cobranca({ id: 'cb-2026-08', competencia: '2026-08', vencimento: '2026-08-10', situacao: 'paga' }),
    ]
    const { emAberto, historico } = separarCobrancas(lista)
    // A atrasada sobe: é a que já corre multa.
    expect(emAberto.map((c) => c.id)).toEqual(['cb-2026-10', 'cb-2026-11'])
    // O histórico é consulta: o mês mais recente primeiro.
    expect(historico.map((c) => c.id)).toEqual(['cb-2026-09', 'cb-2026-08'])
  })

  test('parcial e em conferência continuam em aberto: ainda não estão quitadas', () => {
    const { emAberto, historico } = separarCobrancas([
      cobranca({ id: 'cb-2026-10', situacao: 'parcial' }),
      cobranca({ id: 'cb-2026-11', situacao: 'em-conferencia' }),
    ])
    expect(emAberto).toHaveLength(2)
    expect(historico).toHaveLength(0)
  })

  test('não reordena a lista recebida (o detalhe é estado compartilhado)', () => {
    const lista = [cobranca({ id: 'cb-2026-11', vencimento: '2026-11-10' }), cobranca({ id: 'cb-2026-10', vencimento: '2026-10-10' })]
    separarCobrancas(lista)
    expect(lista.map((c) => c.id)).toEqual(['cb-2026-11', 'cb-2026-10'])
  })
})

describe('acoesDaCobranca — o que a cobrança oferece', () => {
  test('em aberto com boleto: baixar e enviar comprovante; segunda via só depois de vencer', () => {
    expect(acoesDaCobranca(cobranca({ vencimento: '2026-12-10' }), { encerrada: false, hoje: HOJE })).toEqual({
      boleto: true,
      enviarComprovante: true,
      segundaVia: false,
    })
  })

  test('vencida e não quitada, com boleto: pede segunda via', () => {
    expect(acoesDaCobranca(cobranca({ situacao: 'atrasada', vencimento: '2026-11-10' }), { encerrada: false, hoje: HOJE }).segundaVia).toBe(true)
  })

  test('vence hoje ainda não é vencida (o domínio recusa «O boleto ainda não venceu»)', () => {
    expect(acoesDaCobranca(cobranca({ vencimento: HOJE }), { encerrada: false, hoje: HOJE }).segundaVia).toBe(false)
  })

  test('sem boleto não há o que baixar nem segunda via de quê', () => {
    const a = acoesDaCobranca(cobranca({ boleto: null, situacao: 'atrasada' }), { encerrada: false, hoje: HOJE })
    expect(a.boleto).toBe(false)
    expect(a.segundaVia).toBe(false)
    expect(a.enviarComprovante).toBe(true)
  })

  test('paga: nada, nem o boleto (pagar de novo é o erro mais caro desta tela)', () => {
    expect(acoesDaCobranca(cobranca({ situacao: 'paga', vencimento: '2026-10-10' }), { encerrada: false, hoje: HOJE })).toEqual({
      boleto: false,
      enviarComprovante: false,
      segundaVia: false,
    })
  })

  test('em conferência: não abre um segundo envio (o domínio recusaria), mas o boleto continua lá', () => {
    const a = acoesDaCobranca(cobranca({ situacao: 'em-conferencia' }), { encerrada: false, hoje: HOJE })
    expect(a.enviarComprovante).toBe(false)
    expect(a.boleto).toBe(true)
  })

  test('parcial ainda aceita comprovante do resto', () => {
    expect(acoesDaCobranca(cobranca({ situacao: 'parcial' }), { encerrada: false, hoje: HOJE }).enviarComprovante).toBe(true)
  })

  test('locação encerrada: nada disso, nem em cobrança atrasada', () => {
    expect(acoesDaCobranca(cobranca({ situacao: 'atrasada' }), { encerrada: true, hoje: HOJE })).toEqual({
      boleto: false,
      enviarComprovante: false,
      segundaVia: false,
    })
  })
})

describe('comprovanteAtual', () => {
  test('é o último enviado: o recusado de antes não esconde o que está em conferência agora', () => {
    const c = cobranca({
      comprovantes: [
        { id: 'cc-1', nome: 'a.pdf', valor: 2450, data: '2026-11-09', estado: 'recusado', motivo: 'Ilegível' },
        { id: 'cc-2', nome: 'b.pdf', valor: 2450, data: '2026-11-12', estado: 'pendente', motivo: null },
      ],
    })
    expect(comprovanteAtual(c)?.id).toBe('cc-2')
  })

  test('sem comprovante, null', () => {
    expect(comprovanteAtual(cobranca())).toBeNull()
  })
})

describe('preencherComprovante', () => {
  test('valor é o saldo de hoje (com multa e juros, menos o já pago) e a data é hoje', () => {
    expect(preencherComprovante(cobranca({ saldo: 1531.5, atualizado: 2531.5 }), HOJE)).toEqual({ valor: 1531.5, data: HOJE })
  })
})

describe('hojeNoFuso', () => {
  test('usa o fuso do painel, não o do navegador nem o UTC (o servidor recusa data futura no fuso dele)', () => {
    // 02:30 UTC do dia 28 ainda é dia 27 em Campo Grande (UTC-4).
    expect(hojeNoFuso(new Date('2026-11-28T02:30:00Z'))).toBe('2026-11-27')
    expect(hojeNoFuso(new Date('2026-11-28T05:00:00Z'))).toBe('2026-11-28')
  })
})

describe('conferirArquivoComprovante — triagem antes de subir', () => {
  test('o limite é o mesmo do servidor e do bucket', () => {
    expect(LIMITE_BYTES_COMPROVANTE).toBe(LIMITE_BYTES_GESTAO_DOC)
  })

  test('aceita PDF, JPG, PNG e WEBP até 15 MB', () => {
    for (const nome of ['a.pdf', 'b.JPG', 'c.jpeg', 'd.png', 'e.webp']) {
      expect(conferirArquivoComprovante({ nome, tamanho: 1000 })).toBeNull()
    }
    expect(conferirArquivoComprovante({ nome: 'a.pdf', tamanho: LIMITE_BYTES_COMPROVANTE })).toBeNull()
  })

  test('recusa formato e tamanho com frase para quem vai trocar o arquivo', () => {
    expect(conferirArquivoComprovante({ nome: 'foto.heic', tamanho: 1000 })).toMatch(/PDF, JPG, PNG ou WEBP/)
    expect(conferirArquivoComprovante({ nome: 'a.pdf', tamanho: LIMITE_BYTES_COMPROVANTE + 1 })).toMatch(/15 MB/)
    expect(conferirArquivoComprovante({ nome: 'a.pdf', tamanho: 0 })).toMatch(/vazio/)
  })
})

describe('mimeDoArquivo', () => {
  test('usa o tipo do navegador e, sem ele, o da extensão (o servidor confere que batem)', () => {
    expect(mimeDoArquivo('a.pdf', 'application/pdf')).toBe('application/pdf')
    expect(mimeDoArquivo('foto.JPG', '')).toBe('image/jpeg')
    expect(mimeDoArquivo('x.bin', '')).toBe('application/octet-stream')
  })
})

describe('diaMesDoPedido', () => {
  test('«dd/mm/aaaa hh:mm» do histórico vira «dd/mm»', () => {
    expect(diaMesDoPedido('25/11/2026 14:03')).toBe('25/11')
  })
})

type Repasse = LocacaoProprietario['repasses'][number]
const repasse = (over: Partial<Repasse> = {}): Repasse => ({
  competencia: '2026-10',
  aluguel: 2450,
  taxa: 245,
  repassado: 2205,
  data: '2026-10-15',
  feito: true,
  ...over,
})

describe('repasses do proprietário', () => {
  test('feito: o valor é o que saiu; pendente: o aluguel menos a taxa', () => {
    expect(valorDoRepasse(repasse())).toBe(2205)
    expect(valorDoRepasse(repasse({ feito: false, repassado: 0, data: null, taxa: 245.55 }))).toBe(2204.45)
  })

  test('extrato do mês mais recente para o mais antigo', () => {
    const r = extratoRepasses([repasse({ competencia: '2026-08' }), repasse({ competencia: '2026-10' }), repasse({ competencia: '2026-09' })])
    expect(r.map((x) => x.competencia)).toEqual(['2026-10', '2026-09', '2026-08'])
  })

  test('próximo repasse: o pendente mais antigo; sem pendente, o último feito', () => {
    const pend = proximoRepasse([repasse({ competencia: '2026-09' }), repasse({ competencia: '2026-11', feito: false }), repasse({ competencia: '2026-10', feito: false })])
    expect(pend).toEqual({ repasse: expect.objectContaining({ competencia: '2026-10' }), pendente: true })
    const ultimo = proximoRepasse([repasse({ competencia: '2026-09' }), repasse({ competencia: '2026-10' })])
    expect(ultimo).toEqual({ repasse: expect.objectContaining({ competencia: '2026-10' }), pendente: false })
    expect(proximoRepasse([])).toBeNull()
  })

  test('situação dos meses do mais recente para o mais antigo', () => {
    const meses = mesesDoProprietario([
      { id: 'cb-2026-09', competencia: '2026-09', vencimento: '2026-09-10', valor: 2450, situacao: 'paga' },
      { id: 'cb-2026-11', competencia: '2026-11', vencimento: '2026-11-10', valor: 2450, situacao: 'atrasada' },
    ])
    expect(meses.map((m) => m.id)).toEqual(['cb-2026-11', 'cb-2026-09'])
  })
})

describe('resumoFiador', () => {
  test('em dia', () => {
    expect(resumoFiador({ emDia: true, mesesEmAtraso: 0, valorEmAtraso: 0 })).toEqual({ titulo: 'Em dia', detalhe: 'Nenhum aluguel em atraso.' })
  })

  test('em atraso diz quantos meses e quanto, no singular e no plural', () => {
    expect(resumoFiador({ emDia: false, mesesEmAtraso: 1, valorEmAtraso: 2531.5 }).detalhe).toBe('1 mês em atraso, R$ 2.531,50 no total.')
    expect(resumoFiador({ emDia: false, mesesEmAtraso: 2, valorEmAtraso: 5000 })).toEqual({ titulo: 'Em atraso', detalhe: '2 meses em atraso, R$ 5.000,00 no total.' })
  })
})

describe('cobrancaDaBarra', () => {
  test('serve só a mais antiga em aberto, se ela tiver boleto', () => {
    const nov = cobranca({ competencia: '2026-11-01', vencimento: '2026-11-07', situacao: 'atrasada' })
    const dez = cobranca({ competencia: '2026-12-01', vencimento: '2026-12-07', situacao: 'atrasada' })
    expect(cobrancaDaBarra([nov, dez], { encerrada: false, hoje: '2026-12-10' })?.competencia).toBe('2026-11-01')
  })
  test('a mais antiga em conferência: não há barra, mesmo com outra em atraso', () => {
    const nov = cobranca({ situacao: 'em-conferencia', vencimento: '2026-11-07' })
    const dez = cobranca({ situacao: 'atrasada', vencimento: '2026-12-07' })
    expect(cobrancaDaBarra([nov, dez], { encerrada: false, hoje: '2026-12-10' })).toBeNull()
  })
  test('sem boleto, lista vazia ou locação encerrada: null', () => {
    expect(cobrancaDaBarra([cobranca({ boleto: null })], { encerrada: false, hoje: '2026-12-10' })).toBeNull()
    expect(cobrancaDaBarra([], { encerrada: false, hoje: '2026-12-10' })).toBeNull()
    expect(cobrancaDaBarra([cobranca({})], { encerrada: true, hoje: '2026-12-10' })).toBeNull()
  })
  test('a mais antiga sem boleto: não há barra, mesmo com a seguinte tendo boleto', () => {
    // Procurar a seguinte poria «Pagar dezembro» no pé da tela com novembro ainda vencido no topo: o inquilino
    // pagaria o mês errado e a multa de novembro continuaria correndo.
    const semBoleto = cobranca({ id: 'cb-2026-11', competencia: '2026-11-01', vencimento: '2026-11-07', situacao: 'atrasada', boleto: null })
    const comBoleto = cobranca({ id: 'cb-2026-12', competencia: '2026-12-01', vencimento: '2026-12-07', situacao: 'atrasada' })
    expect(cobrancaDaBarra([semBoleto, comBoleto], { encerrada: false, hoje: '2026-12-10' })).toBeNull()
  })
  test('recusado continua na barra (o comprovante novo é outra ação, no cartão)', () => {
    const c = cobranca({ situacao: 'atrasada', comprovantes: [{ id: 'k1', nome: 'a.pdf', valor: 1800, data: '2026-12-08', estado: 'recusado', motivo: 'o valor não confere com o boleto' }] })
    expect(cobrancaDaBarra([c], { encerrada: false, hoje: '2026-12-10' })).toBe(c)
  })
})

describe('avisoDoBoleto', () => {
  test('sem boleto, em aberto: avisa que a imobiliária ainda não anexou', () => {
    expect(avisoDoBoleto(cobranca({ boleto: null, situacao: 'aberta' }), { encerrada: false })).toBe(TEXTO_SEM_BOLETO)
  })
  test('boleto sem linha digitável: só PDF', () => {
    expect(avisoDoBoleto(cobranca({ boleto: { nome: 'b.pdf', linhaDigitavel: null } }), { encerrada: false })).toBe(TEXTO_SO_PDF)
  })
  test('paga, encerrada ou boleto com linha: nada', () => {
    expect(avisoDoBoleto(cobranca({ boleto: null, situacao: 'paga' }), { encerrada: false })).toBeNull()
    expect(avisoDoBoleto(cobranca({ boleto: null }), { encerrada: true })).toBeNull()
    expect(avisoDoBoleto(cobranca({ boleto: { nome: 'b.pdf', linhaDigitavel: '34191.79001 01043.510047 91020.150008 1 96610000180000' } }), { encerrada: false })).toBeNull()
  })
})

test('símbolo de toda situação, nunca vazio', () => {
  for (const s of ['paga', 'parcial', 'atrasada', 'aberta', 'em-conferencia'] as const) expect(SIMBOLO_SITUACAO_CLIENTE[s]).toMatch(/\S/)
  expect(SIMBOLO_SITUACAO_PROPRIETARIO).toEqual({ paga: '✓', aberta: '○', atrasada: '!' })
})
