import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { abrirLocacao } from '~~/layers/gestao/domain/acoes-locacao'
import { matrizPadrao } from '~~/layers/gestao/domain/permissions'
import type { Locacao, Perfil, VistoriaModulo } from '~~/layers/gestao/domain/types'
import { laudoPadrao } from '~~/layers/gestao/domain/vistoria-modelo'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import { toVistoriaRow } from '~~/server/mappers/gestao-vistoria'
import { idDeRota } from '~~/server/utils/validate'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * Mídias da vistoria (fotos e vídeos do aparelho do vistoriador). As ameaças:
 * - a fila offline reenvia o mesmo id: não pode duplicar linha nem trocar o hash da primeira confirmação;
 * - o aparelho de quem perdeu a vistoria (reatribuída) não pode pôr foto no laudo de outro, mas precisa
 *   saber o porquê (`sem_direito`) para guardar a cópia local em vez de tentar para sempre;
 * - o tipo declarado não vale nada: o servidor abre o objeto e confere os primeiros bytes;
 * - o caminho no bucket é do servidor, e a URL de upload nunca sobrescreve (`upsert`).
 */
const fronteira = vi.hoisted(() => ({ ctx: null as unknown, flag: true }))
vi.mock('~~/server/utils/gestao-auth', async (original) => ({
  ...(await original<typeof import('~~/server/utils/gestao-auth')>()),
  requireGestaoMember: async () => fronteira.ctx,
}))
vi.mock('~~/server/utils/entitlement', async (original) => ({
  ...(await original<typeof import('~~/server/utils/entitlement')>()),
  vistoriasAtiva: async () => fronteira.flag,
}))

import { confirmarMidia, iniciarMidia, listarMidiasDaVistoria, urlDaMidia } from '~~/server/utils/gestao-vistoria-midias'

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const GESTOR = '10000000-0000-4000-8000-000000000001'
const V1 = '20000000-0000-4000-8000-000000000001'
const V2 = '20000000-0000-4000-8000-000000000002'
const V3 = '20000000-0000-4000-8000-000000000003'
const LOC = 'L-2026-0001'
const MIDIA = '70000000-0000-4000-8000-000000000001'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2, 3, 4, 5])
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0])
const MOV = new Uint8Array([0, 0, 0, 0x14, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20, 0, 0, 0, 0])
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20])
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

