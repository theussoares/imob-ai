import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MSG_EXPURGO, acessoPortalEncerrado, disponivelAtePortal, janelaAvisoFimAcesso } from '~~/layers/gestao/domain/retencao-portal'
import { PORTAL_RETENCAO_ANOS } from '~~/shared/models/portal'
import { FUSO_GESTAO } from '~~/layers/gestao/domain/fuso'
import type { Locacao } from '~~/layers/gestao/domain/types'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import { MSG_LOCACAO_NAO_ENCONTRADA, exigirVinculo, minhasLocacoes, type CtxPortal } from '~~/server/utils/portal-gestao'
import { LOTE_RETENCAO, aplicarRetencaoPortal } from '~~/server/utils/portal-retencao'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * O cron que cumpre o prazo que a política de privacidade promete: 90 dias depois do encerramento o cliente
 * perde a Área do Cliente, e 5 anos depois o boleto, o comprovante e o CPF do fiador deixam de existir.
 *
 * As ameaças que cada teste fecha:
 *   - apagar cedo (locação de 89 dias, de 5 anos exatos, ou sem data de encerramento);
 *   - apagar o que não é do cliente (contrato assinado, vistoria) ou o que é de OUTRA imobiliária com o mesmo
 *     número de locação — o cron roda sem tenant, então o escopo de cada escrita vem da linha lida;
 *   - nunca apagar: arquivo que ficou no bucket sem linha (envio abandonado, compensação que falhou) e o lote
 *     que, sem filtrar as já expurgadas, se encheria delas e nunca chegaria às novas;
 *   - uma locação com conflito de versão derrubando a rotina inteira.
 */

const T = '11111111-1111-4111-8111-111111111111'
const T2 = '99999999-9999-4999-8999-999999999999'
const PU = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PU2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
// 15:00 UTC = 11:00 em Campo Grande: hoje no painel é 30/11/2026.
const AGORA = new Date('2026-11-30T15:00:00Z')

const DIAS_91 = '2026-08-31'
const DIAS_89 = '2026-09-02'
const ANOS_5_E_1_DIA = '2021-11-29'
const ANOS_5 = '2021-11-30'

let seq = 0
const uuid = () => `dddddddd-dddd-4ddd-8ddd-${String(++seq).padStart(12, '0')}`

function locacao(id: string, o: Partial<Locacao> = {}): Locacao {
  return {
    id,
    tipo: 'locacao',
    locador: { nome: 'Ana Souza', cpf: '111.222.333-44' },
    locatario: { nome: 'Bruno Costa', cpf: '555.666.777-88' },
    imovelId: 'im-101',
    imovel: 'Rua das Flores, 10',
    corretorId: 'c1',
    status: o.encerradaEm ? 'Encerrada' : 'Ativa',
    updated: '01/01/2021 10:00',
    etapa: 8,
    concluidas: Array(8).fill(true),
    cobrancas: [],
    hist: [],
    obs: '',
    arquivado: false,
    ...o,
  }
}

const linhaLoc = (l: Locacao, tenant = T, versao = 3) => ({ ...toLocacaoRow(l, tenant), versao, updated_at: '2021-01-01T10:00:00Z' })

const vinculo = (locacaoId: string, o: Record<string, unknown> = {}) => ({
  id: uuid(), tenant_id: T, locacao_id: locacaoId, papel: 'inquilino', pessoa_ref: 'locatario', portal_user_id: PU, criado_por: 'Paulo', created_at: '2026-01-01T10:00:00Z', ...o,
})

const documento = (locacaoId: string, o: Record<string, unknown> = {}) => {
  const id = (o.id as string) ?? uuid()
  return {
    tenant_id: T, alvo_tipo: 'locacao', alvo_id: locacaoId, requisito: null, nome: 'arquivo.pdf', categoria: 'financeiro', estado: 'enviado', tamanho: 10, versao: 1,
    mime: 'application/pdf', storage_path: `${(o.tenant_id as string) ?? T}/locacao/${locacaoId}/${id}/1`, enviado_por: 'Paulo', apagado_por: null, apagado_em: null,
    visivel_cliente: false, created_at: '2021-01-01T10:00:00Z', updated_at: '2021-01-01T10:00:00Z', ...o, id,
  }
}

const caminho = (locacaoId: string, docId: string, v = 1, tenant = T) => `${tenant}/locacao/${locacaoId}/${docId}/${v}`
const pdf = () => new Blob(['%PDF-1.4'])

beforeEach(() => {
  seq = 0
})

