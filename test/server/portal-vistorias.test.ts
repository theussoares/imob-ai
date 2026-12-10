import { beforeEach, describe, expect, test, vi } from 'vitest'
import { abrirLocacao } from '~~/layers/gestao/domain/acoes-locacao'
import type { Locacao, VistoriaModulo } from '~~/layers/gestao/domain/types'
import { laudoPadrao } from '~~/layers/gestao/domain/vistoria-modelo'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import { toVistoriaRow } from '~~/server/mappers/gestao-vistoria'
import { MSG_LOCACAO_NAO_ENCONTRADA, type CtxPortal } from '~~/server/utils/portal-gestao'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * Vistorias na Área do Cliente. O portal é público e lê as tabelas do gestão pela service_role, sem RLS:
 * a autorização inteira é o vínculo (tenant, cliente, locação, papel). As ameaças:
 * - rascunho e revisão vazarem antes da publicação (o inquilino veria o laudo que a imobiliária ainda corrige);
 * - quem é inquilino e fiador da mesma locação ver a vistoria no papel de fiador, que pela spec não vê nada;
 * - o proprietário aceitar ou contestar em nome do inquilino;
 * - contestação com foto alheia (de outra vistoria, de outro remetente, ou do laudo) ser anexada como prova;
 * - responder depois do prazo, quando o decurso já fechou a ciência.
 *
 * Banco em memória que filtra de verdade: um serviço que esquecesse o `where` de tenant passaria num fake
 * roteirizado. Dublês só nas fronteiras: a flag (`tenant_features` pela service_role real) e o e-mail.
 */
const fronteira = vi.hoisted(() => ({ flag: true }))
vi.mock('~~/server/utils/entitlement', async (original) => ({
  ...(await original<typeof import('~~/server/utils/entitlement')>()),
  vistoriasAtiva: async () => fronteira.flag,
}))
const avisos = vi.hoisted(() => ({ chamadas: [] as unknown[] }))
vi.mock('~~/server/utils/vistoria-avisos', () => ({
  avisarImobiliaria: async (tenant: { id: string }, aviso: unknown) => void avisos.chamadas.push({ tenant: tenant.id, aviso }),
}))

import {
  aceitarVistoria,
  confirmarMidiaPortal,
  contestarVistoria,
  detalheVistoriaPortal,
  iniciarMidiaPortal,
  listarVistoriasPortal,
  urlDaMidiaPortal,
} from '~~/server/utils/portal-vistorias'
import { MAX_RESERVAS_POR_ITEM, MAX_RESERVAS_POR_VISTORIA } from '~~/shared/models/portal-vistoria'

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OUTRO_TENANT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const INQ = '50000000-0000-4000-8000-000000000001'
const PROP = '50000000-0000-4000-8000-000000000002'
const OUTRO_INQ = '50000000-0000-4000-8000-000000000003'
/** Segundo locatário do MESMO contrato (mesmo tenant, mesma locação). */
const COINQ = '50000000-0000-4000-8000-000000000004'
const VIST = '20000000-0000-4000-8000-000000000001'
const LOC = 'L-2026-0001'
const OUTRA_LOC = 'L-2026-0002'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2, 3, 4, 5])
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0])

let seq = 0
const gerarId = () => `90000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`
const midiaId = (n: number) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const AGORA = Date.now()
const FUTURO = new Date(AGORA + 3 * 24 * 3600_000).toISOString()
const PASSADO = new Date(AGORA - 3600_000).toISOString()
const PUBLICADA_EM = new Date(AGORA - 2 * 24 * 3600_000).toISOString()

function locacao(id: string): Locacao {
  const r = abrirLocacao(
    { processos: [], documentos: [], locacoes: [] },
    { locador: 'Pessoa Locadora Ficticia', locatario: 'Pessoa Locataria Ficticia', imovelId: 'x', imovel: 'Rua Exemplo, 100 - Apto 12', corretorId: 'c' },
    { nome: 'Teste' },
    '17/11/2026 10:00',
  )
  if (!r.ok) throw new Error(r.erro)
  return { ...r.estado.locacoes[0]!, id, status: 'Ativa', etapa: 8, concluidas: [true, true, true, true, true, true, true, false] }
}

