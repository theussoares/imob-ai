import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Cobranca, Locacao } from '~~/layers/gestao/domain/types'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import { MSG_LOCACAO_NAO_ENCONTRADA, type CtxPortal } from '~~/server/utils/portal-gestao'
import {
  confirmarComprovante,
  iniciarComprovante,
  pedirSegundaViaPortal,
  urlDoBoleto,
  urlDoComprovante,
  urlDoDocumento,
} from '~~/server/utils/portal-arquivos'
import { contrato, locacaoBase } from '../../layers/gestao/test/domain/fixtures-locacao'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * A ameaça: o portal é público, o servidor lê e grava por service_role (sem RLS) e o Storage é privado. Entre
 * um cliente logado e o boleto, o comprovante ou o documento de outra pessoa só existe o vínculo e as
 * conferências deste arquivo. Cada bloco fecha uma forma de furar isso: papel errado, locação alheia,
 * documento que o painel não liberou, arquivo que não é o que diz ser, gravação em cima de edição do painel,
 * pedido repetido e erro do banco virando texto na tela.
 */

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OUTRO_T = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const PU = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const ID = 'L-2026-0001'
const OUTRA = 'L-2026-0002'
const NOME_ATOR = 'Bruno Lima (Área do Cliente)'

const D_BOLETO = '11111111-1111-4111-8111-111111111111'
const D_CONTRATO = '22222222-2222-4222-8222-222222222222'
const D_INTERNO = '33333333-3333-4333-8333-333333333333'
const D_ALHEIO = '44444444-4444-4444-8444-444444444444'
const D_FINANCEIRO_VISIVEL = '55555555-5555-4555-8555-555555555555'
const D_PENDENTE = '66666666-6666-4666-8666-666666666666'
const D_LIXEIRA = '77777777-7777-4777-8777-777777777777'
const D_OUTRO_TENANT = '88888888-8888-4888-8888-888888888888'
const D_COMPROVANTE = '99999999-9999-4999-8999-999999999999'
const D_BOLETO_ALHEIO = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const D_VISTORIA = 'ffffffff-ffff-4fff-8fff-ffffffffffff'

const PDF = new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3])], { type: 'application/pdf' })
const EXE = new Blob([new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0])])

const boleto = (documentoId: string) => ({ documentoId, nome: 'boleto.pdf', anexadoEm: '01/10/2026 09:00', anexadoPor: 'Paulo' })

const cobrancas = (): Cobranca[] => [
  { id: 'cb-2026-09', competencia: '2026-09', valor: 2500, vencimento: '2026-09-10', pago: { data: '2026-09-09', comprovante: '' }, boleto: boleto(D_BOLETO) },
  { id: 'cb-2026-10', competencia: '2026-10', valor: 2500, vencimento: '2026-10-10', boleto: boleto(D_BOLETO), comprovantesCliente: [{ id: 'cc-1', documentoId: D_COMPROVANTE, nome: 'pix.pdf', valor: 2500, data: '2026-11-20', enviadoEm: '20/11/2026 10:00', enviadoPor: NOME_ATOR, estado: 'recusado', motivo: 'Valor diferente' }] },
  { id: 'cb-2026-11', competencia: '2026-11', valor: 2500, vencimento: '2026-11-10' },
  { id: 'cb-2026-12', competencia: '2026-12', valor: 2500, vencimento: '2026-12-10', boleto: boleto(D_BOLETO) },
]

function locacao(over: Partial<Locacao> = {}): Locacao {
  return { ...locacaoBase(), status: 'Ativa', etapa: 8, contrato: contrato(), cobrancas: cobrancas(), ...over }
}

const linhaLoc = (l: Locacao, tenant = T) => ({ ...toLocacaoRow(l, tenant), versao: 1, updated_at: '2026-11-17T10:00:00Z' })
const vinculo = (papel: string, locacaoId = ID, extra: Record<string, unknown> = {}) => ({
  id: `v-${papel}-${locacaoId}`, tenant_id: T, locacao_id: locacaoId, papel, pessoa_ref: papel === 'inquilino' ? 'locatario' : 'locador', portal_user_id: PU, criado_por: 'u1', created_at: '2026-11-25T10:00:00Z', ...extra,
})
const doc = (id: string, o: Record<string, unknown> = {}) => ({
  id, tenant_id: T, alvo_tipo: 'locacao', alvo_id: ID, requisito: null, nome: `${id.slice(0, 4)}.pdf`, categoria: 'contrato', estado: 'enviado', tamanho: 1234, versao: 1, mime: 'application/pdf',
  storage_path: `${T}/locacao/${ID}/${id}/1`, enviado_por: 'Paulo', apagado_por: null, apagado_em: null, visivel_cliente: true, created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z', ...o,
})

let m: ReturnType<typeof memoriaSupabase>

function montar(opcoes: { vinculos?: ReturnType<typeof vinculo>[]; locacoes?: ReturnType<typeof linhaLoc>[]; docs?: ReturnType<typeof doc>[] } = {}) {
  m = memoriaSupabase({
    gestao_portal_vinculos: opcoes.vinculos ?? [vinculo('inquilino')],
    gestao_locacoes: opcoes.locacoes ?? [linhaLoc(locacao()), linhaLoc(locacao({ id: OUTRA, cobrancas: [{ id: 'cb-2026-10', competencia: '2026-10', valor: 900, vencimento: '2026-10-10', boleto: boleto(D_BOLETO_ALHEIO) }] }))],
    gestao_documentos: opcoes.docs ?? [
      doc(D_BOLETO, { categoria: 'financeiro', visivel_cliente: false }),
      doc(D_CONTRATO),
      doc(D_INTERNO, { visivel_cliente: false }),
      doc(D_ALHEIO, { alvo_id: OUTRA, storage_path: `${T}/locacao/${OUTRA}/${D_ALHEIO}/1` }),
      doc(D_FINANCEIRO_VISIVEL, { categoria: 'financeiro', visivel_cliente: true }),
      doc(D_PENDENTE, { estado: 'pendente', versao: 0, storage_path: null }),
      doc(D_LIXEIRA, { apagado_em: '2026-11-21T10:00:00Z', apagado_por: 'Paulo' }),
      doc(D_OUTRO_TENANT, { tenant_id: OUTRO_T, storage_path: `${OUTRO_T}/locacao/${ID}/${D_OUTRO_TENANT}/1` }),
      doc(D_COMPROVANTE, { categoria: 'financeiro', visivel_cliente: false, enviado_por: NOME_ATOR }),
      doc(D_BOLETO_ALHEIO, { alvo_id: OUTRA, categoria: 'financeiro', visivel_cliente: false, storage_path: `${T}/locacao/${OUTRA}/${D_BOLETO_ALHEIO}/1` }),
    ],
    gestao_settings: [],
    gestao_eventos: [],
  })
}

