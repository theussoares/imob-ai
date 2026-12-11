import { describe, expect, test } from 'vitest'
import { paraPapel, resumoParaPortal } from '~~/server/mappers/portal-locacao.mapper'
import { atividadesDoPapel } from '~~/layers/gestao/domain/portal-atividades'
import { devidoDaCobranca, ENCARGOS_PADRAO } from '~~/layers/gestao/domain/cobranca'
import type { Cobranca, Locacao, Pessoa } from '~~/layers/gestao/domain/types'
import type { ImovelPortal, LocacaoFiador, LocacaoInquilino, LocacaoProprietario, PapelPortal } from '~~/shared/models/portal-gestao'
import { contrato, DOC, locacaoBase, Q } from '../../layers/gestao/test/domain/fixtures-locacao'

/**
 * Guardrail do recorte da locação por papel (Área do Cliente).
 *
 * A ameaça: `Locacao` carrega CPF, telefone e e-mail das duas partes e dos fiadores, a taxa da imobiliária, o
 * autor de cada evento do histórico e multa/juros. O inquilino não pode ver o que o proprietário recebe, o
 * proprietário não pode ver o comprovante do inquilino, e o fiador não vê nada além de «está em dia ou não».
 * O mapper monta cada objeto campo a campo; este teste procura o dado no JSON final, que é o que sai na rede.
 */

// Id do boleto que a segunda via substituiu: é do expurgo, não do cliente. O recorte do boleto é allowlist
// (`nome` e `linhaDigitavel`); o teste existe para que um `...c.boleto` futuro não o entregue.
const BOLETO_ANTIGO = '55555555-5555-4555-8555-555555555555'
const FIADOR: Pessoa = { nome: 'Carla Fiadora', cpf: '999.888.777-66', telefone: '(11) 95555-6666', email: 'carla@exemplo.com' }

const cobVencida: Cobranca = {
  id: 'cb-2026-10',
  competencia: '2026-10',
  valor: 2500,
  vencimento: '2026-10-10',
  boleto: { documentoId: DOC, nome: 'boleto-outubro.pdf', linhaDigitavel: '23793381286000000003000000000000312340000250000', anexadoEm: '01/10/2026 09:00', anexadoPor: 'Paulo', anteriores: [BOLETO_ANTIGO] },
  segundaVia: { pedidoEm: '15/11/2026 08:00', pedidoPor: 'Bruno Costa' },
  comprovantesCliente: [
    { id: 'cc-1', documentoId: DOC, nome: 'pix.png', valor: 2500, data: '2026-11-24', enviadoEm: Q, enviadoPor: 'Bruno Costa (Área do Cliente)', estado: 'pendente' },
  ],
}
const cobPaga: Cobranca = {
  id: 'cb-2026-09',
  competencia: '2026-09',
  valor: 2500,
  vencimento: '2026-09-10',
  pago: { data: '2026-09-09', comprovante: '' },
  pagamentos: [{ id: 'pg-1', valor: 2500, data: '2026-09-09', forma: 'PIX' }],
  repasse: { valor: 2250, repassado: 2250, feito: true, data: '2026-09-15', forma: 'PIX' },
}

const parcial = (id: string, competencia: string, vencimento: string): Cobranca => ({
  id, competencia, valor: 2500, vencimento,
  pagamentos: [{ id: `pg-${id}`, valor: 500, data: '2026-11-20', forma: 'PIX' }],
})
const cobParcialVencida = parcial('cb-2026-11', '2026-11', '2026-11-10')
const cobParcialAVencer = parcial('cb-2026-12', '2026-12', '2026-12-10')

const loc: Locacao = {
  ...locacaoBase(),
  status: 'Ativa',
  contrato: contrato(),
  garantia: { tipo: 'Fiador', detalhe: '', fiadores: [FIADOR] },
  cobrancas: [cobPaga, cobVencida, cobParcialVencida, cobParcialAVencer],
  hist: [
    'Registrou o repasse de 2026-09 (PIX)',
    'Anexou o comprovante do repasse de 2026-09',
    'Anexou o boleto de 2026-10',
    'Aceitou o comprovante do cliente de 2026-10',
    'Registrou o pagamento de 2026-09 (PIX)',
    'Registrou pagamento parcial de 2026-10 (PIX)',
    'Aprovou a análise do financeiro',
    'Gerou a cobrança de 2026-10',
    'Renovou o contrato por 12 meses',
    'Encerrou a locação',
  ].map((acao) => ({ acao, quem: 'Paulo', quando: Q })),
}
const imovel: ImovelPortal = { titulo: 'Apartamento 12', endereco: 'Apartamento 12 · Edifício Aurora', tipo: 'apartamento', bairro: 'Centro', cidade: 'Campinas', foto: null }
const ctx = { hoje: '2026-11-25', encargos: ENCARGOS_PADRAO, imovel, documentos: [{ id: 'd1', nome: 'Contrato.pdf', categoria: 'contrato', tamanho: 1000 }] }

