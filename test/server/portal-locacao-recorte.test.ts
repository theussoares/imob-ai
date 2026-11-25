import { describe, expect, test } from 'vitest'
import { paraPapel } from '~~/server/mappers/portal-locacao.mapper'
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

const FIADOR: Pessoa = { nome: 'Carla Fiadora', cpf: '999.888.777-66', telefone: '(11) 95555-6666', email: 'carla@exemplo.com' }

const cobVencida: Cobranca = {
  id: 'cb-2026-10',
  competencia: '2026-10',
  valor: 2500,
  vencimento: '2026-10-10',
  boleto: { documentoId: DOC, nome: 'boleto-outubro.pdf', linhaDigitavel: '23793381286000000003000000000000312340000250000', anexadoEm: '01/10/2026 09:00', anexadoPor: 'Paulo' },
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

const loc: Locacao = {
  ...locacaoBase(),
  status: 'Ativa',
  contrato: contrato(),
  garantia: { tipo: 'Fiador', detalhe: '', fiadores: [FIADOR] },
  cobrancas: [cobPaga, cobVencida],
  hist: [{ acao: 'Gerou a cobrança de 2026-10', quem: 'Paulo', quando: Q }],
}
const imovel: ImovelPortal = { titulo: 'Apartamento 12', endereco: 'Apartamento 12 · Edifício Aurora', tipo: 'apartamento', bairro: 'Centro', cidade: 'Campinas', foto: null }
const ctx = { hoje: '2026-11-25', encargos: ENCARGOS_PADRAO, imovel, documentos: [{ id: 'd1', nome: 'Contrato.pdf', categoria: 'contrato', tamanho: 1000 }] }

const json = (p: PapelPortal) => JSON.stringify(paraPapel(loc, p, ctx))

describe('recorte da locação por papel', () => {
  test.each(['inquilino', 'proprietario', 'fiador'] as const)('%s não recebe dado pessoal de ninguém', (p) => {
    for (const v of [loc.locador.cpf, loc.locatario.cpf, loc.locador.email, loc.locatario.telefone, FIADOR.cpf, FIADOR.email]) {
      expect(json(p)).not.toContain(v)
    }
    expect(json(p)).not.toMatch(/"quem"|"cpf"|"telefone"|"email"|"enviadoPor"|"decididoPor"|"documentoId"/)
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
    expect(p.cobrancas.map((c) => [c.id, c.situacao])).toEqual([['cb-2026-09', 'paga'], ['cb-2026-10', 'atrasada']])
  })

  test('fiador vê meses e valor em atraso', () => {
    const esperado = devidoDaCobranca(cobVencida, ctx.hoje, ctx.encargos).saldo
    expect((paraPapel(loc, 'fiador', ctx) as LocacaoFiador).situacao).toEqual({ emDia: false, mesesEmAtraso: 1, valorEmAtraso: esperado })
    expect(esperado).toBeGreaterThan(cobVencida.valor) // multa e juros entram no total, sem aparecer separados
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

  test('atividades respeitam o limite, mantendo as mais recentes', () => {
    const hist = Array.from({ length: 30 }, (_, i) => ({ acao: `Encerrou ${i}`, quem: 'P', quando: Q }))
    const r = atividadesDoPapel(hist, 'fiador')
    expect(r).toHaveLength(20)
    expect(r[0]!.acao).toBe('Encerrou 0')
  })
})
