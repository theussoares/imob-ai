import { describe, expect, test } from 'vitest'
import {
  buscarMidia,
  buscarVistoria,
  confirmarMidia,
  gravarVistoria,
  inserirOcorrencia,
  inserirVistoria,
  listarEventos,
  listarMidias,
  listarOcorrencias,
  listarVistorias,
  marcarOcorrenciaVista,
  registrarEvento,
  upsertMidiaPendente,
} from '~~/server/repositories/gestao-vistoria.repository'
import type { VistoriaModulo } from '~~/layers/gestao/domain/types'
import { fakeSupabase, hadEq, type RecordedCall } from '../helpers/fake-supabase'

/**
 * Estas tabelas só são lidas pela service role, que ignora RLS: o `tenant_id` no where é a única coisa
 * entre uma imobiliária e as fotos de dentro da casa do inquilino de outra (CLAUDE.md, invariante 2).
 * Por isso o teste exige o filtro em TODA função, não só nas que parecem perigosas.
 */
const T = '11111111-1111-4111-8111-111111111111'
const V = '22222222-2222-4222-8222-222222222222'
const M = '33333333-3333-4333-8333-333333333333'

const vistoria = (): VistoriaModulo => ({
  id: V,
  locacaoId: 'L-2026-0001',
  tipo: 'entrada',
  estado: 'rascunho',
  vistoriadorId: M,
  origemId: null,
  entradaId: null,
  publicadaEm: null,
  emailEnviadoEm: null,
  prazoAte: null,
  laudo: { ambientes: [] },
  adendos: [],
  criadaEm: '2026-12-02T12:00:00.000Z',
})

const linha = {
  tenant_id: T, id: V, locacao_id: 'L-2026-0001', tipo: 'entrada', estado: 'rascunho', vistoriador_member_id: M,
  origem_id: null, entrada_id: null, publicada_em: null, email_enviado_em: null, prazo_ate: null,
  laudo: { ambientes: [] }, adendos: [], versao: 1, created_at: '2026-12-02T12:00:00.000Z',
}

const midiaRow = {
  tenant_id: T, id: M, vistoria_id: V, locacao_id: 'L-2026-0001', alvo_tipo: 'item', alvo_id: 'i1', tipo: 'foto',
  storage_path: `${T}/${V}/${M}.jpg`, mime: 'image/jpeg', tamanho: 10, sha256: null, capturada_em: null, recebida_em: null,
  enviado_por_member: M, enviado_por_portal_user: null, confirmada: false, created_at: '2026-12-02T12:00:00.000Z',
}

const ocorrenciaRow = {
  tenant_id: T, id: 'o1', locacao_id: 'L-2026-0001', texto: 'goteira', portal_user_id: 'pu', criado_em: '2026-12-02T12:00:00.000Z',
  visto_por_member: null, visto_em: null,
}

const eventoRow = {
  tenant_id: T, id: 'e1', vistoria_id: V, locacao_id: 'L-2026-0001', tipo: 'publicada', ator_member_id: M,
  ator_portal_user_id: null, ator_nome: 'Marina', dados: {}, criado_em: '2026-12-02T12:00:00.000Z',
}

const RESULTADOS = {
  gestao_vistorias: { data: [linha], error: null },
  gestao_vistoria_midias: { data: [midiaRow], error: null },
  gestao_vistoria_eventos: { data: [eventoRow], error: null },
  gestao_vistoria_ocorrencias: { data: [ocorrenciaRow], error: null },
}

/** `single`/`maybeSingle` devolvem objeto, não lista: o fake devolve o `data` como está, então cada forma tem o seu. */
const UMA_LINHA = {
  gestao_vistorias: { data: linha, error: null },
  gestao_vistoria_midias: { data: midiaRow, error: null },
  gestao_vistoria_eventos: { data: eventoRow, error: null },
  gestao_vistoria_ocorrencias: { data: ocorrenciaRow, error: null },
}
const LE_UMA = new Set(['inserirVistoria', 'buscarVistoria', 'buscarMidia', 'confirmarMidia', 'inserirOcorrencia'])
const resultadosDe = (nome: string) => (LE_UMA.has(nome) ? UMA_LINHA : RESULTADOS)