let seq = 0
const gerarId = () => `90000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

function locacao(): Locacao {
  const r = abrirLocacao(
    { processos: [], documentos: [], locacoes: [] },
    { locador: 'Pessoa Locadora Ficticia', locatario: 'Pessoa Locataria Ficticia', imovelId: 'x', imovel: 'Rua Exemplo, 100', corretorId: 'c' },
    { nome: 'Teste' },
    '17/11/2026 10:00',
  )
  if (!r.ok) throw new Error(r.erro)
  return { ...r.estado.locacoes[0]!, id: LOC, status: 'Ativa', etapa: 8, concluidas: [true, true, true, true, true, true, true, false] }
}

function vistoria(o: Partial<VistoriaModulo> = {}): VistoriaModulo {
  return {
    id: gerarId(), locacaoId: LOC, tipo: 'entrada', estado: 'rascunho', vistoriadorId: V1, publicadaEm: null, emailEnviadoEm: null,
    prazoAte: null, origemId: null, entradaId: null, laudo: laudoPadrao(gerarId), adendos: [], criadaEm: '2026-12-01T10:00:00.000Z', ...o,
  }
}
const linhaVistoria = (v: VistoriaModulo) => ({ ...toVistoriaRow(v, T), versao: 1, created_at: v.criadaEm, created_by: GESTOR })
const membro = (id: string, perfil: Perfil) => ({
  tenant_id: T, id, user_id: `u-${id}`, email: `${id}@exemplo.test`, nome: `Membro ${perfil}`, perfil, broker_id: null,
  invite_token_hash: null, invite_expires_at: null, convidado_por: 'x', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
})

let m: ReturnType<typeof memoriaSupabase>
function semear(vistorias: VistoriaModulo[], eventos: Record<string, unknown>[] = []) {
  m = memoriaSupabase({
    gestao_members: [membro(GESTOR, 'dono'), membro(V1, 'vistoriador'), membro(V2, 'vistoriador'), membro(V3, 'vistoriador')],
    gestao_locacoes: [{ ...toLocacaoRow(locacao(), T), versao: 1, updated_at: '2026-11-17T10:00:00Z' }],
    gestao_vistorias: vistorias.map(linhaVistoria),
    gestao_vistoria_eventos: eventos,
  })
}
function ctx(id: string, perfil: Perfil) {
  return {
    membro: { id, userId: `u-${id}`, tenantId: T, nome: `Membro ${perfil}`, perfil, brokerId: null },
    tenant: { id: T }, sessao: { perfil, nome: 'x', corretorId: null }, matriz: matrizPadrao(), db: m.db,
  } as never
}
const vist = (id = V1) => ctx(id, 'vistoriador')
const gestor = () => ctx(GESTOR, 'dono')

const pedido = (o: Record<string, unknown> = {}) => ({ id: MIDIA, alvoTipo: 'item', alvoId: 'item-1', tipo: 'foto', mime: 'image/jpeg', tamanho: JPEG.length, capturadaEm: '2026-12-02T09:00:00.000Z', ...o })
const falha = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as { statusCode?: number; statusMessage?: string; data?: { motivo?: string } } | null
const uploads = () => m.eventosStorage.filter((e) => e.op === 'upload-url')
const linha = () => m.tabelas.gestao_vistoria_midias!.find((r) => r.id === MIDIA)!

/** Inicia pelo serviço e põe os bytes no caminho que o servidor escolheu, como o aparelho faria. */
async function subir(c: unknown, vistoriaId: string, bytes: Uint8Array, o: Record<string, unknown> = {}) {
  const r = await iniciarMidia(c as never, vistoriaId, pedido(o))
  m.objetos.set(uploads().at(-1)!.caminho, new Blob([bytes]))
  return r
}

beforeEach(() => {
  seq = 0
})

describe('envio e confirmação', () => {
  test('caminho do servidor, sem upsert; confirma com hash e tamanho calculados no servidor', async () => {
    const v = vistoria()
    semear([v])
    const r = await subir(vist(), v.id, JPEG)
    expect(r).toMatchObject({ jaConfirmada: false, uploadUrl: expect.stringContaining('?up'), token: 'tok' })
    expect(uploads()[0]!.caminho).toBe(`${T}/${v.id}/${MIDIA}.jpg`)
    expect((uploads()[0]!.opcoes as { upsert?: boolean } | undefined)?.upsert).not.toBe(true)
    expect(linha()).toMatchObject({ tenant_id: T, vistoria_id: v.id, locacao_id: LOC, enviado_por_member: V1, confirmada: false })
    const c = await confirmarMidia(vist(), v.id, MIDIA)
    expect(c).toMatchObject({ id: MIDIA, confirmada: true, sha256: sha(JPEG), tamanho: JPEG.length })
    expect(JSON.stringify(c)).not.toContain('storagePath')
  })

  test('confirmar é idempotente pelo id: mesma mídia, uma linha, o hash da primeira vez', async () => {
    const v = vistoria()
    semear([v])
    await subir(vist(), v.id, JPEG)
    const a = await confirmarMidia(vist(), v.id, MIDIA)
    const b = await confirmarMidia(vist(), v.id, MIDIA)
    expect(b).toEqual(a)
    expect(m.tabelas.gestao_vistoria_midias).toHaveLength(1)
  })

  test('iniciar de id já confirmado devolve jaConfirmada sem URL nova', async () => {
    const v = vistoria()
    semear([v])
    await subir(vist(), v.id, JPEG)
    await confirmarMidia(vist(), v.id, MIDIA)
    const r = await iniciarMidia(vist(), v.id, pedido())
    expect(r).toEqual({ jaConfirmada: true })
    expect(uploads()).toHaveLength(1)
  })

  test('iniciar de novo um id pendente (fila reenviando) não duplica a linha', async () => {
    const v = vistoria()
    semear([v])
    await iniciarMidia(vist(), v.id, pedido())
    expect((await iniciarMidia(vist(), v.id, pedido())).jaConfirmada).toBe(false)
    expect(m.tabelas.gestao_vistoria_midias).toHaveLength(1)
  })

  test('id de mídia já usado em outra vistoria → 409', async () => {
    const a = vistoria()
    const b = vistoria()
    semear([a, b])
    await iniciarMidia(vist(), a.id, pedido())
    expect((await falha(iniciarMidia(vist(), b.id, pedido())))?.statusCode).toBe(409)
  })

  test.each([
    ['foto JPEG', 'foto', 'image/jpeg', JPEG],
    ['foto WebP', 'foto', 'image/webp', WEBP],
    ['vídeo MP4', 'video', 'video/mp4', MP4],
    ['vídeo MOV', 'video', 'video/quicktime', MOV],
  ])('%s passa na conferência dos bytes', async (_n, tipo, mime, bytes) => {
    const v = vistoria()
    semear([v])
    await subir(vist(), v.id, bytes, { tipo, mime, tamanho: bytes.length })
    expect((await confirmarMidia(vist(), v.id, MIDIA)).confirmada).toBe(true)
  })

  test('mime declarado diferente do real → 422 e o objeto sai do bucket', async () => {
    const v = vistoria()
    semear([v])
    await subir(vist(), v.id, MP4)
    const caminho = uploads()[0]!.caminho
    expect((await falha(confirmarMidia(vist(), v.id, MIDIA)))?.statusCode).toBe(422)
    expect(m.objetos.has(caminho)).toBe(false)
    expect(linha().confirmada).toBe(false)
  })

  test('objeto que não chegou → 422 sem confirmar', async () => {
    const v = vistoria()
    semear([v])
    await iniciarMidia(vist(), v.id, pedido())
    expect((await falha(confirmarMidia(vist(), v.id, MIDIA)))?.statusCode).toBe(422)
  })

  test('pedido fora do formato: tipo e mime que não casam, mime fora da lista, tamanho acima do bucket', async () => {
    const v = vistoria()
    semear([v])
    for (const o of [{ tipo: 'video', mime: 'image/jpeg' }, { mime: 'image/png' }, { tamanho: 51 * 1024 * 1024 }, { id: 'nao-uuid' }, { alvoTipo: 'ocorrencia' }]) {
      expect((await falha(iniciarMidia(vist(), v.id, pedido(o))))?.statusCode, JSON.stringify(o)).toBe(422)
    }
    expect(m.tabelas.gestao_vistoria_midias ?? []).toHaveLength(0)
  })

  test('relógio do aparelho no futuro: capturadaEm não é gravada, e a recebida da confirmação é a data que vale', async () => {
    const v = vistoria()
    semear([v])
    await subir(vist(), v.id, JPEG, { capturadaEm: new Date(Date.now() + 10 * 60_000).toISOString() })
    expect(linha().capturada_em).toBeNull()
    const c = await confirmarMidia(vist(), v.id, MIDIA)
    expect(c.capturadaEm).toBeNull()
    expect(c.recebidaEm).toEqual(expect.any(String))
  })

  test('capturadaEm plausível é gravada como veio', async () => {
    const v = vistoria()
    semear([v])
    await subir(vist(), v.id, JPEG)
    expect(linha().capturada_em).toBe('2026-12-02T09:00:00.000Z')
  })
})

describe('direito de enviar', () => {
  test('vistoria reatribuída: o aparelho do ex-vistoriador recebe 403 sem_direito', async () => {
    const v = vistoria({ vistoriadorId: V2 })
    semear([v], [{ tenant_id: T, id: gerarId(), vistoria_id: v.id, locacao_id: LOC, tipo: 'reatribuida', ator_member_id: GESTOR, ator_portal_user_id: null, ator_nome: 'x', dados: { de: V1, para: V2 }, criado_em: '2026-12-01T11:00:00Z' }])
    expect(await falha(iniciarMidia(vist(V1), v.id, pedido()))).toMatchObject({ statusCode: 403, data: { motivo: 'sem_direito' } })
    expect(await falha(confirmarMidia(vist(V1), v.id, MIDIA))).toMatchObject({ statusCode: 403, data: { motivo: 'sem_direito' } })
  })

  test('vistoriador que nunca teve a vistoria recebe 404, não sem_direito', async () => {
    const v = vistoria()
    semear([v])
    expect((await falha(iniciarMidia(vist(V3), v.id, pedido())))?.statusCode).toBe(404)
  })

  test('vistoria publicada → 409 publicada, para iniciar e para confirmar', async () => {
    const v = vistoria()
    semear([v])
    await subir(vist(), v.id, JPEG)
    m.tabelas.gestao_vistorias![0]!.estado = 'publicada'
    expect(await falha(iniciarMidia(vist(), v.id, pedido({ id: '70000000-0000-4000-8000-000000000002' })))).toMatchObject({ statusCode: 409, data: { motivo: 'publicada' } })
    expect(await falha(confirmarMidia(vist(), v.id, MIDIA))).toMatchObject({ statusCode: 409, data: { motivo: 'publicada' } })
  })

  test('mídia já confirmada continua confirmável (idempotente) depois da publicação', async () => {
    const v = vistoria()
    semear([v])
    await subir(vist(), v.id, JPEG)
    await confirmarMidia(vist(), v.id, MIDIA)
    m.tabelas.gestao_vistorias![0]!.estado = 'publicada'
    expect((await confirmarMidia(vist(), v.id, MIDIA)).confirmada).toBe(true)
  })

  test('enviada para revisão, ninguém põe foto: nem a gestão nem o vistoriador atribuído', async () => {
    // A ameaça é o laudo publicado deixar de ser o que o vistoriador constatou: foto nova na revisão entraria
    // sem rastro de quem a pôs. O que precisa mudar volta ao campo pela devolução.
    const rascunho = vistoria()
    const revisao = vistoria({ estado: 'em_revisao' })
    semear([rascunho, revisao])
    expect(await falha(iniciarMidia(gestor(), rascunho.id, pedido()))).toMatchObject({ statusCode: 403, data: { motivo: 'sem_direito' } })
    expect(await falha(iniciarMidia(gestor(), revisao.id, pedido()))).toMatchObject({ statusCode: 409, data: { motivo: 'publicada' } })
    expect(await falha(iniciarMidia(vist(), revisao.id, pedido()))).toMatchObject({ statusCode: 409, data: { motivo: 'publicada' } })
  })

  test('mídia de outra vistoria pelo id desta → 404', async () => {
    const a = vistoria()
    const b = vistoria()
    semear([a, b])
    await subir(vist(), a.id, JPEG)
    expect((await falha(confirmarMidia(vist(), b.id, MIDIA)))?.statusCode).toBe(404)
  })
})

describe('leitura', () => {
  test('URL assinada de 60 s só de mídia confirmada; lista só confirmadas', async () => {
    const v = vistoria()
    semear([v])
    await subir(vist(), v.id, JPEG)
    expect((await falha(urlDaMidia(vist(), v.id, MIDIA)))?.statusCode).toBe(404)
    expect(await listarMidiasDaVistoria(vist(), v.id)).toEqual([])
    await confirmarMidia(vist(), v.id, MIDIA)
    expect(await urlDaMidia(gestor(), v.id, MIDIA)).toEqual({ url: expect.stringContaining('?sig'), expiraEmSegundos: 60 })
    expect(m.eventosStorage.at(-1)).toMatchObject({ op: 'signed-url', extra: { segundos: 60 } })
    expect((await listarMidiasDaVistoria(vist(), v.id)).map((x) => x.id)).toEqual([MIDIA])
  })

  test('na saída, o vistoriador vê as mídias da entrada; nunca as de vistoria que não enxerga', async () => {
    const entrada = vistoria({ estado: 'aceita', publicadaEm: '2026-01-02T10:00:00.000Z', vistoriadorId: V2 })
    const saida = vistoria({ tipo: 'saida', entradaId: entrada.id })
    semear([entrada, saida])
    m.tabelas.gestao_vistorias![0]!.estado = 'rascunho'
    await subir(vist(V2), entrada.id, JPEG)
    await confirmarMidia(vist(V2), entrada.id, MIDIA)
    m.tabelas.gestao_vistorias![0]!.estado = 'aceita'
    expect((await urlDaMidia(vist(V1), saida.id, MIDIA)).url).toContain('?sig')
    expect((await listarMidiasDaVistoria(vist(V1), saida.id)).map((x) => x.id)).toEqual([MIDIA])
    expect((await falha(urlDaMidia(vist(V3), entrada.id, MIDIA)))?.statusCode).toBe(404)
  })
})

describe('o que o vistoriador não vê', () => {
  // A contestação é a resposta do inquilino; o vistoriador (às vezes terceiro) não a recebe por nenhum outro
  // caminho (`paraSessao`), e a foto dela não pode ser a porta dos fundos. Hoje nada grava esse alvo; a Fase 4 grava.
  test('mídia de contestação: fora da lista e da URL para o vistoriador, visível para a gestão', async () => {
    const v = vistoria({ estado: 'contestada', publicadaEm: '2026-12-01T12:00:00.000Z' })
    semear([v])
    m.tabelas.gestao_vistoria_midias = [{
      tenant_id: T, id: MIDIA, vistoria_id: v.id, locacao_id: LOC, alvo_tipo: 'contestacao', alvo_id: 'c-1', tipo: 'foto',
      storage_path: `${T}/${v.id}/${MIDIA}.jpg`, mime: 'image/jpeg', tamanho: 10, sha256: 'ab', capturada_em: null,
      recebida_em: '2026-12-02T10:00:00.000Z', enviado_por_member: null, enviado_por_portal_user: 'p-1', confirmada: true, created_at: '2026-12-02T10:00:00.000Z',
    }]
    expect(await listarMidiasDaVistoria(vist(), v.id)).toEqual([])
    expect((await falha(urlDaMidia(vist(), v.id, MIDIA)))?.statusCode).toBe(404)
    expect((await listarMidiasDaVistoria(gestor(), v.id)).map((x) => x.id)).toEqual([MIDIA])
  })

  test('recusas definitivas levam motivo para a fila parar de tentar', async () => {
    const a = vistoria()
    const b = vistoria()
    semear([a, b])
    await iniciarMidia(vist(), a.id, pedido())
    expect((await falha(iniciarMidia(vist(), b.id, pedido())))?.data?.motivo).toBe('id_em_uso')
    m.objetos.set(uploads()[0]!.caminho, new Blob([MP4]))
    expect((await falha(confirmarMidia(vist(), a.id, MIDIA)))?.data?.motivo).toBe('formato')
  })
})

describe('endpoints', () => {
  let params: Record<string, string>
  let corpo: unknown
  beforeEach(() => {
    semear([])
    fronteira.flag = true
    fronteira.ctx = vist()
    params = {}
    corpo = {}
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('readBody', async () => corpo)
    vi.stubGlobal('idDeRota', idDeRota)
    vi.stubGlobal('getRouterParam', (_e: unknown, k: string) => params[k])
  })
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const ROTAS: Record<string, () => Promise<{ default: unknown }>> = {
    'midias.post': () => import('~~/server/api/gestao/vistorias/[id]/midias.post'),
    'midias.get': () => import('~~/server/api/gestao/vistorias/[id]/midias.get'),
    'confirmar.post': () => import('~~/server/api/gestao/vistorias/[id]/midias/[midiaId]/confirmar.post'),
    '[midiaId].get': () => import('~~/server/api/gestao/vistorias/[id]/midias/[midiaId].get'),
  }
  const rota = async (k: string) => (await ROTAS[k]!()).default as (e: unknown) => Promise<any>
  const codigo = (p: Promise<unknown>) => p.then(() => 200, (e) => e.statusCode as number)

  test('sem a flag: 404 em todos, sem tocar no banco', async () => {
    fronteira.flag = false
    params = { id: MIDIA, midiaId: MIDIA }
    for (const k of Object.keys(ROTAS)) expect(await codigo((await rota(k))({})), k).toBe(404)
    expect(m.consultas).toHaveLength(0)
  })

  test('ids malformados → 400 antes do banco', async () => {
    params = { id: MIDIA, midiaId: '../x' }
    for (const k of ['confirmar.post', '[midiaId].get']) expect(await codigo((await rota(k))({})), k).toBe(400)
    params = { id: '../x', midiaId: MIDIA }
    for (const k of Object.keys(ROTAS)) expect(await codigo((await rota(k))({})), k).toBe(400)
    expect(m.consultas).toHaveLength(0)
  })

  test('fluxo pelos endpoints', async () => {
    const v = vistoria()
    semear([v])
    // O ctx carrega o `db`: refeito depois de `semear`, que troca o banco.
    fronteira.ctx = vist()
    params = { id: v.id, midiaId: MIDIA }
    corpo = pedido()
    await (await rota('midias.post'))({})
    m.objetos.set(uploads()[0]!.caminho, new Blob([JPEG]))
    expect((await (await rota('confirmar.post'))({})).confirmada).toBe(true)
    expect((await (await rota('[midiaId].get'))({})).expiraEmSegundos).toBe(60)
    expect(await (await rota('midias.get'))({})).toHaveLength(1)
  })
})