function vistoria(o: Partial<VistoriaModulo> = {}): VistoriaModulo {
  return {
    id: gerarId(),
    locacaoId: LOC,
    tipo: 'entrada',
    estado: 'publicada',
    vistoriadorId: VIST,
    publicadaEm: PUBLICADA_EM,
    emailEnviadoEm: PUBLICADA_EM,
    prazoAte: FUTURO,
    origemId: null,
    entradaId: null,
    laudo: laudoPadrao(gerarId),
    adendos: [],
    criadaEm: '2026-12-01T10:00:00.000Z',
    ...o,
  }
}
const linhaVistoria = (v: VistoriaModulo, tenant = T) => ({ ...toVistoriaRow(v, tenant), versao: 3, created_at: v.criadaEm, created_by: 'x' })
const vinculo = (portalUserId: string, papel: string, locacaoId = LOC, tenant = T) => ({
  tenant_id: tenant, id: gerarId(), locacao_id: locacaoId, papel, pessoa_ref: papel === 'fiador' ? 'fiador:0' : papel === 'inquilino' ? 'locatario' : 'locador',
  portal_user_id: portalUserId, criado_por: 'x', created_at: '2026-11-01T00:00:00Z',
})
const midia = (id: string, v: VistoriaModulo, o: Record<string, unknown> = {}) => ({
  tenant_id: T, id, vistoria_id: v.id, locacao_id: v.locacaoId, alvo_tipo: 'item', alvo_id: primeiroItem(v), tipo: 'foto',
  storage_path: `${T}/${v.id}/${id}.jpg`, mime: 'image/jpeg', tamanho: 16, sha256: 'a'.repeat(64), capturada_em: null,
  recebida_em: '2026-12-01T10:00:00Z', enviado_por_member: VIST, enviado_por_portal_user: null, confirmada: true, created_at: '2026-12-01T10:00:00Z', ...o,
})
const primeiroItem = (v: VistoriaModulo) => v.laudo.ambientes[0]!.itens[0]!.id
const segundoItem = (v: VistoriaModulo) => v.laudo.ambientes[0]!.itens[1]!.id

let m: ReturnType<typeof memoriaSupabase>
let publicada: VistoriaModulo
let rascunho: VistoriaModulo
let emRevisao: VistoriaModulo
let vencida: VistoriaModulo
let daOutraLocacao: VistoriaModulo

beforeEach(() => {
  seq = 0
  fronteira.flag = true
  avisos.chamadas = []
  publicada = vistoria()
  rascunho = vistoria({ tipo: 'saida', estado: 'rascunho', publicadaEm: null, emailEnviadoEm: null, prazoAte: null })
  emRevisao = vistoria({ tipo: 'saida', estado: 'em_revisao', publicadaEm: null, emailEnviadoEm: null, prazoAte: null })
  vencida = vistoria({ locacaoId: OUTRA_LOC, prazoAte: PASSADO })
  daOutraLocacao = vistoria({ locacaoId: OUTRA_LOC })
  m = memoriaSupabase({
    gestao_locacoes: [LOC, OUTRA_LOC].map((id) => ({ ...toLocacaoRow(locacao(id), T), versao: 1, updated_at: '2026-11-17T10:00:00Z' })),
    gestao_portal_vinculos: [
      vinculo(INQ, 'inquilino'),
      vinculo(INQ, 'fiador'),
      vinculo(PROP, 'proprietario'),
      vinculo(INQ, 'inquilino', OUTRA_LOC),
      vinculo(OUTRO_INQ, 'inquilino', LOC, OUTRO_TENANT),
      vinculo(COINQ, 'inquilino'),
    ],
    gestao_vistorias: [publicada, rascunho, emRevisao, vencida, daOutraLocacao].map((v) => linhaVistoria(v)),
    gestao_vistoria_midias: [],
    gestao_vistoria_eventos: [],
  })
})

const ctx = (portalUserId = INQ, nome = 'Cliente Ficticio'): CtxPortal =>
  ({ db: m.db, tenant: { id: T, slug: 't', name: 'Imobiliaria Exemplo', email: 'contato@exemplo.test' }, portalUserId, nome, temGestao: true }) as never
const falha = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as { statusCode?: number; statusMessage?: string; data?: unknown } | null
const eventos = (tipo?: string) => (m.tabelas.gestao_vistoria_eventos ?? []).filter((e) => !tipo || e.tipo === tipo)
const linhaDe = (id: string) => m.tabelas.gestao_vistorias!.find((r) => r.id === id)!
const NAO_ENCONTRADA = { statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA }

describe('o que aparece', () => {
  test('só publicada ou depois: rascunho e revisão nunca', async () => {
    const lista = await listarVistoriasPortal(ctx(), LOC, 'inquilino')
    expect(lista.map((v) => v.id)).toEqual([publicada.id])
    expect(await falha(detalheVistoriaPortal(ctx(), LOC, 'inquilino', rascunho.id))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(detalheVistoriaPortal(ctx(), LOC, 'inquilino', emRevisao.id))).toMatchObject(NAO_ENCONTRADA)
  })

  test('papel fiador não recebe vistoria mesmo com vínculo de inquilino na mesma locação', async () => {
    expect(await listarVistoriasPortal(ctx(), LOC, 'fiador')).toEqual([])
    expect(await falha(detalheVistoriaPortal(ctx(), LOC, 'fiador', publicada.id))).toMatchObject(NAO_ENCONTRADA)
    expect((await listarVistoriasPortal(ctx(), LOC, 'inquilino')).map((v) => v.id)).toEqual([publicada.id])
  })

  test('vistoria de outra locação pela URL desta: o mesmo 404', async () => {
    expect(await falha(detalheVistoriaPortal(ctx(), LOC, 'inquilino', daOutraLocacao.id))).toMatchObject(NAO_ENCONTRADA)
  })

  test('sem vínculo, de outro tenant ou com a flag desligada: o mesmo 404', async () => {
    expect(await falha(listarVistoriasPortal(ctx(OUTRO_INQ), LOC, 'inquilino'))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(detalheVistoriaPortal(ctx(PROP), LOC, 'inquilino', publicada.id))).toMatchObject(NAO_ENCONTRADA)
    fronteira.flag = false
    expect(await falha(listarVistoriasPortal(ctx(), LOC, 'inquilino'))).toMatchObject(NAO_ENCONTRADA)
  })

  test('id de vistoria malformado: 404 sem ir ao banco de vistorias', async () => {
    expect(await falha(detalheVistoriaPortal(ctx(), LOC, 'inquilino', 'abc'))).toMatchObject(NAO_ENCONTRADA)
    expect(m.consultas.some((c) => c.table === 'gestao_vistorias')).toBe(false)
  })

  test('publicada de prazo vencido aparece como aprovada por decurso, com o desfecho', async () => {
    const r = await detalheVistoriaPortal(ctx(), OUTRA_LOC, 'inquilino', vencida.id)
    expect(r).toMatchObject({ estado: 'aprovada_por_decurso', desfecho: { tipo: 'decurso', em: PASSADO }, podeResponder: false })
  })

  test('decurso já gravado pelo cron depois: a data continua a do prazo, não a do evento', async () => {
    Object.assign(linhaDe(vencida.id), { estado: 'aprovada_por_decurso' })
    m.tabelas.gestao_vistoria_eventos!.push({
      tenant_id: T, id: gerarId(), vistoria_id: vencida.id, locacao_id: OUTRA_LOC, tipo: 'aprovada_por_decurso',
      ator_member_id: null, ator_portal_user_id: null, ator_nome: 'Sistema', dados: { prazoAte: PASSADO }, criado_em: new Date(AGORA).toISOString(),
    })
    const r = await detalheVistoriaPortal(ctx(), OUTRA_LOC, 'inquilino', vencida.id)
    expect(r.desfecho).toEqual({ tipo: 'decurso', em: PASSADO })
  })
})

describe('abertura pelo inquilino', () => {
  test('a primeira leitura do inquilino grava `aberta_pelo_inquilino`, uma vez', async () => {
    await detalheVistoriaPortal(ctx(), LOC, 'inquilino', publicada.id)
    await detalheVistoriaPortal(ctx(), LOC, 'inquilino', publicada.id)
    expect(eventos('aberta_pelo_inquilino')).toEqual([
      expect.objectContaining({ tenant_id: T, vistoria_id: publicada.id, locacao_id: LOC, ator_portal_user_id: INQ, ator_member_id: null }),
    ])
  })

  test('o proprietário abrindo não conta como ciência do inquilino', async () => {
    await detalheVistoriaPortal(ctx(PROP), LOC, 'proprietario', publicada.id)
    expect(eventos('aberta_pelo_inquilino')).toEqual([])
  })
})