describe('fim do acesso, 90 dias depois do encerramento', () => {
  function cenario() {
    const A = locacao('L-2026-0001', { encerradaEm: DIAS_91 })
    const B = locacao('L-2026-0002', { encerradaEm: DIAS_89 })
    const C = locacao('L-2026-0003')
    const D = locacao('L-2026-0004', { encerradaEm: DIAS_91, arquivado: true })
    // Mesmo número de locação, outra imobiliária, encerrada há 89 dias: o delete de T não pode alcançá-la.
    const A2 = locacao('L-2026-0001', { encerradaEm: DIAS_89 })
    return memoriaSupabase({
      gestao_locacoes: [linhaLoc(A), linhaLoc(B), linhaLoc(C), linhaLoc(D), linhaLoc(A2, T2)],
      gestao_portal_vinculos: [
        vinculo(A.id),
        vinculo(A.id, { papel: 'proprietario', pessoa_ref: 'locador', portal_user_id: PU2 }),
        vinculo(B.id),
        vinculo(C.id),
        vinculo(D.id),
        vinculo(A2.id, { tenant_id: T2 }),
      ],
    })
  }

  test('encerrada há 91 dias perde os vínculos (arquivada também); há 89, em curso e a de outra imobiliária ficam', async () => {
    const m = cenario()
    const r = await aplicarRetencaoPortal(m.db, AGORA)
    expect(r.vinculosRevogados).toBe(3)
    const restantes = m.tabelas.gestao_portal_vinculos!.map((v) => `${v.tenant_id === T ? 'T' : 'T2'}:${v.locacao_id}`).sort()
    expect(restantes).toEqual(['T2:L-2026-0001', 'T:L-2026-0002', 'T:L-2026-0003'])
  })

  test('o delete de vínculo e a conferência da locação levam o tenant da linha lida', async () => {
    const m = cenario()
    await aplicarRetencaoPortal(m.db, AGORA)
    const deletes = m.consultas.filter((c) => c.table === 'gestao_portal_vinculos' && c.op === 'delete')
    expect(deletes.length).toBeGreaterThan(0)
    for (const c of deletes) expect(c.eq).toHaveProperty('tenant_id')
    // As únicas leituras de `gestao_locacoes` sem tenant são as duas buscas do cron (paradas antes do contrato e
    // vencidas para o expurgo), que não tem tenant; a do corte de acesso parte dos vínculos e confere a locação
    // no tenant de cada um.
    const semTenant = m.consultas.filter((c) => c.table === 'gestao_locacoes' && !('tenant_id' in c.eq))
    expect(semTenant.map((c) => c.op)).toEqual(['select', 'select'])
  })

  test('rodar de novo não revoga mais nada', async () => {
    const m = cenario()
    await aplicarRetencaoPortal(m.db, AGORA)
    expect((await aplicarRetencaoPortal(m.db, AGORA)).vinculosRevogados).toBe(0)
  })

  test('sem encerrada_em o vínculo nunca é revogado, mesmo com status Encerrada', async () => {
    const semData = locacao('L-2026-0005', { status: 'Encerrada' })
    const m = memoriaSupabase({ gestao_locacoes: [linhaLoc(semData)], gestao_portal_vinculos: [vinculo(semData.id)] })
    expect((await aplicarRetencaoPortal(m.db, AGORA)).vinculosRevogados).toBe(0)
    expect(m.tabelas.gestao_portal_vinculos).toHaveLength(1)
  })
})