/** Cada função com um client novo, para o `hadEq` de uma não valer pela outra. */
const CASOS: [string, string, (client: never) => Promise<unknown>][] = [
  ['inserirVistoria', 'gestao_vistorias', (c) => inserirVistoria(c, T, vistoria(), 'Marina')],
  ['buscarVistoria', 'gestao_vistorias', (c) => buscarVistoria(c, T, V)],
  ['listarVistorias', 'gestao_vistorias', (c) => listarVistorias(c, T, {})],
  ['gravarVistoria', 'gestao_vistorias', (c) => gravarVistoria(c, T, vistoria(), 1)],
  ['registrarEvento', 'gestao_vistoria_eventos', (c) => registrarEvento(c, T, { vistoriaId: V, locacaoId: 'L-2026-0001', tipo: 'publicada', ator: { tipo: 'membro', id: M, nome: 'Marina' }, dados: {} })],
  ['listarEventos', 'gestao_vistoria_eventos', (c) => listarEventos(c, T, V)],
  ['upsertMidiaPendente', 'gestao_vistoria_midias', (c) => upsertMidiaPendente(c, T, { id: M, vistoriaId: V, locacaoId: 'L-2026-0001', alvoTipo: 'item', alvoId: 'i1', tipo: 'foto', storagePath: `${T}/${V}/${M}.jpg`, mime: 'image/jpeg', tamanho: 10, capturadaEm: null, enviadoPor: { tipo: 'membro', id: M } })],
  ['buscarMidia', 'gestao_vistoria_midias', (c) => buscarMidia(c, T, M)],
  ['confirmarMidia', 'gestao_vistoria_midias', (c) => confirmarMidia(c, T, M, 'a'.repeat(64), 10)],
  ['listarMidias', 'gestao_vistoria_midias', (c) => listarMidias(c, T, V)],
  ['inserirOcorrencia', 'gestao_vistoria_ocorrencias', (c) => inserirOcorrencia(c, T, { locacaoId: 'L-2026-0001', texto: 'goteira', portalUserId: 'pu' })],
  ['listarOcorrencias', 'gestao_vistoria_ocorrencias', (c) => listarOcorrencias(c, T, { locacaoId: 'L-2026-0001' })],
  ['marcarOcorrenciaVista', 'gestao_vistoria_ocorrencias', (c) => marcarOcorrenciaVista(c, T, 'o1', M)],
]

/** Insert e upsert levam o tenant na linha, não num `.eq`: o que o banco recebe é o que conta. */
function tenantNoCorpo(calls: RecordedCall[], tabela: string): boolean {
  return calls.some((c) => c.table === tabela && (c.method === 'insert' || c.method === 'upsert') && (c.args[0] as { tenant_id?: string }).tenant_id === T)
}

describe('gestao-vistoria.repository: escopo por tenant', () => {
  test.each(CASOS)('%s filtra ou grava pelo tenant do contexto', async (nome, tabela, chamar) => {
    const { client, calls } = fakeSupabase(resultadosDe(nome))
    await chamar(client as never)
    expect(hadEq(calls, tabela, 'tenant_id') || tenantNoCorpo(calls, tabela)).toBe(true)
  })

  test.each(CASOS)("%s nunca usa select('*')", async (nome, _tabela, chamar) => {
    const { client, calls } = fakeSupabase(resultadosDe(nome))
    await chamar(client as never)
    expect(calls.filter((c) => c.method === 'select' && String(c.args[0] ?? '').includes('*'))).toEqual([])
  })

  test('update e leitura por id levam o tenant junto do id (não basta o id: é uuid, mas a service role vê todos)', async () => {
    const { client, calls } = fakeSupabase(RESULTADOS)
    await marcarOcorrenciaVista(client, T, 'o1', M)
    const eqs = calls.filter((c) => c.method === 'eq').map((c) => c.args[0])
    expect(eqs).toEqual(expect.arrayContaining(['tenant_id', 'id']))
  })
})

describe('gravarVistoria: concorrência otimista', () => {
  test('filtra pela versão esperada e sobe a versão', async () => {
    const { client, calls } = fakeSupabase({ gestao_vistorias: { data: [{ id: V }], error: null } })
    expect(await gravarVistoria(client, T, vistoria(), 4)).toBe('ok')
    expect(calls).toContainEqual({ table: 'gestao_vistorias', method: 'eq', args: ['versao', 4] })
    const update = calls.find((c) => c.method === 'update')!.args[0] as Record<string, unknown>
    expect(update.versao).toBe(5)
    // A chave e o tenant não são regravados.
    expect(update).not.toHaveProperty('tenant_id')
    expect(update).not.toHaveProperty('id')
  })

  test('o que nasce com a vistoria não muda: locação, tipo, origem e entrada ficam fora do SET', async () => {
    // Um serviço que monte `{ ...atual, ...corpo }` deixaria o vistoriador virar a entrada em saída ou apontar
    // a saída para outra entrada, mudando a comparação que decide a caução.
    const { client, calls } = fakeSupabase({ gestao_vistorias: { data: [{ id: V }], error: null } })
    await gravarVistoria(client, T, vistoria(), 1)
    const update = calls.find((c) => c.method === 'update')!.args[0] as Record<string, unknown>
    for (const k of ['locacao_id', 'tipo', 'origem_id', 'entrada_id']) expect(update, k).not.toHaveProperty(k)
  })

  test('zero linhas afetadas = conflito', async () => {
    const { client } = fakeSupabase({ gestao_vistorias: { data: [], error: null } })
    expect(await gravarVistoria(client, T, vistoria(), 4)).toBe('conflito')
  })

  test('erro do banco vira 500, não conflito', async () => {
    const { client } = fakeSupabase({ gestao_vistorias: { data: null, error: { message: 'boom' } } })
    await expect(gravarVistoria(client, T, vistoria(), 4)).rejects.toMatchObject({ statusCode: 500 })
  })
})