describe('aceitar', () => {
  test('o inquilino aceita: estado, versão e evento `aceita` em nome dele', async () => {
    const r = await aceitarVistoria(ctx(), LOC, publicada.id)
    expect(r).toMatchObject({ estado: 'aceita', podeResponder: false, desfecho: { tipo: 'aceite' } })
    expect(linhaDe(publicada.id)).toMatchObject({ estado: 'aceita', versao: 4 })
    expect(eventos('aceita')).toEqual([expect.objectContaining({ ator_portal_user_id: INQ, vistoria_id: publicada.id })])
  })

  test('proprietário: 404 com a frase de locação não encontrada, e nada muda', async () => {
    expect(await falha(aceitarVistoria(ctx(PROP), LOC, publicada.id))).toMatchObject(NAO_ENCONTRADA)
    expect(linhaDe(publicada.id).estado).toBe('publicada')
  })

  test('depois do prazo: 409', async () => {
    expect(await falha(aceitarVistoria(ctx(), OUTRA_LOC, vencida.id))).toMatchObject({ statusCode: 409 })
    expect(linhaDe(vencida.id).estado).toBe('publicada')
  })

  test('aceitar duas vezes: a segunda é 409, sem segundo evento', async () => {
    await aceitarVistoria(ctx(), LOC, publicada.id)
    expect(await falha(aceitarVistoria(ctx(), LOC, publicada.id))).toMatchObject({ statusCode: 409 })
    expect(eventos('aceita')).toHaveLength(1)
  })
})