const ctx = (over: Partial<CtxPortal> = {}): CtxPortal => ({ db: m.db, tenant: { id: T, slug: 't', name: 'Imob' } as never, portalUserId: PU, nome: 'Bruno Lima', temGestao: true, ...over })

const erro = async (p: Promise<unknown>) => ((await p.then(() => null, (e) => e)) as { statusCode?: number; statusMessage?: string; message?: string } | null)
const linhaDaLocacao = (id = ID) => m.tabelas.gestao_locacoes!.find((r) => r.id === id)!
const dadosDa = (id = ID) => linhaDaLocacao(id).dados as Locacao
const escritasNaLocacao = () => m.consultas.filter((c) => c.table === 'gestao_locacoes' && c.op === 'update')
const urlsEmitidas = () => m.eventosStorage.filter((e) => e.op === 'upload-url' || e.op === 'signed-url')

/** Cadeia do PostgREST que sempre responde com erro, no formato do `message` que o PostgREST manda. */
const cadeiaComErro = (message: string): unknown => {
  const c: Record<string, unknown> = new Proxy({}, {
    get: (_, p) => (p === 'then' ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message } }).then(ok) : () => c),
  })
  return c
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-26T15:00:00Z'))
  montar()
})
afterEach(() => vi.useRealTimers())

