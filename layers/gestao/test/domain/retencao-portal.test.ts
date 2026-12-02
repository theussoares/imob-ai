import { describe, expect, test } from 'vitest'
import {
  MSG_EXPURGO,
  acessoPortalEncerrado,
  concluirExpurgo,
  documentosDoCliente,
  tirarDadosDoCliente,
  corteAcessoPortal,
  corteRetencaoPortal,
  expurgarDadosDoCliente,
  passouDoPrazoDeGuarda,
} from '../../domain/retencao-portal'
import { PORTAL_ACESSO_DIAS_APOS_FIM, PORTAL_RETENCAO_ANOS } from '~~/shared/models/portal'
import type { Cobranca, Locacao } from '../../domain/types'
import { DOC, DOC2, contrato, locacaoBase } from './fixtures-locacao'

/**
 * A ameaça é dupla. Cedo demais: apagar o comprovante de quem ainda pode ser cobrado (o aluguel prescreve em 3
 * anos e a guarda fiscal é de 5). Tarde demais, ou nunca: a política de privacidade promete um prazo, e o
 * cliente que encerrou o contrato continua com o boleto, o comprovante e o CPF do fiador abertos no portal.
 * O corte é sempre "há MAIS de N": no dia exato o acesso e o dado ainda valem.
 */

// 15:00 UTC é 11:00 em Campo Grande: o mesmo dia nos dois relógios, e o teste não depende do fuso da máquina.
const AGORA = new Date('2026-11-30T15:00:00Z')

describe('constantes que a política lê', () => {
  test('5 anos de guarda e 90 dias de acesso depois do fim', () => {
    expect(PORTAL_RETENCAO_ANOS).toBe(5)
    expect(PORTAL_ACESSO_DIAS_APOS_FIM).toBe(90)
  })
})

describe('corteAcessoPortal', () => {
  test('é o dia de hoje menos 90, em ISO', () => {
    expect(corteAcessoPortal(AGORA)).toBe('2026-09-01')
  })

  test('usa o dia do painel, não o UTC: 02:00 UTC ainda é o dia anterior em Campo Grande', () => {
    expect(corteAcessoPortal(new Date('2026-12-01T02:00:00Z'))).toBe('2026-09-01')
  })

  test('encerrada há 91 dias perde o acesso; há 90 e há 89, não', () => {
    expect(acessoPortalEncerrado('2026-08-31', AGORA)).toBe(true)
    expect(acessoPortalEncerrado('2026-09-01', AGORA)).toBe(false)
    expect(acessoPortalEncerrado('2026-09-02', AGORA)).toBe(false)
  })

  test('sem data de encerramento nunca corta', () => {
    expect(acessoPortalEncerrado(undefined, AGORA)).toBe(false)
    expect(acessoPortalEncerrado(null, AGORA)).toBe(false)
  })
})

describe('corteRetencaoPortal', () => {
  test('é o dia de hoje menos 5 anos', () => {
    expect(corteRetencaoPortal(AGORA)).toBe('2021-11-30')
  })

  test('encerrada há 5 anos e 1 dia passou do prazo; há 5 anos exatos, não', () => {
    expect(passouDoPrazoDeGuarda('2021-11-29', AGORA)).toBe(true)
    expect(passouDoPrazoDeGuarda('2021-11-30', AGORA)).toBe(false)
    expect(passouDoPrazoDeGuarda(undefined, AGORA)).toBe(false)
  })

  test('29 de fevereiro não vira 1º de março (o prazo não encolhe um dia)', () => {
    expect(corteRetencaoPortal(new Date('2028-02-29T15:00:00Z'))).toBe('2023-02-28')
  })
})