describe('contestar', () => {
  const contestacaoMidia = (id: string, o: Record<string, unknown> = {}) =>
    midia(id, publicada, { alvo_tipo: 'contestacao', enviado_por_member: null, enviado_por_portal_user: INQ, ...o })

  test('grava o estado, o evento com os itens e avisa a imobiliária com locação e imóvel do banco', async () => {
    m.tabelas.gestao_vistoria_midias!.push(contestacaoMidia(midiaId(1)))
    const itens = [{ itemId: primeiroItem(publicada), texto: 'A porta já estava riscada.', midiaIds: [midiaId(1)] }]
    const r = await contestarVistoria(ctx(), LOC, publicada.id, { itens })
    expect(r).toMatchObject({ estado: 'contestada', contestacao: { itens } })
    expect(linhaDe(publicada.id)).toMatchObject({ estado: 'contestada' })
    expect(eventos('contestada')).toEqual([expect.objectContaining({ ator_portal_user_id: INQ, dados: { itens, laudoSha256: expect.stringMatching(/^[0-9a-f]{64}$/) } })])
    expect(avisos.chamadas).toEqual([{ tenant: T, aviso: { tipo: 'contestacao', locacaoId: LOC, imovel: 'Rua Exemplo, 100 - Apto 12' } }])
  })

  test('a mesma foto repetida num item é gravada uma vez só', async () => {
    m.tabelas.gestao_vistoria_midias!.push(contestacaoMidia(midiaId(1)))
    const itemId = primeiroItem(publicada)
    await contestarVistoria(ctx(), LOC, publicada.id, { itens: [{ itemId, texto: 'Riscada.', midiaIds: [midiaId(1), midiaId(1)] }] })
    expect(eventos('contestada')[0]).toMatchObject({ dados: { itens: [{ itemId, texto: 'Riscada.', midiaIds: [midiaId(1)] }] } })
  })

  test.each([
    ['sem itens', { itens: [] }],
    ['item sem texto', { itens: [{ itemId: 'x', texto: '   ', midiaIds: [] }] }],
    ['corpo sem itens', {}],
  ])('%s: 422 e nada muda', async (_n, corpo) => {
    expect(await falha(contestarVistoria(ctx(), LOC, publicada.id, corpo))).toMatchObject({ statusCode: 422 })
    expect(linhaDe(publicada.id).estado).toBe('publicada')
  })

  test('item que não está no laudo: 422', async () => {
    expect(await falha(contestarVistoria(ctx(), LOC, publicada.id, { itens: [{ itemId: 'nao-existe', texto: 'x', midiaIds: [] }] }))).toMatchObject({ statusCode: 422 })
  })

  test.each([
    ['foto do laudo (alvo item)', { alvo_tipo: 'item', enviado_por_member: VIST, enviado_por_portal_user: null }],
    ['de outro inquilino', { enviado_por_portal_user: OUTRO_INQ }],
    ['de outro item', { alvo_id: 'outro-item' }],
    ['não confirmada', { confirmada: false }],
  ])('mídia %s não entra como prova: 422', async (_n, o) => {
    m.tabelas.gestao_vistoria_midias!.push(contestacaoMidia(midiaId(1), o))
    const corpo = { itens: [{ itemId: primeiroItem(publicada), texto: 'x', midiaIds: [midiaId(1)] }] }
    expect(await falha(contestarVistoria(ctx(), LOC, publicada.id, corpo))).toMatchObject({ statusCode: 422 })
    expect(linhaDe(publicada.id).estado).toBe('publicada')
  })

  /** O insert do evento falha dentro da transação (0069): o estado subiria sem os itens, que só existem no `dados` dele. */
  const eventoContestadaFalha = () => {
    const from = m.db.from.bind(m.db)
    let falhar = true
    m.db.from = (tabela: string) => {
      const c = from(tabela)
      if (tabela !== 'gestao_vistoria_eventos') return c
      const insert = c.insert.bind(c)
      c.insert = (linha: { tipo?: string }) => {
        if (falhar && linha.tipo === 'contestada') return Promise.resolve({ data: null, error: { message: 'timeout simulado' } }) as never
        return insert(linha)
      }
      return c
    }
    return () => void (falhar = false)
  }

  test('o evento com os itens falha: nada gravado, erro ao inquilino, sem aviso, e o reenvio grava os dois', async () => {
    // Uma contestada sem itens não pode existir: o reenvio daria 409 (contestada não contesta de novo) e o
    // inquilino perderia, dentro do prazo, a única prova que a spec lhe dá. Com estado e evento numa transação,
    // a falha deixa a vistoria publicada, e o reenvio é uma contestação comum.
    const voltar = eventoContestadaFalha()
    const itens = [{ itemId: primeiroItem(publicada), texto: 'A porta já estava riscada.', midiaIds: [] }]
    expect(await falha(contestarVistoria(ctx(), LOC, publicada.id, { itens }))).toMatchObject({ statusCode: 503 })
    expect(linhaDe(publicada.id)).toMatchObject({ estado: 'publicada', versao: 3 })
    expect(eventos('contestada')).toEqual([])
    expect(avisos.chamadas).toEqual([])

    voltar()
    const r = await contestarVistoria(ctx(), LOC, publicada.id, { itens })
    expect(r).toMatchObject({ estado: 'contestada', contestacao: { itens } })
    expect(linhaDe(publicada.id)).toMatchObject({ estado: 'contestada', versao: 4 })
    expect(eventos('contestada')).toHaveLength(1)
    expect(avisos.chamadas).toHaveLength(1)
  })

  test('contestada com os itens gravados: reenviar é 409 e não troca a contestação', async () => {
    const itens = [{ itemId: primeiroItem(publicada), texto: 'Primeira.', midiaIds: [] }]
    await contestarVistoria(ctx(), LOC, publicada.id, { itens })
    const outra = { itens: [{ itemId: segundoItem(publicada), texto: 'Segunda.', midiaIds: [] }] }
    expect(await falha(contestarVistoria(ctx(COINQ), LOC, publicada.id, outra))).toMatchObject({ statusCode: 409 })
    expect(eventos('contestada')).toHaveLength(1)
    expect(avisos.chamadas).toHaveLength(1)
  })

  test('proprietário: 404; depois do prazo: 409', async () => {
    const corpo = (v: VistoriaModulo) => ({ itens: [{ itemId: primeiroItem(v), texto: 'x', midiaIds: [] }] })
    expect(await falha(contestarVistoria(ctx(PROP), LOC, publicada.id, corpo(publicada)))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(contestarVistoria(ctx(), OUTRA_LOC, vencida.id, corpo(vencida)))).toMatchObject({ statusCode: 409 })
    expect(avisos.chamadas).toEqual([])
  })
})