describe('expurgo, 5 anos depois do encerramento', () => {
  const E = 'L-2021-0001'
  const OUTRA = 'L-2021-0002'

  function cenario(extra: { locacoes?: ReturnType<typeof linhaLoc>[]; documentos?: ReturnType<typeof documento>[] } = {}) {
    const financeiro = documento(E, { categoria: 'financeiro', versao: 2, storage_path: caminho(E, 'dddddddd-dddd-4ddd-8ddd-00000000f001', 2), id: 'dddddddd-dddd-4ddd-8ddd-00000000f001' })
    // Comprovante que o cliente enviou e o painel depois mandou para a lixeira: continua sendo do cliente.
    const naLixeira = documento(E, { categoria: 'financeiro', apagado_em: '2022-01-01T10:00:00Z', apagado_por: 'Paulo', id: 'dddddddd-dddd-4ddd-8ddd-00000000f002' })
    // Boleto que a segunda via substituiu: a cobrança só o guarda em `boleto.anteriores`.
    const boletoAntigo = documento(E, { categoria: 'financeiro', nome: 'boleto-1a-via.pdf', id: 'dddddddd-dddd-4ddd-8ddd-00000000f004' })
    // Comprovante de repasse que o PAINEL subiu: também `financeiro`, mas é livro da imobiliária e fica.
    const repassePainel = documento(E, { categoria: 'financeiro', nome: 'repasse-out-2021.pdf', id: 'dddddddd-dddd-4ddd-8ddd-00000000f003' })
    const contrato = documento(E, { categoria: 'locacao', nome: 'contrato.pdf', visivel_cliente: true, id: 'dddddddd-dddd-4ddd-8ddd-00000000c001' })
    const pendente = documento(E, { categoria: 'financeiro', estado: 'pendente', versao: 0, storage_path: null, enviado_por: 'Bruno (Área do Cliente)', id: 'dddddddd-dddd-4ddd-8ddd-00000000a001' })
    const pendenteDoPainel = documento(E, { categoria: 'pessoas', estado: 'pendente', versao: 0, storage_path: null, id: 'dddddddd-dddd-4ddd-8ddd-00000000a002' })
    const daOutra = documento(OUTRA, { categoria: 'financeiro', id: 'dddddddd-dddd-4ddd-8ddd-00000000b001' })
    const l = locacao(E, {
      encerradaEm: ANOS_5_E_1_DIA,
      garantia: { tipo: 'Fiador', detalhe: '', fiadores: [{ nome: 'Carla Dias', cpf: '999.888.777-66', email: 'carla@exemplo.com' }] },
      cobrancas: [{
        id: 'c-2021-10', competencia: '2021-10', valor: 2500, vencimento: '2021-10-10',
        boleto: { documentoId: financeiro.id, nome: 'boleto.pdf', anexadoEm: '01/10/2021 10:00', anexadoPor: 'Paulo', anteriores: [boletoAntigo.id] },
        segundaVia: { pedidoEm: '05/10/2021 10:00', pedidoPor: 'Bruno' },
        comprovantesCliente: [{ id: 'cc1', documentoId: naLixeira.id, nome: 'comp.pdf', valor: 2500, data: '2021-10-09', enviadoEm: '09/10/2021 10:00', enviadoPor: 'Bruno', estado: 'recusado' }],
      }],
    })
    const m = memoriaSupabase({
      gestao_locacoes: [linhaLoc(l), linhaLoc(locacao(OUTRA)), ...(extra.locacoes ?? [])],
      gestao_documentos: [financeiro, boletoAntigo, naLixeira, repassePainel, contrato, pendente, pendenteDoPainel, daOutra, ...(extra.documentos ?? [])],
      gestao_portal_vinculos: [],
    })
    const ORFA = 'dddddddd-dddd-4ddd-8ddd-00000000e001'
    for (const c of [
      caminho(E, financeiro.id, 1), caminho(E, financeiro.id, 2), caminho(E, boletoAntigo.id), caminho(E, naLixeira.id), caminho(E, repassePainel.id), caminho(E, contrato.id),
      caminho(E, pendente.id), caminho(E, pendenteDoPainel.id), caminho(E, ORFA), caminho(E, ORFA, 2), caminho(OUTRA, daOutra.id),
      // Mesmo número de locação na pasta de outra imobiliária: o expurgo de T não lista nem apaga nada fora de `T/`.
      caminho(E, 'dddddddd-dddd-4ddd-8ddd-00000000e002', 1, T2),
    ]) m.objetos.set(c, pdf())
    return { m, ids: { financeiro: financeiro.id, boletoAntigo: boletoAntigo.id, naLixeira: naLixeira.id, repassePainel: repassePainel.id, contrato: contrato.id, pendente: pendente.id, pendenteDoPainel: pendenteDoPainel.id, daOutra: daOutra.id, ORFA } }
  }

  const gravada = (m: ReturnType<typeof memoriaSupabase>, id: string, tenant = T) =>
    m.tabelas.gestao_locacoes!.find((r) => r.id === id && r.tenant_id === tenant)!

  test('encerrada há 5 anos e 1 dia: locação gravada sem os dados do cliente, com expurgadaEm e versão nova', async () => {
    const { m } = cenario()
    const r = await aplicarRetencaoPortal(m.db, AGORA)
    expect(r.locacoesExpurgadas).toBe(1)
    const linha = gravada(m, E)
    // Duas gravações: tira os dados (3→4), apaga os arquivos, conclui (4→5).
    expect(linha.versao).toBe(5)
    expect(linha.dados).not.toHaveProperty('expurgoDocumentos')
    const dados = linha.dados as Locacao
    expect(dados.expurgadaEm).toBe('2026-11-30')
    expect(dados.cobrancas[0]).not.toHaveProperty('boleto')
    expect(dados.cobrancas[0]).not.toHaveProperty('segundaVia')
    expect(dados.garantia!.fiadores).toEqual([{ nome: 'Carla Dias', cpf: '' }])
    expect(dados.hist[0]!.acao).toBe(MSG_EXPURGO)
    expect(dados.hist[0]!.quando).toBe('30/11/2026 11:00')
  })

  test('boleto e comprovante do cliente (inclusive na lixeira) e envios nunca confirmados saem da tabela; contrato e repasse do painel ficam', async () => {
    const { m, ids } = cenario()
    await aplicarRetencaoPortal(m.db, AGORA)
    const restantes = m.tabelas.gestao_documentos!.map((d) => d.id).sort()
    expect(restantes).toEqual([ids.contrato, ids.repassePainel, ids.daOutra].sort())
  })

  test('o boleto que a segunda via substituiu some no expurgo, linha e arquivo', async () => {
    const { m, ids } = cenario()
    await aplicarRetencaoPortal(m.db, AGORA)
    expect(m.tabelas.gestao_documentos!.some((d) => d.id === ids.boletoAntigo)).toBe(false)
    expect(m.objetos.has(caminho(E, ids.boletoAntigo))).toBe(false)
  })

  test('o comprovante de repasse que o painel subiu sobrevive, linha e arquivo, mesmo sendo financeiro', async () => {
    const { m, ids } = cenario()
    await aplicarRetencaoPortal(m.db, AGORA)
    expect(m.tabelas.gestao_documentos!.find((d) => d.id === ids.repassePainel)).toMatchObject({ categoria: 'financeiro' })
    expect(m.objetos.has(caminho(E, ids.repassePainel))).toBe(true)
  })

  test('o remove do Storage falha na 1ª execução: a locação fica na fila e a 2ª apaga os arquivos', async () => {
    const { m, ids } = cenario()
    const fromOriginal = m.db.storage.from
    let falhas = 1
    m.db.storage.from = (b: string) => {
      const bucket = fromOriginal(b)
      return { ...bucket, remove: async (c: string[]) => (falhas-- > 0 ? { data: null, error: new Error('Storage fora do ar') } : bucket.remove(c)) }
    }

    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(0)
    const meio = gravada(m, E).dados as Locacao
    expect(meio.expurgadaEm).toBeUndefined()
    expect(meio.cobrancas[0]).not.toHaveProperty('boleto')
    expect(meio.expurgoDocumentos!.sort()).toEqual([ids.financeiro, ids.boletoAntigo, ids.naLixeira].sort())
    expect(m.objetos.has(caminho(E, ids.financeiro, 2))).toBe(true)

    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(1)
    const fim = gravada(m, E).dados as Locacao
    expect(fim.expurgadaEm).toBe('2026-11-30')
    expect(fim).not.toHaveProperty('expurgoDocumentos')
    expect(fim.hist.filter((h) => h.acao === MSG_EXPURGO)).toHaveLength(1)
    // 3→4 na 1ª (tirou os dados), 4→5 na 2ª (só concluiu): a retomada não regrava a primeira fase.
    expect(gravada(m, E).versao).toBe(5)
    expect([...m.objetos.keys()].sort()).toEqual([
      caminho(E, ids.repassePainel), caminho(E, ids.contrato), caminho(OUTRA, ids.daOutra), caminho(E, 'dddddddd-dddd-4ddd-8ddd-00000000e002', 1, T2),
    ].sort())
  })

  test('o delete das linhas falha na 1ª execução: a 2ª apaga pelos ids anotados, que a locação já não aponta', async () => {
    const { m, ids } = cenario()
    const fromDb = m.db.from
    let falhas = 1
    m.db.from = (t: string) => {
      const chain = fromDb(t)
      if (t !== 'gestao_documentos') return chain
      const del = chain.delete
      chain.delete = () => {
        if (falhas-- > 0) throw new Error('timeout')
        return del()
      }
      return chain
    }
    await aplicarRetencaoPortal(m.db, AGORA)
    expect(m.tabelas.gestao_documentos!.some((d) => d.id === ids.financeiro)).toBe(true)
    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(1)
    expect(m.tabelas.gestao_documentos!.map((d) => d.id).sort()).toEqual([ids.contrato, ids.repassePainel, ids.daOutra].sort())
  })

  test('do bucket saem todas as versões dos apagados e as pastas órfãs; contrato, repasse do painel, outra locação e outra imobiliária ficam', async () => {
    const { m, ids } = cenario()
    await aplicarRetencaoPortal(m.db, AGORA)
    expect([...m.objetos.keys()].sort()).toEqual([
      caminho(E, ids.contrato),
      caminho(E, ids.repassePainel),
      caminho(OUTRA, ids.daOutra),
      caminho(E, 'dddddddd-dddd-4ddd-8ddd-00000000e002', 1, T2),
    ].sort())
  })

  test('a linha que aponta para o arquivo sai antes do arquivo', async () => {
    const { m } = cenario()
    const ordem: string[] = []
    const remove = m.db.storage.from('gestao-docs').remove
    const fromOriginal = m.db.storage.from
    m.db.storage.from = (b: string) => ({ ...fromOriginal(b), remove: async (c: string[]) => { ordem.push('objeto'); return remove(c) } })
    const fromDb = m.db.from
    m.db.from = (t: string) => {
      const chain = fromDb(t)
      if (t === 'gestao_locacoes' || t === 'gestao_documentos') {
        const thenOriginal = chain.then
        chain.then = (ok: (v: unknown) => unknown, err?: (e: unknown) => unknown) => {
          const ultima = () => m.consultas.at(-1)!
          return thenOriginal((v: unknown) => { if (ultima().op !== 'select') ordem.push(`${ultima().op}:${t}`); return ok(v) }, err)
        }
      }
      return chain
    }
    await aplicarRetencaoPortal(m.db, AGORA)
    expect(ordem.indexOf('update:gestao_locacoes')).toBeLessThan(ordem.indexOf('delete:gestao_documentos'))
    expect(ordem.lastIndexOf('delete:gestao_documentos')).toBeLessThan(ordem.indexOf('objeto'))
  })

  test('5 anos exatos ainda não; sem encerrada_em, nunca', async () => {
    const exato = locacao('L-2021-0003', { encerradaEm: ANOS_5, cobrancas: [{ id: 'c1', competencia: '2021-10', valor: 1, vencimento: '2021-10-10', segundaVia: { pedidoEm: 'x', pedidoPor: 'y' } }] })
    const semData = locacao('L-2018-0001', { status: 'Encerrada' })
    const docSemData = documento(semData.id)
    const { m } = cenario({ locacoes: [linhaLoc(exato), linhaLoc(semData)], documentos: [docSemData] })
    m.objetos.set(caminho(semData.id, docSemData.id), pdf())
    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(1)
    expect(gravada(m, exato.id).versao).toBe(3)
    expect(gravada(m, semData.id).versao).toBe(3)
    expect(m.tabelas.gestao_documentos!.some((d) => d.id === docSemData.id)).toBe(true)
    expect(m.objetos.has(caminho(semData.id, docSemData.id))).toBe(true)
  })

  test('já expurgada não é relida, regravada nem tem documento mexido', async () => {
    const ja = locacao('L-2019-0001', { encerradaEm: '2019-01-01', expurgadaEm: '2025-11-30' })
    const doc = documento(ja.id)
    const { m } = cenario({ locacoes: [linhaLoc(ja)], documentos: [doc] })
    m.objetos.set(caminho(ja.id, doc.id), pdf())
    await aplicarRetencaoPortal(m.db, AGORA)
    expect(gravada(m, ja.id).versao).toBe(3)
    expect(m.tabelas.gestao_documentos!.some((d) => d.id === doc.id)).toBe(true)
    expect(m.objetos.has(caminho(ja.id, doc.id))).toBe(true)
  })

  test('conflito de versão pula aquela locação sem apagar nada dela, e as outras seguem', async () => {
    const H = locacao('L-2020-0001', { encerradaEm: '2020-01-01' })
    const docH = documento(H.id)
    const { m } = cenario({ locacoes: [linhaLoc(H)], documentos: [docH] })
    m.objetos.set(caminho(H.id, docH.id), pdf())
    // Alguém grava H no painel entre a leitura do cron e a gravação dele.
    const fromDb = m.db.from
    m.db.from = (t: string) => {
      const chain = fromDb(t)
      if (t !== 'gestao_locacoes') return chain
      const update = chain.update
      chain.update = (v: unknown) => {
        gravada(m, H.id).versao = 50
        return update(v)
      }
      return chain
    }
    const r = await aplicarRetencaoPortal(m.db, AGORA)
    expect(r.locacoesExpurgadas).toBe(1)
    expect((gravada(m, H.id).dados as Locacao).expurgadaEm).toBeUndefined()
    expect(m.tabelas.gestao_documentos!.some((d) => d.id === docH.id)).toBe(true)
    expect(m.objetos.has(caminho(H.id, docH.id))).toBe(true)
    expect((gravada(m, E).dados as Locacao).expurgadaEm).toBe('2026-11-30')
  })

  test('erro numa locação (linha que não passa no schema ao gravar) não derruba as outras', async () => {
    const quebrada = locacao('L-2020-0002', { encerradaEm: '2020-01-01', hist: Array.from({ length: 2000 }, () => ({ acao: 'x', quem: 'y', quando: 'z' })) })
    const { m } = cenario({ locacoes: [linhaLoc(quebrada)] })
    const r = await aplicarRetencaoPortal(m.db, AGORA)
    expect(r.locacoesExpurgadas).toBe(1)
    expect((gravada(m, E).dados as Locacao).expurgadaEm).toBe('2026-11-30')
  })

  test(`no máximo ${LOTE_RETENCAO} por execução, e a próxima pega as que sobraram (as expurgadas não voltam ao lote)`, async () => {
    const muitas = Array.from({ length: LOTE_RETENCAO + 1 }, (_, i) => linhaLoc(locacao(`L-2020-${String(i + 1).padStart(4, '0')}`, { encerradaEm: '2020-01-01' })))
    const m = memoriaSupabase({ gestao_locacoes: muitas, gestao_documentos: [], gestao_portal_vinculos: [] })
    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(LOTE_RETENCAO)
    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(1)
    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(0)
  })

  test('cada escrita do expurgo leva o tenant da linha', async () => {
    const { m } = cenario()
    await aplicarRetencaoPortal(m.db, AGORA)
    for (const c of m.consultas.filter((x) => x.op !== 'select')) expect(c.eq, `${c.op} em ${c.table} sem tenant`).toHaveProperty('tenant_id', T)
  })
})