describe('papel e locação: o que não é do inquilino desta locação é o mesmo 404', () => {
  const pedidos: [string, (c: CtxPortal, id?: string) => Promise<unknown>][] = [
    ['boleto', (c, id = ID) => urlDoBoleto(c, id, 'cb-2026-10')],
    ['baixar comprovante', (c, id = ID) => urlDoComprovante(c, id, 'cb-2026-10', 'cc-1')],
    ['iniciar comprovante', (c, id = ID) => iniciarComprovante(c, id, { cobrancaId: 'cb-2026-10', nome: 'pix.pdf', tamanho: 8, mime: 'application/pdf' })],
    ['confirmar comprovante', (c, id = ID) => confirmarComprovante(c, id, { cobrancaId: 'cb-2026-10', documentoId: D_PENDENTE, valor: 2500, data: '2026-11-25' })],
    ['segunda via', (c, id = ID) => pedirSegundaViaPortal(c, id, 'cb-2026-10')],
  ]

  test.each(pedidos)('proprietário e fiador pedindo %s', async (_n, pedir) => {
    for (const papel of ['proprietario', 'fiador']) {
      montar({ vinculos: [vinculo(papel)] })
      expect(await erro(pedir(ctx())), papel).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
      expect(urlsEmitidas(), papel).toEqual([])
      expect(escritasNaLocacao(), papel).toEqual([])
    }
  })

  test.each(pedidos)('inquilino de OUTRA locação pedindo %s (download cruzado)', async (_n, pedir) => {
    // O cliente tem vínculo com L-2026-0001; a L-2026-0002 existe e tem boleto e cobrança de mesmo id.
    expect(await erro(pedir(ctx(), OUTRA))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(urlsEmitidas()).toEqual([])
    expect(escritasNaLocacao()).toEqual([])
  })

  test('o documento do boleto sai da cobrança gravada: boleto apontando para arquivo de outra locação é 404', async () => {
    const l = locacao()
    l.cobrancas = l.cobrancas.map((c) => (c.id === 'cb-2026-10' ? { ...c, boleto: boleto(D_BOLETO_ALHEIO) } : c))
    montar({ locacoes: [linhaLoc(l)] })
    expect(await erro(urlDoBoleto(ctx(), ID, 'cb-2026-10'))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(urlsEmitidas()).toEqual([])
  })

  test('tenant sem a feature gestao: 404 sem query', async () => {
    expect(await erro(urlDoBoleto(ctx({ temGestao: false }), ID, 'cb-2026-10'))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(m.consultas).toEqual([])
  })

  test.each([[undefined], [null], [''], ['cb-2026-13'], ['cb-2026-1'], ['../x'], [`cb-2026-10' or 1=1`], [42], [{ toString: () => 'cb-2026-10' }]])('cobrancaId malformado %j: 404 e nenhuma query', async (cobrancaId) => {
    for (const pedir of [
      () => urlDoBoleto(ctx(), ID, cobrancaId),
      () => urlDoComprovante(ctx(), ID, cobrancaId, 'cc-1'),
      () => iniciarComprovante(ctx(), ID, { cobrancaId, nome: 'pix.pdf', tamanho: 8, mime: 'application/pdf' }),
      () => confirmarComprovante(ctx(), ID, { cobrancaId, documentoId: D_PENDENTE, valor: 1, data: '2026-11-25' }),
      () => pedirSegundaViaPortal(ctx(), ID, cobrancaId),
    ]) {
      expect(await erro(pedir())).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    }
    expect(m.consultas).toEqual([])
  })

  test.each([[undefined], [''], ['cc-'], ['cc-1; drop'], ['1'], [['cc-1']]])('comprovanteId malformado %j: 404 e nenhuma query', async (comprovanteId) => {
    expect(await erro(urlDoComprovante(ctx(), ID, 'cb-2026-10', comprovanteId))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(m.consultas).toEqual([])
  })

  test('cobrança que não existe na locação do cliente: 404', async () => {
    expect(await erro(urlDoBoleto(ctx(), ID, 'cb-2030-01'))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(await erro(pedirSegundaViaPortal(ctx(), ID, 'cb-2030-01'))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  })
})

describe('boleto e comprovante baixados', () => {
  test('boleto: URL assinada de 60 s, com o nome do arquivo, do caminho gravado na linha', async () => {
    const r = await urlDoBoleto(ctx(), ID, 'cb-2026-10')
    expect(r.url).toContain(`${T}/locacao/${ID}/${D_BOLETO}/1`)
    expect(Object.keys(r)).toEqual(['url'])
    expect(m.eventosStorage.find((e) => e.op === 'signed-url')).toMatchObject({ extra: { segundos: 60, opcoes: { download: expect.any(String) } } })
  })

  test('cobrança sem boleto: 404', async () => {
    expect(await erro(urlDoBoleto(ctx(), ID, 'cb-2026-11'))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  })

  test('comprovante: o documentoId sai do comprovante gravado, nunca do corpo', async () => {
    const r = await urlDoComprovante(ctx(), ID, 'cb-2026-10', 'cc-1')
    expect(r.url).toContain(`/${D_COMPROVANTE}/1`)
  })

  test('comprovante que não existe na cobrança: 404', async () => {
    expect(await erro(urlDoComprovante(ctx(), ID, 'cb-2026-10', 'cc-9'))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(await erro(urlDoComprovante(ctx(), ID, 'cb-2026-11', 'cc-1'))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  })

  test('caminho gravado fora da pasta do tenant não vira URL', async () => {
    m.tabelas.gestao_documentos!.find((d) => d.id === D_BOLETO)!.storage_path = `${OUTRO_T}/locacao/${ID}/${D_BOLETO}/1`
    expect(await erro(urlDoBoleto(ctx(), ID, 'cb-2026-10'))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(urlsEmitidas()).toEqual([])
  })
})

describe('documentos liberados pelo painel', () => {
  test.each(['inquilino', 'proprietario', 'fiador'])('visível, da locação, confirmado e fora da lixeira: URL para o papel %s', async (papel) => {
    montar({ vinculos: [vinculo(papel)] })
    const r = await urlDoDocumento(ctx(), ID, papel, D_CONTRATO)
    expect(r.url).toContain(`${T}/locacao/${ID}/${D_CONTRATO}/1`)
    expect(m.eventosStorage.find((e) => e.op === 'signed-url')).toMatchObject({ extra: { segundos: 60 } })
  })

  test.each([
    ['visivel_cliente = false', D_INTERNO],
    ['de outra locação do mesmo tenant', D_ALHEIO],
    ['financeiro, mesmo marcado visível (chega pela cobrança)', D_FINANCEIRO_VISIVEL],
    ['ainda pendente de confirmação', D_PENDENTE],
    ['na lixeira', D_LIXEIRA],
    ['de outro tenant', D_OUTRO_TENANT],
    ['que não existe', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'],
  ])('%s: 404 igual e nenhuma URL', async (_n, docId) => {
    expect(await erro(urlDoDocumento(ctx(), ID, 'inquilino', docId))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(urlsEmitidas()).toEqual([])
  })

  test.each([[undefined], [''], ['abc'], ['../x'], [`${D_CONTRATO}' or 1=1`], [42]])('docId malformado %j: 404 e nenhuma query', async (docId) => {
    expect(await erro(urlDoDocumento(ctx(), ID, 'inquilino', docId))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(m.consultas).toEqual([])
  })

  test('papel que o cliente não tem nesta locação: 404', async () => {
    expect(await erro(urlDoDocumento(ctx(), ID, 'proprietario', D_CONTRATO))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(await erro(urlDoDocumento(ctx(), ID, 'admin', D_CONTRATO))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  })
})

describe('laudo de vistoria: liberado pelo painel, mas nunca ao fiador', () => {
  /*
   * A política promete que o fiador não vê a vistoria, e o laudo nasce visível (`visivelPorPadrao`). A lista
   * do fiador já não traz o laudo, mas o id é uuid de uma tabela que outros papéis leem: quem o tem (a mesma
   * pessoa inquilina noutra locação, um link reaproveitado) pediria o download direto. Por isso o 404 tem de
   * vir também daqui, com a mesma frase de documento inexistente, para o fiador não saber que o laudo existe.
   */
  const comLaudo = (papel: string) => montar({ vinculos: [vinculo(papel)], docs: [doc(D_CONTRATO), doc(D_VISTORIA, { categoria: 'vistoria' })] })

  test('fiador: 404 igual ao de documento inexistente, sem URL e sem registro de download', async () => {
    comLaudo('fiador')
    expect(await erro(urlDoDocumento(ctx(), ID, 'fiador', D_VISTORIA))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(urlsEmitidas()).toEqual([])
    expect(m.tabelas.gestao_eventos).toEqual([])
  })

  test('fiador continua baixando o documento visível de outra categoria', async () => {
    comLaudo('fiador')
    expect((await urlDoDocumento(ctx(), ID, 'fiador', D_CONTRATO)).url).toContain(D_CONTRATO)
  })

  test.each(['inquilino', 'proprietario'])('%s continua baixando o laudo', async (papel) => {
    comLaudo(papel)
    expect((await urlDoDocumento(ctx(), ID, papel, D_VISTORIA)).url).toContain(`${T}/locacao/${ID}/${D_VISTORIA}/1`)
  })
})

describe('iniciarComprovante: recusa ANTES de emitir URL de upload', () => {
  const corpo = (o: Record<string, unknown> = {}) => ({ cobrancaId: 'cb-2026-10', nome: 'pix.pdf', tamanho: 8, mime: 'application/pdf', ...o })
  const docsAntes = () => m.tabelas.gestao_documentos!.length

  test.each([
    ['cobrança paga', 'cb-2026-09', {}],
    ['arquivo .exe', 'cb-2026-10', { nome: 'virus.exe', mime: 'application/x-msdownload' }],
    ['arquivo de 16 MB', 'cb-2026-10', { tamanho: 16 * 1024 * 1024 }],
    ['tipo que não bate com o nome', 'cb-2026-10', { mime: 'image/png' }],
  ])('%s: 422, sem URL e sem documento pendente', async (_n, cobrancaId, extra) => {
    const antes = docsAntes()
    const e = await erro(iniciarComprovante(ctx(), ID, corpo({ cobrancaId, ...extra })))
    expect(e?.statusCode).toBe(422)
    expect(urlsEmitidas()).toEqual([])
    expect(docsAntes()).toBe(antes)
  })

  test('locação encerrada: 422, sem URL', async () => {
    montar({ locacoes: [linhaLoc(locacao({ status: 'Encerrada' }))] })
    expect(await erro(iniciarComprovante(ctx(), ID, corpo()))).toMatchObject({ statusCode: 422 })
    expect(urlsEmitidas()).toEqual([])
  })

  test('já há comprovante em conferência na cobrança: 422, sem URL', async () => {
    const l = locacao()
    l.cobrancas = l.cobrancas.map((c) => (c.id === 'cb-2026-10' ? { ...c, comprovantesCliente: [{ ...c.comprovantesCliente![0]!, estado: 'pendente' as const, motivo: undefined }] } : c))
    montar({ locacoes: [linhaLoc(l)] })
    expect(await erro(iniciarComprovante(ctx(), ID, corpo()))).toMatchObject({ statusCode: 422 })
    expect(urlsEmitidas()).toEqual([])
  })

  test('cobrança aberta: documento financeiro pendente da locação, caminho do servidor, autor da sessão', async () => {
    const r = await iniciarComprovante(ctx(), ID, corpo({ tenantId: OUTRO_T, caminho: '../x', alvo: `locacao:${OUTRA}`, enviadoPor: 'Paulo' }))
    expect(Object.keys(r).sort()).toEqual(['documentoId', 'token', 'uploadUrl'])
    const linha = m.tabelas.gestao_documentos!.find((d) => d.id === r.documentoId)!
    expect(linha).toMatchObject({ tenant_id: T, alvo_tipo: 'locacao', alvo_id: ID, categoria: 'financeiro', estado: 'pendente', visivel_cliente: false, enviado_por: NOME_ATOR, nome: 'pix.pdf' })
    expect(m.eventosStorage.find((e) => e.op === 'upload-url')?.caminho).toBe(`${T}/locacao/${ID}/${r.documentoId}/1`)
  })
})

describe('confirmarComprovante', () => {
  /** Passo 1 inteiro e o objeto no bucket: devolve o id do documento pendente. */
  async function subir(blob: Blob, extra: Record<string, unknown> = {}) {
    const ini = await iniciarComprovante(ctx(), ID, { cobrancaId: 'cb-2026-10', nome: 'pix.pdf', tamanho: 8, mime: 'application/pdf', ...extra })
    m.objetos.set(`${T}/locacao/${ID}/${ini.documentoId}/1`, blob)
    return ini.documentoId
  }
  const dados = (documentoId: string, o: Record<string, unknown> = {}) => ({ cobrancaId: 'cb-2026-10', documentoId, valor: 2500, data: '2026-11-25', ...o })

  test('bytes de .exe: 422, objeto removido do bucket e linha pendente descartada', async () => {
    const id = await subir(EXE)
    const e = await erro(confirmarComprovante(ctx(), ID, dados(id)))
    expect(e).toMatchObject({ statusCode: 422 })
    expect(m.objetos.has(`${T}/locacao/${ID}/${id}/1`)).toBe(false)
    expect(m.eventosStorage.some((x) => x.op === 'remove')).toBe(true)
    expect(m.tabelas.gestao_documentos!.some((d) => d.id === id)).toBe(false)
    expect(dadosDa().cobrancas.find((c) => c.id === 'cb-2026-10')!.comprovantesCliente).toHaveLength(1)
    expect(escritasNaLocacao()).toEqual([])
  })

  test('PDF válido: comprovante pendente gravado, documento confirmado, histórico e evento com o autor do cliente', async () => {
    const id = await subir(PDF)
    const r = await confirmarComprovante(ctx(), ID, dados(id))

    const gravada = dadosDa().cobrancas.find((c) => c.id === 'cb-2026-10')!.comprovantesCliente!
    expect(gravada).toHaveLength(2)
    expect(gravada[1]).toMatchObject({ id: 'cc-2', documentoId: id, nome: 'pix.pdf', valor: 2500, data: '2026-11-25', estado: 'pendente', enviadoPor: NOME_ATOR })
    expect(dadosDa().hist[0]).toMatchObject({ quem: NOME_ATOR, acao: 'Enviou o comprovante de 2026-10' })
    expect(linhaDaLocacao().versao).toBe(2)

    expect(m.tabelas.gestao_documentos!.find((d) => d.id === id)).toMatchObject({ estado: 'enviado', versao: 1, mime: 'application/pdf', storage_path: `${T}/locacao/${ID}/${id}/1` })
    expect(m.tabelas.gestao_eventos!.filter((e) => e.acao === 'enviarComprovanteCliente')).toEqual([expect.objectContaining({ tenant_id: T, ator_user_id: PU, ator_nome: NOME_ATOR, acao: 'enviarComprovanteCliente', alvo_tipo: 'locacao', alvo_id: ID })])

    // Devolve o recorte do inquilino: o comprovante novo aparece, o dado interno não.
    expect(r.papel).toBe('inquilino')
    const c = r.cobrancas.find((x) => x.id === 'cb-2026-10')!
    expect(c.comprovantes.map((x) => x.estado)).toEqual(['recusado', 'pendente'])
    expect(JSON.stringify(r)).not.toMatch(/documentoId|enviadoPor|storage|"quem"|cpf|tenant/i)
  })

  test('valor ou data inválidos: 422 e o envio fica de pé para tentar de novo (nada confirmado, nada removido)', async () => {
    const id = await subir(PDF)
    for (const ruim of [{ valor: 0 }, { valor: '2500' }, { data: '2027-01-01' }, { data: 'ontem' }]) {
      expect(await erro(confirmarComprovante(ctx(), ID, dados(id, ruim))), JSON.stringify(ruim)).toMatchObject({ statusCode: 422 })
    }
    expect(m.objetos.has(`${T}/locacao/${ID}/${id}/1`)).toBe(true)
    expect(m.tabelas.gestao_documentos!.find((d) => d.id === id)).toMatchObject({ estado: 'pendente', versao: 0 })
    expect(escritasNaLocacao()).toEqual([])
    expect((await confirmarComprovante(ctx(), ID, dados(id))).papel).toBe('inquilino')
  })

  test.each([
    ['documento de outra locação', () => ({ id: D_ALHEIO })],
    ['documento já confirmado (o boleto)', () => ({ id: D_BOLETO })],
    ['documento não financeiro', () => ({ id: D_CONTRATO })],
    ['id que não existe', () => ({ id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' })],
    ['id malformado', () => ({ id: '../x' })],
  ])('%s: 404 e nada é gravado', async (_n, qual) => {
    expect(await erro(confirmarComprovante(ctx(), ID, dados(qual().id)))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(escritasNaLocacao()).toEqual([])
  })

  test('pendente criado por OUTRA pessoa (o painel subindo um boleto) não é anexável pelo cliente', async () => {
    const id = await subir(PDF)
    m.tabelas.gestao_documentos!.find((d) => d.id === id)!.enviado_por = 'Paulo'
    expect(await erro(confirmarComprovante(ctx(), ID, dados(id)))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(m.tabelas.gestao_documentos!.find((d) => d.id === id)).toMatchObject({ estado: 'pendente' })
  })

  test('o arquivo não chegou ao bucket: 422 sem texto do Storage', async () => {
    const ini = await iniciarComprovante(ctx(), ID, { cobrancaId: 'cb-2026-10', nome: 'pix.pdf', tamanho: 8, mime: 'application/pdf' })
    const e = await erro(confirmarComprovante(ctx(), ID, dados(ini.documentoId)))
    expect(e?.statusCode).toBe(422)
    expect(JSON.stringify(e)).not.toMatch(/Object not found/)
  })

  test('toda leitura e escrita por service_role leva o tenant_id no where', async () => {
    await confirmarComprovante(ctx(), ID, dados(await subir(PDF)))
    expect(m.consultas.length).toBeGreaterThan(5)
    for (const c of m.consultas.filter((x) => x.op !== 'insert')) expect(c.eq.tenant_id, `${c.table} ${c.op}`).toBe(T)
  })

  describe('gravação com versão defasada', () => {
    /** O painel edita a locação (obs + versão) no instante em que o cliente vai gravar: vale para as `quantas` primeiras gravações. */
    function painelEditaNoMeio(quantas: number) {
      const de = m.db.from
      let feitas = 0
      m.db.from = (tabela: string) => {
        const cadeia = de(tabela)
        if (tabela !== 'gestao_locacoes') return cadeia
        const update = cadeia.update
        cadeia.update = (v: unknown) => {
          if (feitas < quantas) {
            feitas++
            const linha = linhaDaLocacao()
            linha.dados = { ...(linha.dados as object), obs: `edição do painel ${feitas}` }
            linha.versao = (linha.versao as number) + 1
          }
          return update(v)
        }
        return cadeia
      }
    }

    test('conflito na primeira gravação, sucesso na segunda: um só comprovante e a edição do painel preservada', async () => {
      const id = await subir(PDF)
      painelEditaNoMeio(1)
      await confirmarComprovante(ctx(), ID, dados(id))

      const l = dadosDa()
      expect(l.cobrancas.find((c) => c.id === 'cb-2026-10')!.comprovantesCliente!.filter((x) => x.estado === 'pendente')).toHaveLength(1)
      expect(l.cobrancas.find((c) => c.id === 'cb-2026-10')!.comprovantesCliente).toHaveLength(2)
      expect(l.obs).toBe('edição do painel 1')
      expect(linhaDaLocacao().versao).toBe(3)
      expect(escritasNaLocacao()).toHaveLength(2)
      // O arquivo foi confirmado uma vez só: a nova tentativa não repete o passo do documento.
      expect(m.consultas.filter((c) => c.table === 'gestao_documentos' && c.op === 'update')).toHaveLength(1)
    })

    test('a releitura vale: se o painel quitou a cobrança no meio, o cliente recebe 422 em vez de comprovante em cobrança paga', async () => {
      const id = await subir(PDF)
      const de = m.db.from
      m.db.from = (tabela: string) => {
        const cadeia = de(tabela)
        if (tabela !== 'gestao_locacoes') return cadeia
        const update = cadeia.update
        cadeia.update = (v: unknown) => {
          const linha = linhaDaLocacao()
          const l = linha.dados as Locacao
          linha.dados = { ...l, cobrancas: l.cobrancas.map((c) => (c.id === 'cb-2026-10' ? { ...c, pago: { data: '2026-11-25', comprovante: '' } } : c)) }
          linha.versao = (linha.versao as number) + 1
          return update(v)
        }
        return cadeia
      }
      expect(await erro(confirmarComprovante(ctx(), ID, dados(id)))).toMatchObject({ statusCode: 422, statusMessage: 'Esta cobrança já está paga.' })
    })

    test('3 conflitos seguidos: 409 com a frase combinada, sem texto do banco', async () => {
      const id = await subir(PDF)
      painelEditaNoMeio(99)
      const e = await erro(confirmarComprovante(ctx(), ID, dados(id)))
      expect(e).toMatchObject({ statusCode: 409, statusMessage: 'Não foi possível registrar agora. Tente de novo.' })
      expect(escritasNaLocacao()).toHaveLength(3)
      expect(dadosDa().cobrancas.find((c) => c.id === 'cb-2026-10')!.comprovantesCliente).toHaveLength(1)
      // O arquivo já tinha sido confirmado: sem compensação sobrava um financeiro `enviado` que o painel listaria.
      expect(m.tabelas.gestao_documentos!.some((d) => d.id === id)).toBe(false)
      expect(m.objetos.has(`${T}/locacao/${ID}/${id}/1`)).toBe(false)
    })

    test('cobrança quitada no meio (422 do domínio depois de confirmar o arquivo): linha e objeto também saem', async () => {
      const id = await subir(PDF)
      const de = m.db.from
      m.db.from = (tabela: string) => {
        const cadeia = de(tabela)
        if (tabela !== 'gestao_locacoes') return cadeia
        const update = cadeia.update
        cadeia.update = (v: unknown) => {
          const linha = linhaDaLocacao()
          const l = linha.dados as Locacao
          linha.dados = { ...l, cobrancas: l.cobrancas.map((c) => (c.id === 'cb-2026-10' ? { ...c, pago: { data: '2026-11-25', comprovante: '' } } : c)) }
          linha.versao = (linha.versao as number) + 1
          return update(v)
        }
        return cadeia
      }
      expect(await erro(confirmarComprovante(ctx(), ID, dados(id)))).toMatchObject({ statusCode: 422 })
      expect(m.tabelas.gestao_documentos!.some((d) => d.id === id)).toBe(false)
      expect(m.objetos.has(`${T}/locacao/${ID}/${id}/1`)).toBe(false)
    })

    test('erro do banco ao gravar a locação: 500 genérico e o documento confirmado é desfeito', async () => {
      const id = await subir(PDF)
      const de = m.db.from
      m.db.from = (t: string) => {
        const cadeia = de(t) as Record<string, (...a: unknown[]) => unknown>
        if (t !== 'gestao_locacoes') return cadeia
        const update = cadeia.update!
        cadeia.update = (v: unknown) => {
          update(v)
          const c: Record<string, unknown> = new Proxy({}, { get: (_, p) => (p === 'then' ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'duplicate key gestao_locacoes' } }).then(ok) : () => c) })
          return c
        }
        return cadeia
      }
      const e = await erro(confirmarComprovante(ctx(), ID, dados(id)))
      expect(e?.statusCode).toBe(500)
      expect(JSON.stringify(e)).not.toMatch(/duplicate|gestao_locacoes/)
      expect(m.tabelas.gestao_documentos!.some((d) => d.id === id)).toBe(false)
    })

    test('a compensação não apaga o que o painel já conferiu', async () => {
      const id = await subir(PDF)
      painelEditaNoMeio(99)
      // Documento já conferido por outra pessoa antes da falha: `descartarEnviado` só mexe em `enviado` v1 do próprio autor.
      const linha = m.tabelas.gestao_documentos!.find((d) => d.id === id)!
      const confirmar = m.db.from
      m.db.from = (t: string) => {
        const c = confirmar(t)
        if (t !== 'gestao_locacoes') return c
        const up = c.update
        c.update = (v: unknown) => { linha.estado = 'conferido'; return up(v) }
        return c
      }
      await erro(confirmarComprovante(ctx(), ID, dados(id)))
      expect(m.tabelas.gestao_documentos!.some((d) => d.id === id)).toBe(true)
      // A linha não saiu, então o objeto fica: nunca um documento visível ao painel sem arquivo.
      expect(m.objetos.has(`${T}/locacao/${ID}/${id}/1`)).toBe(true)
    })
  })
})

describe('pedirSegundaViaPortal', () => {
  test('duas vezes: uma escrita só e o mesmo pedidoEm', async () => {
    const a = await pedirSegundaViaPortal(ctx(), ID, 'cb-2026-10')
    // O fuso é o do painel (não o UTC do servidor): o teste confere o dia e que a hora vem do relógio, não o deslocamento.
    expect(a.pedidoEm).toMatch(/^26\/11\/2026 \d{2}:\d{2}$/)
    expect(escritasNaLocacao()).toHaveLength(1)

    vi.setSystemTime(new Date('2026-11-26T18:30:00Z'))
    const b = await pedirSegundaViaPortal(ctx(), ID, 'cb-2026-10')
    expect(b).toEqual(a)
    expect(escritasNaLocacao()).toHaveLength(1)
    expect(dadosDa().hist.filter((h) => h.acao.startsWith('Pediu a segunda via'))).toHaveLength(1)
    expect(m.tabelas.gestao_eventos).toHaveLength(1)
    expect(m.tabelas.gestao_eventos![0]).toMatchObject({ ator_nome: NOME_ATOR, acao: 'pedirSegundaVia', alvo_id: ID, tenant_id: T })
    expect(dadosDa().cobrancas.find((c) => c.id === 'cb-2026-10')!.segundaVia).toEqual({ pedidoEm: a.pedidoEm, pedidoPor: NOME_ATOR })
  })

  test.each([
    ['cobrança paga', 'cb-2026-09'],
    ['sem boleto', 'cb-2026-11'],
    ['boleto que ainda não venceu', 'cb-2026-12'],
  ])('%s: 422 e nenhuma escrita', async (_n, cobrancaId) => {
    expect(await erro(pedirSegundaViaPortal(ctx(), ID, cobrancaId))).toMatchObject({ statusCode: 422 })
    expect(escritasNaLocacao()).toEqual([])
  })

  test('o pedido não carrega CPF, telefone nem e-mail', async () => {
    await pedirSegundaViaPortal(ctx(), ID, 'cb-2026-10')
    const gravado = JSON.stringify([dadosDa().hist[0], dadosDa().cobrancas.find((c) => c.id === 'cb-2026-10')!.segundaVia, m.tabelas.gestao_eventos])
    expect(gravado).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}|\(\d{2}\) \d{4,5}-\d{4}|@/)
  })

  test('conflito de versão: relê e grava em cima da edição do painel', async () => {
    const de = m.db.from
    let uma = false
    m.db.from = (tabela: string) => {
      const cadeia = de(tabela)
      if (tabela !== 'gestao_locacoes') return cadeia
      const update = cadeia.update
      cadeia.update = (v: unknown) => {
        if (!uma) {
          uma = true
          linhaDaLocacao().dados = { ...(linhaDaLocacao().dados as object), obs: 'painel' }
          linhaDaLocacao().versao = 2
        }
        return update(v)
      }
      return cadeia
    }
    await pedirSegundaViaPortal(ctx(), ID, 'cb-2026-10')
    expect(dadosDa().obs).toBe('painel')
    expect(dadosDa().cobrancas.find((c) => c.id === 'cb-2026-10')!.segundaVia).toBeTruthy()
    expect(escritasNaLocacao()).toHaveLength(2)
  })
})

describe('iniciarComprovante: um envio em andamento por cliente e locação', () => {
  const inicia = () => iniciarComprovante(ctx(), ID, { cobrancaId: 'cb-2026-10', nome: 'pix.pdf', tamanho: 8, mime: 'application/pdf' })
  const meus = () => m.tabelas.gestao_documentos!.filter((d) => d.estado === 'pendente' && d.enviado_por === NOME_ATOR)

  test('iniciar de novo descarta o pendente anterior, linha e objeto', async () => {
    const a = await inicia()
    const caminhoA = `${T}/locacao/${ID}/${a.documentoId}/1`
    m.objetos.set(caminhoA, PDF)
    const b = await inicia()
    expect(meus().map((d) => d.id)).toEqual([b.documentoId])
    expect(m.objetos.has(caminhoA)).toBe(false)
  })

  test('em laço fica sempre um só', async () => {
    for (let i = 0; i < 6; i++) await inicia()
    expect(meus()).toHaveLength(1)
  })

  test('não toca no pendente de outro autor (o painel subindo um boleto) nem no confirmado', async () => {
    await inicia()
    await inicia()
    const ids = m.tabelas.gestao_documentos!.map((d) => d.id)
    expect(ids).toEqual(expect.arrayContaining([D_PENDENTE, D_BOLETO, D_COMPROVANTE]))
  })

  const agoraNosEventos = () => { for (const e of m.tabelas.gestao_eventos!) e.quando = new Date().toISOString() }

  test('limite por janela: 5 inícios sem subir nada passam, o 6º recebe 429 sem URL nem linha nova', async () => {
    for (let i = 0; i < 5; i++) { await inicia(); agoraNosEventos() }
    const urls = m.eventosStorage.filter((e) => e.op === 'upload-url').length
    const linhas = m.tabelas.gestao_documentos!.length
    const e = await erro(inicia())
    expect(e).toMatchObject({ statusCode: 429, statusMessage: expect.stringMatching(/envios/i) })
    expect(m.eventosStorage.filter((x) => x.op === 'upload-url')).toHaveLength(urls)
    expect(m.tabelas.gestao_documentos!).toHaveLength(linhas)
    expect(m.tabelas.gestao_eventos!.filter((x) => x.acao === 'iniciarComprovante')).toHaveLength(5)
  })

  test('o limite expira com a janela e não conta outra locação nem outro cliente', async () => {
    for (let i = 0; i < 5; i++) { await inicia(); agoraNosEventos() }
    vi.setSystemTime(new Date('2026-11-26T15:11:00Z'))
    expect((await inicia()).documentoId).toBeTruthy()
    const outros = m.tabelas.gestao_eventos!
    for (let i = 0; i < 9; i++) outros.push({ id: `o${i}`, tenant_id: T, ator_user_id: PU, ator_nome: NOME_ATOR, acao: 'iniciarComprovante', alvo_tipo: 'locacao', alvo_id: OUTRA, quando: new Date().toISOString() })
    for (let i = 0; i < 9; i++) outros.push({ id: `p${i}`, tenant_id: T, ator_user_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', ator_nome: 'Outro', acao: 'iniciarComprovante', alvo_tipo: 'locacao', alvo_id: ID, quando: new Date().toISOString() })
    expect((await inicia()).documentoId).toBeTruthy()
  })

  test('descarte: a linha sai antes do objeto (o objeto do envio anterior some junto)', async () => {
    const a = await inicia()
    const caminhoA = `${T}/locacao/${ID}/${a.documentoId}/1`
    m.objetos.set(caminhoA, PDF)
    await inicia()
    expect(m.objetos.has(caminhoA)).toBe(false)
    const ordem = m.eventosStorage.filter((e) => e.op === 'remove').map((e) => e.caminho)
    expect(ordem).toEqual([caminhoA])
  })

  test('recusado pela regra (cobrança paga) não descarta o envio em andamento', async () => {
    const a = await inicia()
    await erro(iniciarComprovante(ctx(), ID, { cobrancaId: 'cb-2026-09', nome: 'pix.pdf', tamanho: 8, mime: 'application/pdf' }))
    expect(meus().map((d) => d.id)).toEqual([a.documentoId])
  })
})

describe('download: trilha em gestao_eventos e limite por minuto', () => {
  const eventos = () => m.tabelas.gestao_eventos!
  const baixarTudo = async () => {
    await urlDoBoleto(ctx(), ID, 'cb-2026-10')
    await urlDoDocumento(ctx(), ID, 'inquilino', D_CONTRATO)
    await urlDoComprovante(ctx(), ID, 'cb-2026-10', 'cc-1')
  }

  test('cada download bem-sucedido grava o evento com a ação certa e o id do documento', async () => {
    await baixarTudo()
    expect(eventos().map((e) => [e.acao, e.alvo_tipo, e.alvo_id])).toEqual([
      ['baixarBoleto', 'documento', D_BOLETO],
      ['baixarDocumento', 'documento', D_CONTRATO],
      ['baixarComprovante', 'documento', D_COMPROVANTE],
    ])
    for (const e of eventos()) expect(e).toMatchObject({ tenant_id: T, ator_user_id: PU, ator_nome: NOME_ATOR })
    // A trilha não guarda endereço de internet nem outro dado do visitante.
    expect(Object.keys(eventos()[0]!).sort()).toEqual(['acao', 'alvo_id', 'alvo_tipo', 'ator_nome', 'ator_user_id', 'created_at', 'id', 'quando', 'tenant_id', 'updated_at'])
  })

  test('download recusado (404) não grava evento', async () => {
    await erro(urlDoDocumento(ctx(), ID, 'inquilino', D_INTERNO))
    await erro(urlDoBoleto(ctx(), OUTRA, 'cb-2026-10'))
    expect(eventos()).toEqual([])
  })

  const agoraIso = () => new Date().toISOString()
  const seed = (n: number, quando = agoraIso(), cliente = PU) => {
    for (let i = 0; i < n; i++) eventos().push({ id: `x${i}`, tenant_id: T, ator_user_id: cliente, ator_nome: NOME_ATOR, acao: 'baixarDocumento', alvo_tipo: 'documento', alvo_id: D_CONTRATO, quando })
  }

  test('30 na janela passam; o 31º recebe 429 com a mensagem de download e nenhuma URL', async () => {
    seed(29)
    await urlDoBoleto(ctx(), ID, 'cb-2026-10')
    expect(eventos()).toHaveLength(30)
    // O relógio do Supabase em memória é fixo em 17/11; o do teste é o `Date` falso.
    eventos().at(-1)!.quando = agoraIso()
    const e = await erro(urlDoBoleto(ctx(), ID, 'cb-2026-10'))
    expect(e).toMatchObject({ statusCode: 429, statusMessage: expect.stringMatching(/downloads/i) })
    expect(m.eventosStorage.filter((x) => x.op === 'signed-url')).toHaveLength(1)
    expect(eventos()).toHaveLength(30)
  })

  test('evento fora da janela (mais de 1 min) e de outro cliente não contam', async () => {
    seed(30, new Date(Date.now() - 61_000).toISOString())
    seed(30, agoraIso(), 'dddddddd-dddd-4ddd-8ddd-dddddddddddd')
    expect((await urlDoBoleto(ctx(), ID, 'cb-2026-10')).url).toBeTruthy()
  })

  test('o limite lê gestao_eventos com tenant_id e o cliente da sessão no where', async () => {
    await urlDoBoleto(ctx(), ID, 'cb-2026-10')
    const c = m.consultas.find((x) => x.table === 'gestao_eventos' && x.op === 'select')!
    expect(c.eq).toMatchObject({ tenant_id: T, ator_user_id: PU })
  })

  test('registro do evento falha: o download passa (o erro vai para o log)', async () => {
    const de = m.db.from
    m.db.from = (t: string) => (t === 'gestao_eventos' ? (cadeiaComErro('relation "gestao_eventos" does not exist') as never) : de(t))
    expect((await urlDoBoleto(ctx(), ID, 'cb-2026-10')).url).toContain(D_BOLETO)
  })
})

describe('erro do banco ou do Storage não vira texto na tela', () => {
  const VAZAMENTO = /duplicate|constraint|gestao_locacoes|gestao_docs|relation|does not exist|Object not found|bucket/i

  const quebrar = (tabela: string, message: string) => {
    const de = m.db.from
    m.db.from = (t: string) => (t === tabela ? cadeiaComErro(message) : de(t))
  }
  const semVazamento = (e: { statusMessage?: string; message?: string } | null) => {
    expect(e?.statusCode ?? 500).toBe(500)
    expect(JSON.stringify(e)).not.toMatch(VAZAMENTO)
    expect(e?.statusMessage).not.toMatch(VAZAMENTO)
    expect(e?.message).not.toMatch(VAZAMENTO)
  }

  test('falha ao gravar a locação (a falha do repository leva o texto do PostgREST em `message`)', async () => {
    // Sem a casca do portal, `gravarLocacao` lança createError({ message: error.message }).
    const de = m.db.from
    m.db.from = (t: string) => {
      const cadeia = de(t) as Record<string, (...a: unknown[]) => unknown>
      if (t !== 'gestao_locacoes') return cadeia
      const update = cadeia.update!
      cadeia.update = (v: unknown) => { update(v); return cadeiaComErro('duplicate key value violates unique constraint "gestao_locacoes_pkey"') }
      return cadeia
    }
    semVazamento(await erro(pedirSegundaViaPortal(ctx(), ID, 'cb-2026-10')))
  })

  test('falha ao ler a locação (buscarLocacao leva o texto em `message`)', async () => {
    quebrar('gestao_locacoes', 'relation "gestao_locacoes" does not exist')
    semVazamento(await erro(pedirSegundaViaPortal(ctx(), ID, 'cb-2026-10')))
  })

  test('falha ao ler o documento', async () => {
    quebrar('gestao_documentos', 'relation "gestao_documentos" does not exist')
    semVazamento(await erro(urlDoBoleto(ctx(), ID, 'cb-2026-10')))
  })

  test('Storage recusa assinar: 502 com frase nossa', async () => {
    const de = m.db.storage.from
    m.db.storage.from = (b: string) => ({ ...de(b), createSignedUrl: async () => ({ data: null, error: { message: 'Object not found in bucket gestao-docs' } }) })
    const e = await erro(urlDoBoleto(ctx(), ID, 'cb-2026-10'))
    expect(e?.statusCode).toBe(502)
    expect(JSON.stringify(e)).not.toMatch(VAZAMENTO)
  })

  test('Storage recusa a URL de upload: 502 com frase nossa e o pendente não fica para trás', async () => {
    const de = m.db.storage.from
    m.db.storage.from = (b: string) => ({ ...de(b), createSignedUploadUrl: async () => ({ data: null, error: { message: 'Bucket not found: gestao-docs' } }) })
    const antes = m.tabelas.gestao_documentos!.length
    const e = await erro(iniciarComprovante(ctx(), ID, { cobrancaId: 'cb-2026-10', nome: 'pix.pdf', tamanho: 8, mime: 'application/pdf' }))
    expect(e?.statusCode).toBe(502)
    expect(JSON.stringify(e)).not.toMatch(VAZAMENTO)
    expect(m.tabelas.gestao_documentos!).toHaveLength(antes)
  })
})