describe('mídia da contestação', () => {
  const pedido = (o: Record<string, unknown> = {}) => ({
    id: midiaId(9), alvoTipo: 'contestacao', alvoId: primeiroItem(publicada), tipo: 'foto', mime: 'image/jpeg', tamanho: 16, ...o,
  })

  test('reserva com o inquilino como remetente e caminho do servidor', async () => {
    const r = await iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido())
    expect(r).toMatchObject({ jaConfirmada: false })
    expect(m.tabelas.gestao_vistoria_midias!).toEqual([
      expect.objectContaining({
        tenant_id: T, id: midiaId(9), vistoria_id: publicada.id, alvo_tipo: 'contestacao', enviado_por_portal_user: INQ, enviado_por_member: null,
        storage_path: `${T}/${publicada.id}/${midiaId(9)}.jpg`, confirmada: false,
      }),
    ])
  })

  test.each([['item'], ['adendo'], ['ocorrencia']])('alvo %s: 422 (o inquilino só envia foto de contestação aqui)', async (alvoTipo) => {
    expect(await falha(iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido({ alvoTipo })))).toMatchObject({ statusCode: 422 })
    expect(m.tabelas.gestao_vistoria_midias).toEqual([])
  })

  test('proprietário: 404; depois do prazo: 409', async () => {
    expect(await falha(iniciarMidiaPortal(ctx(PROP), LOC, publicada.id, pedido()))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(iniciarMidiaPortal(ctx(), OUTRA_LOC, vencida.id, pedido({ alvoId: primeiroItem(vencida) })))).toMatchObject({ statusCode: 409 })
  })

  test('confirma conferindo os bytes; formato falso sai do bucket', async () => {
    await iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido())
    m.objetos.set(`${T}/${publicada.id}/${midiaId(9)}.jpg`, new Blob([JPEG]))
    expect(await confirmarMidiaPortal(ctx(), LOC, publicada.id, midiaId(9))).toMatchObject({ id: midiaId(9), alvoTipo: 'contestacao' })
    expect(m.tabelas.gestao_vistoria_midias![0]).toMatchObject({ confirmada: true })

    await iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido({ id: midiaId(10) }))
    m.objetos.set(`${T}/${publicada.id}/${midiaId(10)}.jpg`, new Blob([MP4]))
    expect(await falha(confirmarMidiaPortal(ctx(), LOC, publicada.id, midiaId(10)))).toMatchObject({ statusCode: 422 })
    expect(m.objetos.has(`${T}/${publicada.id}/${midiaId(10)}.jpg`)).toBe(false)
  })

  test('reservas por item têm teto: id novo além dele é 422, e o id já reservado continua valendo', async () => {
    // Sem teto, um laço de ids novos geraria uma linha e uma URL de 50 MB por chamada durante todo o prazo, e
    // empurraria as fotos do laudo para fora de `LIMITE_LISTA_MIDIAS` na tela do gestão.
    for (let n = 1; n <= MAX_RESERVAS_POR_ITEM; n++) await iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido({ id: midiaId(100 + n) }))
    expect(await falha(iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido({ id: midiaId(999) })))).toMatchObject({ statusCode: 422 })
    expect(m.tabelas.gestao_vistoria_midias).toHaveLength(MAX_RESERVAS_POR_ITEM)
    expect(await iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido({ id: midiaId(101) }))).toMatchObject({ jaConfirmada: false })
  })

  test('reservas por vistoria têm teto, somando os itens', async () => {
    const itens = publicada.laudo.ambientes.flatMap((a) => a.itens.map((i) => i.id))
    let n = 0
    for (const alvoId of itens) {
      for (let k = 0; k < MAX_RESERVAS_POR_ITEM && n < MAX_RESERVAS_POR_VISTORIA; k++, n++) {
        await iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido({ id: midiaId(1000 + n), alvoId }))
      }
    }
    expect(n).toBe(MAX_RESERVAS_POR_VISTORIA)
    const livre = itens.find((id) => (m.tabelas.gestao_vistoria_midias ?? []).every((r) => r.alvo_id !== id))!
    expect(await falha(iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido({ id: midiaId(9999), alvoId: livre })))).toMatchObject({ statusCode: 422 })
  })

  test('o teto é de cada inquilino: as reservas do coinquilino não contam', async () => {
    for (let n = 1; n <= MAX_RESERVAS_POR_ITEM; n++) await iniciarMidiaPortal(ctx(COINQ), LOC, publicada.id, pedido({ id: midiaId(100 + n) }))
    expect(await iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido({ id: midiaId(999) }))).toMatchObject({ jaConfirmada: false })
  })

  test('o mesmo id de outro remetente: 409 e a linha fica', async () => {
    m.tabelas.gestao_vistoria_midias!.push(midia(midiaId(9), publicada, { alvo_tipo: 'contestacao', enviado_por_member: null, enviado_por_portal_user: OUTRO_INQ, confirmada: false }))
    expect(await falha(iniciarMidiaPortal(ctx(), LOC, publicada.id, pedido()))).toMatchObject({ statusCode: 409 })
  })
})