describe('expurgarDadosDoCliente', () => {
  const cobranca = (): Cobranca => ({
    id: 'c-2021-10',
    competencia: '2021-10',
    valor: 2500,
    vencimento: '2021-10-10',
    pagamentos: [{ id: 'p1', valor: 2500, data: '2021-10-09', forma: 'PIX', comprovante: 'pix.pdf' }],
    pago: { data: '2021-10-09', comprovante: 'pix.pdf' },
    boleto: { documentoId: DOC, nome: 'boleto.pdf', linhaDigitavel: '1'.repeat(47), anexadoEm: '01/10/2021 10:00', anexadoPor: 'Paulo' },
    segundaVia: { pedidoEm: '05/10/2021 10:00', pedidoPor: 'Bruno' },
    comprovantesCliente: [
      { id: 'cc1', documentoId: DOC2, nome: 'comp.pdf', valor: 2500, data: '2021-10-09', enviadoEm: '09/10/2021 10:00', enviadoPor: 'Bruno', estado: 'aceito' },
    ],
  })

  const encerrada = (): Locacao => ({
    ...locacaoBase(),
    status: 'Encerrada',
    encerradaEm: '2021-11-01',
    contrato: contrato(),
    garantia: {
      tipo: 'Fiador',
      detalhe: '',
      fiadores: [{ nome: 'Carla Dias', cpf: '999.888.777-66', telefone: '(11) 95555-6666', email: 'carla@exemplo.com' }],
    },
    cobrancas: [cobranca()],
    hist: [{ acao: 'Encerrou a locação', quem: 'Paulo', quando: '01/11/2021 10:00' }],
  })

  test('tira boleto, comprovantes do cliente e pedido de segunda via de toda cobrança', () => {
    const c = expurgarDadosDoCliente(encerrada(), '2026-11-30').cobrancas[0]!
    expect(c).not.toHaveProperty('boleto')
    expect(c).not.toHaveProperty('comprovantesCliente')
    expect(c).not.toHaveProperty('segundaVia')
  })

  test('mantém o que é da imobiliária: valor, vencimento e recebimentos', () => {
    const c = expurgarDadosDoCliente(encerrada(), '2026-11-30').cobrancas[0]!
    expect(c).toEqual({
      id: 'c-2021-10',
      competencia: '2021-10',
      valor: 2500,
      vencimento: '2021-10-10',
      pagamentos: [{ id: 'p1', valor: 2500, data: '2021-10-09', forma: 'PIX', comprovante: 'pix.pdf' }],
      pago: { data: '2021-10-09', comprovante: 'pix.pdf' },
    })
  })

  test('fiador fica só com o nome: CPF, telefone e e-mail saem', () => {
    const l = expurgarDadosDoCliente(encerrada(), '2026-11-30')
    expect(l.garantia!.fiadores).toEqual([{ nome: 'Carla Dias', cpf: '' }])
    expect(l.garantia!.tipo).toBe('Fiador')
  })

  test('marca o dia do expurgo e conta no histórico, à frente do resto', () => {
    const l = expurgarDadosDoCliente(encerrada(), '2026-11-30', '30/11/2026 11:00')
    expect(l.expurgadaEm).toBe('2026-11-30')
    expect(l.hist[0]).toEqual({ acao: MSG_EXPURGO, quem: 'Rotina de retenção', quando: '30/11/2026 11:00' })
    expect(MSG_EXPURGO).toBe('Dados da Área do Cliente apagados pelo prazo de guarda')
    expect(l.hist).toHaveLength(2)
  })

  test('sem o rótulo da hora, o histórico leva só o dia', () => {
    expect(expurgarDadosDoCliente(encerrada(), '2026-11-30').hist[0]!.quando).toBe('30/11/2026')
  })

  test('não muda a locação recebida (é pura)', () => {
    const l = encerrada()
    const antes = structuredClone(l)
    expurgarDadosDoCliente(l, '2026-11-30')
    expect(l).toEqual(antes)
  })

  test('locação sem garantia e sem cobranças também passa', () => {
    const l = expurgarDadosDoCliente({ ...locacaoBase(), encerradaEm: '2021-01-01' }, '2026-11-30')
    expect(l.garantia).toBeUndefined()
    expect(l.cobrancas).toEqual([])
    expect(l.expurgadaEm).toBe('2026-11-30')
  })
})

/**
 * O cron grava em duas vezes para a limpeza dos arquivos poder ser retomada: primeiro tira os dados e anota os
 * documentos a apagar, só no fim marca `expurgadaEm`. A ameaça é a retomada duplicar o histórico ou esquecer
 * um documento que a primeira passada já desligou da locação.
 */
describe('expurgo em duas gravações', () => {
  const comDocs = (): Locacao => ({
    ...locacaoBase(),
    status: 'Encerrada',
    encerradaEm: '2021-11-01',
    cobrancas: [
      {
        id: 'c1', competencia: '2021-10', valor: 2500, vencimento: '2021-10-10',
        boleto: { documentoId: DOC, nome: 'boleto.pdf', anexadoEm: '01/10/2021 10:00', anexadoPor: 'Paulo' },
        comprovantesCliente: [
          { id: 'cc1', documentoId: DOC2, nome: 'comp.pdf', valor: 2500, data: '2021-10-09', enviadoEm: '09/10/2021 10:00', enviadoPor: 'Bruno', estado: 'recusado' },
        ],
      },
      // Mesmo arquivo de boleto em duas cobranças: um id só na lista.
      { id: 'c2', competencia: '2021-11', valor: 2500, vencimento: '2021-11-10', boleto: { documentoId: DOC, nome: 'boleto.pdf', anexadoEm: '01/11/2021 10:00', anexadoPor: 'Paulo' } },
    ],
    hist: [],
  })

  test('documentosDoCliente: boleto e comprovantes do cliente, sem repetição; recebimento do painel não entra', () => {
    expect(documentosDoCliente(comDocs())).toEqual([DOC, DOC2])
    expect(documentosDoCliente(locacaoBase())).toEqual([])
  })

  test('a primeira gravação tira os dados e anota os documentos, ainda sem expurgadaEm', () => {
    const l = tirarDadosDoCliente(comDocs(), '30/11/2026 11:00')
    expect(l.expurgadaEm).toBeUndefined()
    expect(l.expurgoDocumentos).toEqual([DOC, DOC2])
    expect(l.cobrancas.every((c) => !c.boleto && !c.comprovantesCliente)).toBe(true)
    expect(l.hist).toEqual([{ acao: MSG_EXPURGO, quem: 'Rotina de retenção', quando: '30/11/2026 11:00' }])
  })

  test('retomar não duplica o histórico nem perde os ids que a locação já não aponta', () => {
    const uma = tirarDadosDoCliente(comDocs(), '30/11/2026 11:00')
    const duas = tirarDadosDoCliente(uma, '01/12/2026 11:00')
    expect(duas).toEqual(uma)
  })

  test('concluir tira a lista de pendências e marca o dia', () => {
    const l = concluirExpurgo(tirarDadosDoCliente(comDocs(), '30/11/2026 11:00'), '2026-11-30')
    expect(l).not.toHaveProperty('expurgoDocumentos')
    expect(l.expurgadaEm).toBe('2026-11-30')
  })

  test('documentosDoCliente inclui os boletos substituídos, que a cobrança já não aponta', () => {
    const ANTIGO = '44444444-4444-4444-8444-444444444444'
    const l = comDocs()
    l.cobrancas[0]!.boleto!.anteriores = [ANTIGO]
    expect(documentosDoCliente(l)).toEqual([ANTIGO, DOC, DOC2])
  })
})