describe('a leitura do portal já corta, antes de o cron rodar', () => {
  // A leitura usa o relógio de verdade; a data de encerramento é que anda junto.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(AGORA)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function ctx() {
    const A = locacao('L-2026-0001', { encerradaEm: DIAS_91, arquivado: true })
    const B = locacao('L-2026-0002', { encerradaEm: DIAS_89 })
    const m = memoriaSupabase({
      gestao_locacoes: [linhaLoc(A), linhaLoc(B)],
      gestao_portal_vinculos: [vinculo(A.id), vinculo(B.id)],
    })
    const c: CtxPortal = { db: m.db, tenant: { id: T, slug: 't', name: 'Imob' } as never, portalUserId: PU, nome: 'Bruno Costa', temGestao: true }
    return c
  }

  test('minhasLocacoes não lista a encerrada há mais de 90 dias, mesmo com o vínculo ainda lá', async () => {
    expect((await minhasLocacoes(ctx())).map((l) => l.id)).toEqual(['L-2026-0002'])
  })

  test('o detalhe (e toda ação, que passa por exigirVinculo) dá o mesmo 404 de locação que não existe', async () => {
    const e = (await exigirVinculo(ctx(), 'L-2026-0001', 'inquilino').then(() => null, (x) => x)) as { statusCode: number; statusMessage: string }
    expect(e.statusCode).toBe(404)
    expect(e.statusMessage).toBe(MSG_LOCACAO_NAO_ENCONTRADA)
    expect((await exigirVinculo(ctx(), 'L-2026-0002', 'inquilino')).item.locacao.id).toBe('L-2026-0002')
  })
})