describe('URL da mídia', () => {
  beforeEach(() => {
    m.tabelas.gestao_vistoria_midias!.push(
      midia(midiaId(1), publicada),
      midia(midiaId(2), publicada, { alvo_tipo: 'contestacao', enviado_por_member: null, enviado_por_portal_user: INQ }),
      midia(midiaId(3), publicada, { alvo_tipo: 'contestacao', enviado_por_member: null, enviado_por_portal_user: OUTRO_INQ }),
      midia(midiaId(4), publicada, { confirmada: false }),
    )
  })

  test('inquilino abre a foto do laudo e a da contestação dele', async () => {
    expect(await urlDaMidiaPortal(ctx(), LOC, 'inquilino', publicada.id, midiaId(1))).toMatchObject({ expiraEmSegundos: 60 })
    expect(await urlDaMidiaPortal(ctx(), LOC, 'inquilino', publicada.id, midiaId(2))).toMatchObject({ expiraEmSegundos: 60 })
  })

  test('proprietário não abre foto de contestação; ninguém abre pendente nem foto de contestação alheia', async () => {
    expect(await urlDaMidiaPortal(ctx(PROP), LOC, 'proprietario', publicada.id, midiaId(1))).toMatchObject({ expiraEmSegundos: 60 })
    expect(await falha(urlDaMidiaPortal(ctx(PROP), LOC, 'proprietario', publicada.id, midiaId(2)))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(urlDaMidiaPortal(ctx(), LOC, 'inquilino', publicada.id, midiaId(3)))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(urlDaMidiaPortal(ctx(), LOC, 'inquilino', publicada.id, midiaId(4)))).toMatchObject(NAO_ENCONTRADA)
  })

  test('a foto anexada à contestação enviada é da locação: o coinquilino abre; a não anexada continua só de quem enviou', async () => {
    // O texto da contestação já chega aos dois inquilinos; a foto citada nele também, senão a tela do segundo
    // mostraria referências que dão 404. A foto reservada e nunca anexada segue sendo só do remetente.
    m.tabelas.gestao_vistoria_midias!.push(
      midia(midiaId(5), publicada, { alvo_tipo: 'contestacao', enviado_por_member: null, enviado_por_portal_user: INQ }),
    )
    await contestarVistoria(ctx(), LOC, publicada.id, { itens: [{ itemId: primeiroItem(publicada), texto: 'x', midiaIds: [midiaId(2)] }] })
    expect(await urlDaMidiaPortal(ctx(COINQ), LOC, 'inquilino', publicada.id, midiaId(2))).toMatchObject({ expiraEmSegundos: 60 })
    expect(await falha(urlDaMidiaPortal(ctx(COINQ), LOC, 'inquilino', publicada.id, midiaId(5)))).toMatchObject(NAO_ENCONTRADA)
    const co = await detalheVistoriaPortal(ctx(COINQ), LOC, 'inquilino', publicada.id)
    expect(co.midias.map((x) => x.id)).toEqual([midiaId(1), midiaId(2)])
    // O proprietário continua sem contestação nenhuma.
    expect(await falha(urlDaMidiaPortal(ctx(PROP), LOC, 'proprietario', publicada.id, midiaId(2)))).toMatchObject(NAO_ENCONTRADA)
    const prop = await detalheVistoriaPortal(ctx(PROP), LOC, 'proprietario', publicada.id)
    expect(prop.midias.map((x) => x.id)).toEqual([midiaId(1)])
  })

  test('a lista do detalhe segue o mesmo recorte', async () => {
    const inq = await detalheVistoriaPortal(ctx(), LOC, 'inquilino', publicada.id)
    expect(inq.midias.map((x) => x.id)).toEqual([midiaId(1), midiaId(2)])
    const prop = await detalheVistoriaPortal(ctx(PROP), LOC, 'proprietario', publicada.id)
    expect(prop.midias.map((x) => x.id)).toEqual([midiaId(1)])
  })

  test('segundo item usado só para garantir laudo com mais de um item', () => {
    expect(segundoItem(publicada)).not.toBe(primeiroItem(publicada))
  })
})

