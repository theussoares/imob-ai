import { describe, expect, test } from 'vitest'
import { abrirLocacao } from '~~/layers/gestao/domain/acoes-locacao'
import type { Locacao } from '~~/layers/gestao/domain/types'
import { paraPerfil, semValores, toLocacaoModel, toLocacaoRow } from '~~/server/mappers/gestao-locacao'

const CORRETOR = '11111111-1111-4111-8111-111111111111'
const IMOVEL = '22222222-2222-4222-8222-222222222222'

function locacaoAtiva(): Locacao {
  const r = abrirLocacao({ processos: [], documentos: [], locacoes: [] }, { locador: 'Ana', locatario: 'Bruno', imovelId: IMOVEL, imovel: 'Casa 1', corretorId: CORRETOR }, { nome: 'Carlos' }, '17/11/2026 10:00')
  if (!r.ok) throw new Error(r.erro)
  return {
    ...r.estado.locacoes[0]!,
    status: 'Ativa',
    etapa: 8,
    concluidas: Array(8).fill(true).map((_, i) => i < 7),
    contrato: { valor: 3200, diaVencimento: 10, inicio: '2026-01-01', fim: '2027-01-01', reajuste: 'IGP-M', taxaPct: 8 },
    cobrancas: [
      {
        id: 'cb-2026-10',
        competencia: '2026-10',
        valor: 3200,
        vencimento: '2026-10-10',
        pago: { data: '2026-10-09', comprovante: 'pix-outubro.pdf' },
        repasse: { valor: 2944, feito: false },
      },
    ],
  }
}

describe('mapper de locação do gestão', () => {
  test('ida e volta preserva o agregado e a versão', () => {
    const l = locacaoAtiva()
    const row = { ...toLocacaoRow(l, 't1'), versao: 4, updated_at: '2026-11-17T10:00:00Z' }
    const volta = toLocacaoModel(row)
    expect(volta.versao).toBe(4)
    expect(volta.locacao).toEqual(l)
  })

  // O schema descarta chave desconhecida: sem o campo no Zod, a marca da vistoria publicada sumiria na
  // primeira leitura e a etapa 6 voltaria a pedir a vistoria que já foi feita.
  test('ida e volta preserva as vistorias do módulo publicadas', () => {
    const ref = (n: number) => ({ vistoriaId: `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`, publicadaEm: '2026-12-02T12:00:00.000Z' })
    const l = { ...locacaoAtiva(), vistoriaEntradaPublicada: ref(3), vistoriaSaidaPublicada: ref(4) }
    const row = { ...toLocacaoRow(l, 't1'), versao: 1, updated_at: '2026-11-17T10:00:00Z' }
    expect(toLocacaoModel(row).locacao).toEqual(l)
  })

  test('referência de vistoria publicada sem uuid ou sem hora é recusada', () => {
    const l = { ...locacaoAtiva(), vistoriaEntradaPublicada: { vistoriaId: 'x', publicadaEm: '2026-12-02' } }
    expect(() => toLocacaoRow(l, 't1')).toThrow()
  })

  test('o tenant vem do parâmetro, e só corretor/imóvel uuid viram coluna', () => {
    const row = toLocacaoRow({ ...locacaoAtiva(), corretorId: 'c1', imovelId: 'im1' }, 'tenant-x')
    expect(row.tenant_id).toBe('tenant-x')
    expect(row.corretor_id).toBeNull()
    expect(row.imovel_id).toBeNull()
    expect(toLocacaoRow(locacaoAtiva(), 't').corretor_id).toBe(CORRETOR)
  })

  test('as colunas mandam no que filtra: arquivado/status/etapa divergentes em dados perdem', () => {
    const l = locacaoAtiva()
    const row = { ...toLocacaoRow(l, 't1'), versao: 1, updated_at: 'x', arquivado: true, etapa: 3 }
    const m = toLocacaoModel(row).locacao
    expect(m.arquivado).toBe(true)
    expect(m.etapa).toBe(3)
  })

  test('jsonb fora da forma é recusado na leitura, em vez de chegar à tela', () => {
    const row = { ...toLocacaoRow(locacaoAtiva(), 't1'), versao: 1, updated_at: 'x', dados: { id: 'L-2026-0001' } }
    expect(() => toLocacaoModel(row)).toThrow()
  })

  test('na escrita, agregado inválido não vira linha', () => {
    expect(() => toLocacaoRow({ ...locacaoAtiva(), concluidas: [true] }, 't1')).toThrow()
  })
})