describe('vistorias no expurgo, pelo mesmo prazo', () => {
  // A política promete apagar o laudo, as fotos de dentro da casa, a contestação, o histórico e os problemas
  // relatados `PORTAL_RETENCAO_ANOS` depois do encerramento. As ameaças:
  //   - a foto de dentro de casa ficar além do prazo porque o expurgo só conhecia os documentos;
  //   - apagar a vistoria de quem ainda está no prazo, ou a da outra imobiliária com o mesmo número de locação;
  //   - perder o caminho dos arquivos: se as linhas saem antes do bucket e o Storage falha, ninguém mais acha
  //     a pasta, e a foto fica para sempre;
  //   - uma locação com o Storage fora do ar travar as outras.
  const VENCIDA = 'L-2021-0001'
  const NO_PRAZO = 'L-2021-0003'
  const OUTRA_VENCIDA = 'L-2020-0005'

  function cenarioVistorias() {
    const tabelas = { gestao_vistorias: [] as Record<string, unknown>[], gestao_vistoria_midias: [] as Record<string, unknown>[], gestao_vistoria_eventos: [] as Record<string, unknown>[], gestao_vistoria_ocorrencias: [] as Record<string, unknown>[] }
    const objetos: string[] = []
    const prefixos = new Map<string, string[]>()
    function comVistoria(locacaoId: string, tenant = T) {
      const entrada = uuid()
      const saida = uuid()
      const oc = uuid()
      tabelas.gestao_vistorias.push(
        { tenant_id: tenant, id: entrada, locacao_id: locacaoId, tipo: 'entrada', estado: 'contestada', laudo: { ambientes: [] } },
        { tenant_id: tenant, id: saida, locacao_id: locacaoId, tipo: 'saida', estado: 'publicada', entrada_id: entrada, laudo: { ambientes: [] } },
      )
      const midia = (vistoriaId: string | null, alvoTipo: string, alvoId: string, pasta: string) => {
        const id = uuid()
        const storage_path = `${pasta}/${id}.jpg`
        tabelas.gestao_vistoria_midias.push({ tenant_id: tenant, id, locacao_id: locacaoId, vistoria_id: vistoriaId, alvo_tipo: alvoTipo, alvo_id: alvoId, storage_path, confirmada: true })
        objetos.push(storage_path)
      }
      midia(entrada, 'item', 'i-1', `${tenant}/${entrada}`)
      midia(entrada, 'contestacao', 'i-1', `${tenant}/${entrada}`)
      midia(saida, 'item', 'i-1', `${tenant}/${saida}`)
      midia(null, 'ocorrencia', oc, `${tenant}/ocorrencias/${oc}`)
      // Envio abandonado: o arquivo subiu e a linha nunca foi confirmada nem existe mais. A pasta da vistoria é
      // apagada inteira, não só o que as linhas apontam.
      objetos.push(`${tenant}/${saida}/${uuid()}.jpg`)
      tabelas.gestao_vistoria_eventos.push(
        { tenant_id: tenant, id: uuid(), vistoria_id: entrada, locacao_id: locacaoId, tipo: 'contestada', dados: { itens: [{ texto: 'O piso já estava riscado.' }] } },
        { tenant_id: tenant, id: uuid(), vistoria_id: null, locacao_id: locacaoId, tipo: 'ocorrencia_registrada', dados: { ocorrenciaId: oc } },
      )
      tabelas.gestao_vistoria_ocorrencias.push({ tenant_id: tenant, id: oc, locacao_id: locacaoId, texto: 'Goteira no banheiro.', portal_user_id: PU })
      prefixos.set(`${tenant}:${locacaoId}`, [`${tenant}/${entrada}/`, `${tenant}/${saida}/`, `${tenant}/ocorrencias/${oc}/`])
    }
    comVistoria(VENCIDA)
    comVistoria(NO_PRAZO)
    comVistoria(OUTRA_VENCIDA)
    // Mesmo número de locação na outra imobiliária, ainda em curso.
    comVistoria(VENCIDA, T2)
    const m = memoriaSupabase({
      gestao_locacoes: [
        linhaLoc(locacao(VENCIDA, { encerradaEm: ANOS_5_E_1_DIA })),
        linhaLoc(locacao(NO_PRAZO, { encerradaEm: ANOS_5 })),
        linhaLoc(locacao(OUTRA_VENCIDA, { encerradaEm: '2020-01-01' })),
        linhaLoc(locacao(VENCIDA), T2),
      ],
      gestao_documentos: [],
      gestao_portal_vinculos: [],
      ...tabelas,
    })
    for (const c of objetos) m.objetos.set(c, new Blob(['jpg']))
    const linhas = (tenant: string, locacaoId: string) =>
      Object.keys(tabelas).flatMap((t) => (m.tabelas[t] ?? []).filter((r) => r.tenant_id === tenant && r.locacao_id === locacaoId).map(() => t))
    const arquivos = (tenant: string, locacaoId: string) => [...m.objetos.keys()].filter((k) => prefixos.get(`${tenant}:${locacaoId}`)!.some((p) => k.startsWith(p)))
    return { m, linhas, arquivos, prefixos }
  }

  test('vencida: vistorias, mídias, eventos e problemas relatados saem, linha e arquivo; no prazo e a da outra imobiliária ficam', async () => {
    const { m, linhas, arquivos } = cenarioVistorias()
    expect(linhas(T, VENCIDA)).toHaveLength(9)
    expect(arquivos(T, VENCIDA)).toHaveLength(5)

    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(2)

    expect(linhas(T, VENCIDA)).toEqual([])
    expect(arquivos(T, VENCIDA)).toEqual([])
    expect(linhas(T, OUTRA_VENCIDA)).toEqual([])
    expect(linhas(T, NO_PRAZO)).toHaveLength(9)
    expect(arquivos(T, NO_PRAZO)).toHaveLength(5)
    expect(linhas(T2, VENCIDA)).toHaveLength(9)
    expect(arquivos(T2, VENCIDA)).toHaveLength(5)
    // O cron roda sem tenant: cada delete nas tabelas de vistoria leva o da linha lida.
    for (const c of m.consultas.filter((x) => x.op === 'delete' && x.table.startsWith('gestao_vistoria'))) {
      expect(c.eq, `delete em ${c.table} sem tenant`).toHaveProperty('tenant_id', T)
    }
  })

  test('o Storage falha numa locação: as linhas dela ficam para a próxima execução achar as pastas, e a outra segue', async () => {
    const { m, linhas, arquivos, prefixos } = cenarioVistorias()
    const daVencida = prefixos.get(`${T}:${VENCIDA}`)!
    const fromOriginal = m.db.storage.from
    let fora = true
    m.db.storage.from = (b: string) => {
      const bucket = fromOriginal(b)
      return {
        ...bucket,
        remove: async (c: string[]) => (fora && c.some((x) => daVencida.some((p) => x.startsWith(p))) ? { data: null, error: new Error('Storage fora do ar') } : bucket.remove(c)),
      }
    }

    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(1)
    expect(linhas(T, VENCIDA)).toHaveLength(9)
    expect(arquivos(T, VENCIDA)).toHaveLength(5)
    expect((m.tabelas.gestao_locacoes!.find((r) => r.id === VENCIDA && r.tenant_id === T)!.dados as Locacao).expurgadaEm).toBeUndefined()
    expect(linhas(T, OUTRA_VENCIDA)).toEqual([])

    fora = false
    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(1)
    expect(linhas(T, VENCIDA)).toEqual([])
    expect(arquivos(T, VENCIDA)).toEqual([])
  })

  test('a migration que abre os eventos ao expurgo usa o mesmo prazo da política', () => {
    // O trigger append-only só deixa apagar evento de locação encerrada há mais de N anos. N mora no SQL e em
    // `PORTAL_RETENCAO_ANOS`: se um mudar sem o outro, ou o expurgo trava (N maior) ou o banco deixa apagar a
    // prova antes do prazo que a política promete (N menor).
    const dir = join(process.cwd(), 'supabase/migrations')
    const arquivo = readdirSync(dir).find((f) => /^0068_.*\.sql$/.test(f))
    expect(arquivo, 'migration 0068 não encontrada').toBeTruthy()
    const sql = readFileSync(join(dir, arquivo!), 'utf8')
    expect(sql).toContain('gestao_vistoria_eventos_append_only')
    const anos = [...sql.matchAll(/interval '(\d+) years'/g)].map((x) => Number(x[1]))
    expect(anos.length).toBeGreaterThan(0)
    expect(new Set(anos)).toEqual(new Set([PORTAL_RETENCAO_ANOS]))
    // E o "hoje" no mesmo fuso de `corteRetencaoPortal`: com outro, o banco e o cron discordam do dia durante as
    // horas de diferença, e a trava do banco fica um dia mais frouxa (ou o expurgo, um dia travado).
    const fusos = [...sql.matchAll(/at time zone '([^']+)'/g)].map((x) => x[1])
    expect(fusos.length).toBeGreaterThan(0)
    expect(new Set(fusos)).toEqual(new Set([FUSO_GESTAO]))
  })
})