describe('depois do adendo: o ciclo de ciência recomeça', () => {
  /**
   * O adendo volta a vistoria a `publicada` (Task 20). O que pertence à rodada anterior (a contestação que o adendo
   * respondeu, a abertura do laudo antes da correção) não pode passar por resposta ao laudo corrigido.
   */
  // Antes do relógio do banco em memória (17/11), que carimba os eventos gravados pelo serviço: a ordem é a do banco.
  const T1 = '2026-11-10T10:00:00.000Z'
  const T2 = '2026-11-11T10:00:00.000Z'
  const T3 = '2026-11-12T10:00:00.000Z'
  const ev = (tipo: string, criadoEm: string, o: Record<string, unknown> = {}) => ({
    tenant_id: T, id: gerarId(), vistoria_id: publicada.id, locacao_id: LOC, tipo, ator_member_id: null, ator_portal_user_id: INQ,
    ator_nome: 'Cliente Ficticio', dados: {}, criado_em: criadoEm, ...o,
  })

  beforeEach(() => {
    const itemId = primeiroItem(publicada)
    Object.assign(linhaDe(publicada.id), {
      adendos: [{ id: gerarId(), numero: 1, publicadoEm: T3, correcoes: [{ itemId, campos: { observacao: 'riscos na folha' }, justificativa: 'Fotos do inquilino.' }] }],
    })
    m.tabelas.gestao_vistoria_midias!.push(
      midia(midiaId(5), publicada, { alvo_tipo: 'contestacao', enviado_por_member: null, enviado_por_portal_user: INQ }),
    )
    m.tabelas.gestao_vistoria_eventos!.push(
      ev('aberta_pelo_inquilino', T1),
      ev('contestada', T2, { dados: { itens: [{ itemId, texto: 'A porta já estava riscada.', midiaIds: [midiaId(5)] }] } }),
      ev('adendo_publicado', T3, { ator_member_id: VIST, ator_portal_user_id: null, ator_nome: 'Gestora', dados: { numero: 1 } }),
    )
  })

  test('a abertura do laudo corrigido é registrada de novo', async () => {
    await detalheVistoriaPortal(ctx(), LOC, 'inquilino', publicada.id)
    expect(eventos('aberta_pelo_inquilino')).toHaveLength(2)
  })

  test('a contestação respondida não aparece como a resposta de agora, e o inquilino pode responder', async () => {
    const r = await detalheVistoriaPortal(ctx(), LOC, 'inquilino', publicada.id)
    expect(r).toMatchObject({ estado: 'publicada', podeResponder: true, contestacao: null })
  })

  test('a foto citada na contestação antiga continua visível ao coinquilino', async () => {
    const r = await detalheVistoriaPortal(ctx(COINQ), LOC, 'inquilino', publicada.id)
    expect(r.midias.map((x) => x.id)).toContain(midiaId(5))
  })

  test('nova contestação cujo evento falha: nada gravado, e o reenvio não se confunde com a contestação antiga', async () => {
    const from = m.db.from.bind(m.db)
    let falhar = true
    m.db.from = (tabela: string) => {
      const c = from(tabela)
      if (tabela !== 'gestao_vistoria_eventos') return c
      const insert = c.insert.bind(c)
      c.insert = (linha: { tipo?: string }) =>
        falhar && linha.tipo === 'contestada' ? (Promise.resolve({ data: null, error: { message: 'timeout simulado' } }) as never) : insert(linha)
      return c
    }
    const itens = [{ itemId: segundoItem(publicada), texto: 'O piso também.', midiaIds: [] }]
    expect(await falha(contestarVistoria(ctx(), LOC, publicada.id, { itens }))).toMatchObject({ statusCode: 503 })
    expect(linhaDe(publicada.id).estado).toBe('publicada')
    falhar = false
    const r = await contestarVistoria(ctx(), LOC, publicada.id, { itens })
    expect(r).toMatchObject({ estado: 'contestada', contestacao: { itens } })
    expect(eventos('contestada')).toHaveLength(2)
  })
})