describe('recorte sem a permissão «valores»', () => {
  test('nada financeiro sobrevive: valor, taxa, repasse e comprovante somem', () => {
    const json = JSON.stringify(semValores(locacaoAtiva()))
    for (const proibido of ['3200', '2944', 'valor', 'taxaPct', 'repasse"', 'comprovante', 'pix-outubro']) {
      expect(json).not.toContain(proibido)
    }
  })

  test('mantém o que o aviso e a tela sem valores precisam', () => {
    const s = semValores(locacaoAtiva())
    expect(s.contrato).toEqual({ diaVencimento: 10, inicio: '2026-01-01', fim: '2027-01-01', reajuste: 'IGP-M' })
    expect(s.cobrancas[0]).toEqual({ id: 'cb-2026-10', competencia: '2026-10', vencimento: '2026-10-10', pago: { data: '2026-10-09' }, repasseFeito: false })
  })

  test('é allowlist: campo novo no contrato não vaza por esquecimento', () => {
    const l = locacaoAtiva()
    const comCampoNovo = { ...l, contrato: { ...l.contrato!, multaRescisoria: 999 } } as Locacao
    expect(JSON.stringify(semValores(comCampoNovo))).not.toContain('multaRescisoria')
  })

  describe('campos da Área do Cliente', () => {
    const DOC = '33333333-3333-4333-8333-333333333333'
    const fiador = { nome: 'Dora', cpf: '123.456.789-09' }
    const completa = (): Locacao => {
      const l = locacaoAtiva()
      return {
        ...l,
        garantia: { tipo: 'Fiador', detalhe: '', fiadores: [fiador] },
        dispensadas: [2, 3],
        cobrancas: [
          {
            ...l.cobrancas[0]!,
            boleto: { documentoId: DOC, nome: 'boleto.pdf', linhaDigitavel: '2'.repeat(47), anexadoEm: '17/11/2026 10:00', anexadoPor: 'Carlos' },
            segundaVia: { pedidoEm: '18/11/2026 09:00', pedidoPor: 'Bruno' },
            comprovantesCliente: [{ id: 'cc-1', documentoId: DOC, nome: 'comp.pdf', valor: 3200, data: '2026-10-09', enviadoEm: '18/11/2026 09:00', enviadoPor: 'Bruno', estado: 'pendente' }],
          },
        ],
      }
    }
    const comBoleto = (b: object): Locacao => {
      const l = completa()
      return { ...l, cobrancas: [{ ...l.cobrancas[0]!, boleto: { ...l.cobrancas[0]!.boleto!, ...b } }] }
    }
    const rowAntiga = () => ({ ...toLocacaoRow(locacaoAtiva(), 't1'), versao: 1, updated_at: 'x' })

    test('linha antiga sem os campos novos continua lendo', () => {
      expect(() => toLocacaoModel(rowAntiga())).not.toThrow()
    })

    test('fiadores, dispensadas, boleto, segunda via e comprovantes sobrevivem à ida e volta', () => {
      const l = completa()
      const volta = toLocacaoModel({ ...toLocacaoRow(l, 't1'), versao: 1, updated_at: 'x' }).locacao
      expect(volta.garantia?.fiadores).toEqual([fiador])
      expect(volta).toEqual(l)
    })

    test('encerrada_em vem de encerradaEm, ou null', () => {
      expect(toLocacaoRow({ ...locacaoAtiva(), encerradaEm: '2026-12-03' }, 't').encerrada_em).toBe('2026-12-03')
      expect(toLocacaoRow(locacaoAtiva(), 't').encerrada_em).toBeNull()
    })

    test('limites: 4 fiadores, linha digitável com letra e documentoId que não é uuid não gravam', () => {
      const l = completa()
      expect(() => toLocacaoRow({ ...l, garantia: { tipo: 'Fiador', detalhe: '', fiadores: Array(4).fill(fiador) } }, 't')).toThrow()
      expect(() => toLocacaoRow(comBoleto({ linhaDigitavel: '2379x' }), 't')).toThrow()
      expect(() => toLocacaoRow(comBoleto({ documentoId: 'nao-e-uuid' }), 't')).toThrow()
      expect(() => toLocacaoRow({ ...l, dispensadas: [1] }, 't')).toThrow()
      expect(() => toLocacaoRow({ ...l, encerradaEm: '03/12/2026' }, 't')).toThrow()
    })

    test('só cobranças: vê valor, boleto e comprovante; não vê taxa nem repasse', () => {
      const p = JSON.stringify(paraPerfil(completa(), false, false, true))
      expect(p).toContain('"boleto"')
      expect(p).toContain('"comprovantesCliente"')
      expect(p).toContain('"segundaVia"')
      expect(p).toContain('"valor":3200')
      expect(p).not.toMatch(/taxaPct|"repasse"/)
      expect(p).not.toMatch(/"valor":8/)
      expect((paraPerfil(completa(), false, false, true) as { contrato?: object }).contrato).not.toHaveProperty('valor')
    })

    test('sem valores e sem cobranças: nada de boleto, comprovante nem segunda via', () => {
      expect(JSON.stringify(paraPerfil(completa(), false))).not.toMatch(/boleto|comprovantesCliente|segundaVia/)
    })
  })
})