describe('guarda suspensa e encerramento presumido (L11)', () => {
  // Duas pontas do mesmo prazo:
  //   - a locação em disputa não pode perder a prova no aniversário de 5 anos: com a guarda suspensa, nem o cron
  //     a escolhe, nem o trigger dos eventos (0070) deixa apagar;
  //   - a proposta que parou antes do contrato não pode ficar para sempre: ninguém a encerra pelo painel, então
  //     o cron presume o fim na última gravação e o prazo conta dali.
  // E as ameaças de cada ponta: a suspensa ocupar o lote e travar a fila; presumir o fim de uma Ativa (o
  // contrato vencido segue por prazo indeterminado) ou de uma proposta mexida há pouco.
  const SUSPENSA = { desde: '2026-10-01', motivo: 'Ação de cobrança de reparos, processo em curso', por: 'Gestora Teste' }
  const parada = (id: string, o: Partial<Locacao> = {}) =>
    locacao(id, { status: 'Aguardando documentação', etapa: 2, concluidas: [true, false, false, false, false, false, false, false], ...o })
  const linha = (m: ReturnType<typeof memoriaSupabase>, id: string) => m.tabelas.gestao_locacoes!.find((r) => r.id === id && r.tenant_id === T)!

  test('vencida com a guarda suspensa: nada sai, nem a locação é regravada; a vizinha vencida segue', async () => {
    const em = locacao('L-2021-0001', { encerradaEm: ANOS_5_E_1_DIA, guardaSuspensa: SUSPENSA })
    const doc = documento(em.id, { categoria: 'financeiro' })
    const vizinha = locacao('L-2021-0002', { encerradaEm: ANOS_5_E_1_DIA })
    const m = memoriaSupabase({ gestao_locacoes: [linhaLoc(em), linhaLoc(vizinha)], gestao_documentos: [doc], gestao_portal_vinculos: [] })
    m.objetos.set(caminho(em.id, doc.id), pdf())
    expect(linha(m, em.id).guarda_suspensa_em).toBe('2026-10-01')
    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(1)
    expect(linha(m, em.id).versao).toBe(3)
    expect(m.tabelas.gestao_documentos!.some((d) => d.id === doc.id)).toBe(true)
    expect(m.objetos.has(caminho(em.id, doc.id))).toBe(true)
    expect((linha(m, vizinha.id).dados as Locacao).expurgadaEm).toBe('2026-11-30')
  })

  test(`${LOTE_RETENCAO} suspensas não ocupam o lote: a vencida de depois é expurgada na mesma execução`, async () => {
    const suspensas = Array.from({ length: LOTE_RETENCAO }, (_, i) =>
      linhaLoc(locacao(`L-2019-${String(i + 1).padStart(4, '0')}`, { encerradaEm: '2019-01-01', guardaSuspensa: SUSPENSA })),
    )
    const livre = locacao('L-2021-0009', { encerradaEm: ANOS_5_E_1_DIA })
    const m = memoriaSupabase({ gestao_locacoes: [...suspensas, linhaLoc(livre)], gestao_documentos: [], gestao_portal_vinculos: [] })
    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(1)
    expect((linha(m, livre.id).dados as Locacao).expurgadaEm).toBe('2026-11-30')
  })

  test('coluna e jsonb divergentes (coluna limpa à mão, jsonb ainda suspenso): o cron confere o modelo e não apaga', async () => {
    const em = locacao('L-2021-0001', { encerradaEm: ANOS_5_E_1_DIA, guardaSuspensa: SUSPENSA })
    const m = memoriaSupabase({ gestao_locacoes: [{ ...linhaLoc(em), guarda_suspensa_em: null }], gestao_documentos: [], gestao_portal_vinculos: [] })
    expect((await aplicarRetencaoPortal(m.db, AGORA)).locacoesExpurgadas).toBe(0)
    expect(linha(m, em.id).versao).toBe(3)
  })

  test('parada antes do contrato há mais de 5 anos: fim presumido na última gravação, e o expurgo vem na mesma execução', async () => {
    const p = parada('L-2020-0001')
    const m = memoriaSupabase({ gestao_locacoes: [{ ...linhaLoc(p), updated_at: '2021-06-15T02:00:00Z' }], gestao_documentos: [], gestao_portal_vinculos: [] })
    const r = await aplicarRetencaoPortal(m.db, AGORA)
    expect(r).toMatchObject({ encerramentosPresumidos: 1, locacoesExpurgadas: 1 })
    const l = linha(m, p.id)
    // 02:00 UTC de 15/06 ainda é 14/06 no painel: a data presumida é a do dia em que a imobiliária viu a última mudança.
    expect(l).toMatchObject({ status: 'Encerrada', encerrada_em: '2021-06-14' })
    const dados = l.dados as Locacao
    expect(dados.expurgadaEm).toBe('2026-11-30')
    expect(dados.hist.map((h) => h.acao)).toContain('Encerramento presumido: sem movimento desde 14/06/2021, antes do contrato')
  })

  test.each([
    ['mexida há menos de 5 anos', parada('L-2022-0001'), '2022-01-01T10:00:00Z'],
    ['Ativa sem movimento (contrato vencido segue por prazo indeterminado)', locacao('L-2018-0001'), '2018-01-01T10:00:00Z'],
    ['parada, mas com a guarda suspensa', parada('L-2018-0002', { guardaSuspensa: SUSPENSA }), '2018-01-01T10:00:00Z'],
  ])('%s: nada é presumido', async (_n, l, updated) => {
    const m = memoriaSupabase({ gestao_locacoes: [{ ...linhaLoc(l), updated_at: updated }], gestao_documentos: [], gestao_portal_vinculos: [] })
    expect((await aplicarRetencaoPortal(m.db, AGORA)).encerramentosPresumidos).toBe(0)
    expect(linha(m, l.id)).toMatchObject({ versao: 3, encerrada_em: null })
  })

  test('a 0070 recria o trigger dos eventos com a guarda suspensa e o mesmo prazo e fuso da política', () => {
    // A 0070 redefine a função da 0068: é ela que vale no banco depois de aplicada. Se perder o prazo, o fuso ou
    // a condição da guarda, a prova de uma locação em disputa pode ser apagada pelo banco.
    const dir = join(process.cwd(), 'supabase/migrations')
    const arquivo = readdirSync(dir).find((f) => /^0070_.*\.sql$/.test(f))
    expect(arquivo, 'migration 0070 não encontrada').toBeTruthy()
    const sql = readFileSync(join(dir, arquivo!), 'utf8').replace(/--.*$/gm, '')
    expect(sql).toMatch(/create or replace function public\.gestao_vistoria_eventos_append_only\(\)/)
    expect(sql).toMatch(/and l\.guarda_suspensa_em is null/)
    expect(new Set([...sql.matchAll(/interval '(\d+) years'/g)].map((x) => Number(x[1])))).toEqual(new Set([PORTAL_RETENCAO_ANOS]))
    expect(new Set([...sql.matchAll(/at time zone '([^']+)'/g)].map((x) => x[1]))).toEqual(new Set([FUSO_GESTAO]))
  })
})

describe('disponivelAtePortal', () => {
  test('é o último dia com acesso: no dia ainda entra, no seguinte não', () => {
    expect(disponivelAtePortal('2026-12-08')).toBe('2027-03-08')
    // 12h UTC = 8h em Campo Grande: o dia no painel é o mesmo do UTC
    expect(acessoPortalEncerrado('2026-12-08', new Date('2027-03-08T12:00:00Z'))).toBe(false)
    expect(acessoPortalEncerrado('2026-12-08', new Date('2027-03-09T12:00:00Z'))).toBe(true)
  })
})

describe('janelaAvisoFimAcesso', () => {
  const dentro = (encerradaEm: string, agora: string) => {
    const j = janelaAvisoFimAcesso(new Date(agora))
    return encerradaEm >= j.de && encerradaEm <= j.ate
  }
  test('16 dias antes do fim: fora', () => expect(dentro('2026-12-08', '2027-02-20T12:00:00Z')).toBe(false))
  test('15 dias antes do fim: dentro', () => expect(dentro('2026-12-08', '2027-02-21T12:00:00Z')).toBe(true))
  test('último dia: dentro', () => expect(dentro('2026-12-08', '2027-03-08T12:00:00Z')).toBe(true))
  test('dia seguinte ao fim: fora', () => expect(dentro('2026-12-08', '2027-03-09T12:00:00Z')).toBe(false))
  test('22h em Campo Grande ainda é o dia anterior', () =>
    // 02h UTC de 21/02 = 22h de 20/02 no painel: 16 dias antes, fora
    expect(dentro('2026-12-08', '2027-02-21T02:00:00Z')).toBe(false))
  test('faixa exata', () => expect(janelaAvisoFimAcesso(new Date('2027-02-21T12:00:00Z'))).toEqual({ de: '2026-11-23', ate: '2026-12-08' }))
})