describe('listarVistorias', () => {
  test('vistoriadorId nulo explícito devolve vazio sem consultar: o recorte do vistoriador nunca cai para «todas»', async () => {
    const { client, calls } = fakeSupabase(RESULTADOS)
    expect(await listarVistorias(client, T, { vistoriadorId: null })).toEqual([])
    expect(calls).toEqual([])
  })

  test('vistoriadorId vazio também devolve vazio: string vazia não pode virar «sem filtro»', async () => {
    const { client, calls } = fakeSupabase(RESULTADOS)
    expect(await listarVistorias(client, T, { vistoriadorId: '' })).toEqual([])
    expect(calls).toEqual([])
  })

  test('filtros viram where', async () => {
    const { client, calls } = fakeSupabase(RESULTADOS)
    const r = await listarVistorias(client, T, { estado: 'em_revisao', locacaoId: 'L-2026-0001', vistoriadorId: M })
    expect(r).toHaveLength(1)
    expect(calls).toContainEqual({ table: 'gestao_vistorias', method: 'eq', args: ['estado', 'em_revisao'] })
    expect(calls).toContainEqual({ table: 'gestao_vistorias', method: 'eq', args: ['locacao_id', 'L-2026-0001'] })
    expect(calls).toContainEqual({ table: 'gestao_vistorias', method: 'eq', args: ['vistoriador_member_id', M] })
  })
})

describe('mídias', () => {
  test('upsert da pendente não sobrescreve a linha que já existe (reenvio da fila)', async () => {
    const { client, calls } = fakeSupabase({ gestao_vistoria_midias: { data: [], error: null } })
    const r = await upsertMidiaPendente(client, T, { id: M, vistoriaId: V, locacaoId: 'L-2026-0001', alvoTipo: 'item', alvoId: 'i1', tipo: 'foto', storagePath: 'p', mime: 'image/jpeg', tamanho: 10, capturadaEm: null, enviadoPor: { tipo: 'membro', id: M } })
    expect(r).toBe('existente')
    const up = calls.find((c) => c.method === 'upsert')!
    expect(up.args[1]).toEqual({ onConflict: 'tenant_id,id', ignoreDuplicates: true })
    expect((up.args[0] as Record<string, unknown>).confirmada).toBe(false)
  })

  test('confirmar só pega a pendente e preserva a primeira recebida_em', async () => {
    const { client, calls } = fakeSupabase({ gestao_vistoria_midias: { data: null, error: null } })
    expect(await confirmarMidia(client, T, M, 'a'.repeat(64), 10)).toBeNull()
    expect(calls).toContainEqual({ table: 'gestao_vistoria_midias', method: 'eq', args: ['confirmada', false] })
  })

  test('confirmar devolve a mídia confirmada', async () => {
    const { client } = fakeSupabase({ gestao_vistoria_midias: { data: { ...midiaRow, confirmada: true, sha256: 'a'.repeat(64) }, error: null } })
    const m = await confirmarMidia(client, T, M, 'a'.repeat(64), 10)
    expect(m?.confirmada).toBe(true)
  })
})

describe('ocorrências', () => {
  test('marcar visto não troca quem viu primeiro', async () => {
    const { client, calls } = fakeSupabase({ gestao_vistoria_ocorrencias: { data: [], error: null } })
    expect(await marcarOcorrenciaVista(client, T, 'o1', M)).toBe('nao_encontrada')
    expect(calls).toContainEqual({ table: 'gestao_vistoria_ocorrencias', method: 'is', args: ['visto_em', null] })
  })

  test('lista só as não vistas quando pedido', async () => {
    const { client, calls } = fakeSupabase(RESULTADOS)
    await listarOcorrencias(client, T, { naoVistas: true })
    expect(calls).toContainEqual({ table: 'gestao_vistoria_ocorrencias', method: 'is', args: ['visto_em', null] })
  })
})