const SEM_VISTORIA = { hoje: ctx.hoje, temVistoriaParaConferir: false }

const json = (p: PapelPortal) => JSON.stringify(paraPapel(loc, p, ctx))

describe('recorte da locação por papel', () => {
  test.each(['inquilino', 'proprietario', 'fiador'] as const)('%s não recebe dado pessoal de ninguém', (p) => {
    for (const v of [loc.locador.cpf, loc.locatario.cpf, loc.locador.email, loc.locatario.telefone, FIADOR.cpf, FIADOR.email]) {
      expect(json(p)).not.toContain(v)
    }
    expect(json(p)).not.toMatch(/"quem"|"cpf"|"telefone"|"email"|"enviadoPor"|"decididoPor"|"documentoId"|"anexadoPor"|"pedidoPor"/)
  })

  test.each(['inquilino', 'proprietario', 'fiador'] as const)('%s não recebe os boletos substituídos', (p) => {
    expect(json(p)).not.toContain(BOLETO_ANTIGO)
    expect(json(p)).not.toMatch(/anteriores/)
  })

  test('inquilino nunca recebe taxa nem repasse', () => expect(json('inquilino')).not.toMatch(/taxa|repass/i))

  test('fiador nunca recebe boleto, taxa, repasse, multa nem juros', () => {
    expect(json('fiador')).not.toMatch(/boleto|linhaDigitavel|taxa|repass|multa|juros|comprovante/i)
  })

  test('proprietário nunca recebe multa, juros nem comprovante do inquilino', () => {
    expect(json('proprietario')).not.toMatch(/multa|juros|atualizado|comprovante|boleto/i)
  })

  test('inquilino vê valor atualizado e Em conferência', () => {
    const p = paraPapel(loc, 'inquilino', ctx) as LocacaoInquilino
    const c = p.cobrancas.find((x) => x.id === 'cb-2026-10')!
    expect(c).toMatchObject({ situacao: 'em-conferencia', atualizado: expect.any(Number), segundaViaPedidaEm: '15/11/2026 08:00' })
    expect(c.atualizado).toBeGreaterThan(c.valor)
    expect(c.comprovantes).toEqual([{ id: 'cc-1', nome: 'pix.png', valor: 2500, data: '2026-11-24', estado: 'pendente', motivo: null }])
    expect(c.boleto).toEqual({ nome: 'boleto-outubro.pdf', linhaDigitavel: cobVencida.boleto!.linhaDigitavel })
  })

  test('proprietário vê taxa, repasse feito e situação sem parcial', () => {
    const p = paraPapel(loc, 'proprietario', ctx) as LocacaoProprietario
    expect(p.taxaPct).toBe(10)
    expect(p.repasses).toEqual([{ competencia: '2026-09', aluguel: 2500, taxa: 250, repassado: 2250, data: '2026-09-15', feito: true }])
    expect(p.cobrancas.map((c) => [c.id, c.situacao])).toEqual([
      ['cb-2026-09', 'paga'], ['cb-2026-10', 'atrasada'], ['cb-2026-11', 'atrasada'], ['cb-2026-12', 'aberta'],
    ])
  })

  test('taxa do repasse feito é a descontada, mesmo com o contrato editado depois', () => {
    const pendente: Cobranca = { id: 'cb-2026-08', competencia: '2026-08', valor: 2500, vencimento: '2026-08-10', pago: { data: '2026-08-09', comprovante: '' }, repasse: { valor: 2250, feito: false } }
    const editada: Locacao = { ...loc, contrato: { ...contrato(), taxaPct: 20 }, cobrancas: [pendente, cobPaga] }
    const r = (paraPapel(editada, 'proprietario', ctx) as LocacaoProprietario).repasses
    expect(r.find((x) => x.competencia === '2026-09')).toMatchObject({ taxa: 250, repassado: 2250 })
    expect(r.find((x) => x.competencia === '2026-08')).toMatchObject({ taxa: 500, feito: false })
  })

  test('fiador vê meses e valor em atraso', () => {
    const saldo = (c: Cobranca) => devidoDaCobranca(c, ctx.hoje, ctx.encargos).saldo
    // a parcial vencida também está em atraso; a parcial a vencer, não
    const esperado = Math.round((saldo(cobVencida) + saldo(cobParcialVencida)) * 100) / 100
    expect((paraPapel(loc, 'fiador', ctx) as LocacaoFiador).situacao).toEqual({ emDia: false, mesesEmAtraso: 2, valorEmAtraso: esperado })
    expect(saldo(cobVencida)).toBeGreaterThan(cobVencida.valor) // multa e juros entram no total, sem aparecer separados
  })

  test('contrato vai sem taxa e fica null sem contrato; encerrada vem do status', () => {
    const p = paraPapel(loc, 'inquilino', ctx)
    expect(p.contrato).toEqual({ inicio: '2025-03-01', fim: '2026-03-01', diaVencimento: 10, valor: 2500 })
    expect(p.encerrada).toBe(false)
    const sem = paraPapel({ ...loc, contrato: undefined, status: 'Encerrada' }, 'fiador', ctx)
    expect(sem.contrato).toBeNull()
    expect(sem.encerrada).toBe(true)
  })

  test('atividades filtradas e sem autor', () => {
    expect(atividadesDoPapel([{ acao: 'Registrou o repasse de 2026-09 (PIX)', quem: 'Paulo', quando: Q }], 'inquilino')).toEqual([])
    expect(atividadesDoPapel([{ acao: 'Anexou o boleto de 2026-12', quem: 'Paulo', quando: Q }], 'inquilino')).toEqual([{ acao: 'Anexou o boleto de 2026-12', quando: Q }])
    expect(atividadesDoPapel([{ acao: 'Gerou a cobrança de 2026-12', quem: 'Paulo', quando: Q }], 'fiador')).toEqual([])
    expect(atividadesDoPapel([{ acao: 'Registrou o repasse de 2026-09 (PIX)', quem: 'Paulo', quando: Q }], 'proprietario')).toHaveLength(1)
  })

  test('cada papel recebe só as atividades da sua lista', () => {
    const acoes = (p: PapelPortal) => paraPapel(loc, p, ctx).atividades.map((a) => a.acao)
    expect(acoes('fiador')).toEqual(['Renovou o contrato por 12 meses', 'Encerrou a locação'])
    const prop = acoes('proprietario')
    expect(prop).toContain('Registrou o repasse de 2026-09 (PIX)')
    expect(prop.join('|')).not.toMatch(/boleto|comprovante|parcial|análise/i)
    const inq = acoes('inquilino')
    expect(inq).toContain('Registrou pagamento parcial de 2026-10 (PIX)')
    expect(inq.join('|')).not.toMatch(/repasse|análise/i)
  })

  test('atividades respeitam o limite, mantendo as mais recentes', () => {
    const hist = Array.from({ length: 30 }, (_, i) => ({ acao: `Encerrou ${i}`, quem: 'P', quando: Q }))
    const r = atividadesDoPapel(hist, 'fiador')
    expect(r).toHaveLength(20)
    expect(r[0]!.acao).toBe('Encerrou 0')
  })

  test.each(['proprietario', 'fiador'] as const)('%s: o resumo leva só o código da pendência', (p) => {
    const r = resumoParaPortal(loc, p, SEM_VISTORIA)
    expect(Object.keys(r)).toEqual(['id', 'papel', 'imovel', 'encerrada', 'disponivelAte', 'pendencia'])
    expect(r.pendencia).toBe('atraso')
    const j = JSON.stringify(r)
    expect(j).not.toContain('2500')
    expect(j).not.toContain('pix.png')
  })

  describe('disponivelAte', () => {
    const papeis = ['inquilino', 'proprietario', 'fiador'] as const
    const encerrada = (encerradaEm?: string): Locacao => ({ ...loc, status: 'Encerrada', encerradaEm })
    const emCurso = (encerradaEm?: string): Locacao => ({ ...loc, status: 'Ativa', encerradaEm })

    test.each(papeis)('%s: encerrada com data recebe o último dia de acesso', (p) => {
      expect(paraPapel(encerrada('2026-12-08'), p, ctx).disponivelAte).toBe('2027-03-08')
      expect(resumoParaPortal(encerrada('2026-12-08'), p, SEM_VISTORIA).disponivelAte).toBe('2027-03-08')
    })

    test.each(papeis)('%s: encerrada sem data não inventa prazo', (p) => {
      expect(paraPapel(encerrada(), p, ctx).disponivelAte).toBeNull()
      expect(resumoParaPortal(encerrada(), p, SEM_VISTORIA).disponivelAte).toBeNull()
    })

    test.each(papeis)('%s: em curso não tem prazo, mesmo com data residual', (p) => {
      for (const l of [emCurso(), emCurso('2026-12-08')]) {
        expect(paraPapel(l, p, ctx).disponivelAte).toBeNull()
        expect(resumoParaPortal(l, p, SEM_VISTORIA).disponivelAte).toBeNull()
      }
    })
  })
})
