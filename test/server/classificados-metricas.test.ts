import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoriaSupabase } from '../helpers/memoria-supabase'
import { idDeRota } from '~~/server/utils/validate'

/**
 * Ameaças cobertas:
 *  - o painel/desempenho devolver o hash do visitante, a chave de IP ou linha por visitante (só agregado sai);
 *  - `semResultado` virar canal de texto livre (só os filtros da lista fechada, mesmo que o evento guarde mais);
 *  - meta contando clique de antes do lançamento, ou de outro tenant;
 *  - anunciante ler o desempenho do anúncio de outro (404, sem oráculo de existência).
 */
const T = 't-classificados'
const T2 = 't-outra'
const tenant = { id: T, slug: 'classificados', name: 'Classificados' }
const AGORA = new Date('2026-12-17T15:00:00.000Z')
const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const PB = '99999999-9999-4999-8999-999999999999'
const A = 'anunciante-a'
const B = 'anunciante-b'
const HASH = 'hash-secreto-do-visitante'
const IP = 'chave-ip-secreta'

const h = vi.hoisted(() => ({ db: null as any, ctx: null as any, sessao: null as unknown, param: '', query: {} as Record<string, unknown> }))

vi.mock('~~/server/utils/gestao-auth', async (orig) => ({
  ...(await orig<typeof import('~~/server/utils/gestao-auth')>()),
  requireGestaoMember: async () => h.ctx,
}))
vi.mock('~~/server/utils/entitlement', () => ({ exigirClassificados: async () => {} }))
vi.mock('~~/server/utils/classificados-auth', () => ({ requireAnunciante: async () => h.sessao }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(AGORA)
  h.param = ''
  h.query = {}
  h.sessao = { user: {}, tenant, anunciante: { id: A, criadoPor: null } }
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('getRouterParam', () => h.param)
  vi.stubGlobal('getQuery', () => h.query)
  vi.stubGlobal('serviceSupabase', () => h.db)
  vi.stubGlobal('idDeRota', idDeRota)
})
afterEach(() => vi.useRealTimers())

const painel = async () => ((await import('~~/server/api/gestao/classificados/painel.get')).default as (e: unknown) => Promise<any>)({})
const desempenho = async () => ((await import('~~/server/api/classificados/anuncios/[id]/desempenho.get')).default as (e: unknown) => Promise<any>)({})

let seq = 0
const ev = (tipo: string, dia: string, extra: Record<string, unknown> = {}) => ({
  id: ++seq, tenant_id: T, tipo, dia, property_id: null, visitante: HASH, chave_ip: IP, origem: null, referencia: null,
  filtros: null, resultados: null, caminho: null, created_at: `${dia}T12:00:00Z`, ...extra,
})
const lat = (id: string, anunciante: string, situacao: string, extra: Record<string, unknown> = {}, tenantId = T) => ({
  property_id: id, tenant_id: tenantId, anunciante_id: anunciante, situacao, whatsapp: '5567999999999', pendencia: null,
  fotos_pendentes: [], motivo_recusa: null, numero_conferido: null, numero_conferido_em: null, publicado_em: null,
  expira_em: null, saiu_do_ar_em: null, recusado_em: null, encerramento: null, pelo_site: null, ...extra,
})
const prop = (id: string) => ({
  id, tenant_id: T, code: `C${id.slice(0, 4)}`, type: 'casa', purpose: 'venda', price: 1, status: 'active',
  neighborhood: 'Centro', bedrooms: 1, bathrooms: 1, parking: 0, area: 1, description: 'x',
})

function cenario(tabelas: Record<string, Record<string, unknown>[]> = {}) {
  const m = memoriaSupabase({
    classificados_config: [], classificados_eventos: [], classificados_aparicoes: [], classificados_anuncios: [],
    classificados_anunciantes: [], properties: [], ...tabelas,
  })
  h.db = m.db
  h.ctx = { membro: { userId: 'u', perfil: 'dono' }, tenant, matriz: { admin: { dono: 'sim' } }, db: m.db }
  return m
}

describe('GET painel', () => {
  test('lancadoEm nulo: metas zeradas, lancadoEm null e o alvo da constante; o resto do painel segue', async () => {
    cenario({
      classificados_anuncios: [lat(P1, A, 'no_ar', { publicado_em: '2026-12-01T00:00:00Z' })],
      classificados_anunciantes: [{ id: A, tenant_id: T, criado_por: null }],
      classificados_eventos: [ev('clique_whatsapp', '2026-12-16')],
    })
    const r = await painel()
    expect(r.metas).toEqual({ lancadoEm: null, anunciosAtivos: 0, anunciantesSozinhos: 0, cliquesWhatsapp: 0, alvo: { anunciosAtivos: 30, anunciantesSozinhos: 10, cliquesWhatsapp: 100 } })
    expect(r.situacoes.no_ar).toBe(1)
  })

  test('com lancadoEm: cliques só a partir dele, só do tenant; anúncios ativos e anunciantes "sozinhos" (criado_por nulo, publicado desde o lançamento)', async () => {
    cenario({
      classificados_config: [{ tenant_id: T, lancado_em: '2026-12-10' }],
      classificados_anuncios: [
        lat(P1, A, 'no_ar', { publicado_em: '2026-12-11T12:00:00Z' }),
        lat(P2, B, 'no_ar', { publicado_em: '2026-12-12T12:00:00Z' }), // B foi cadastrado pela equipe: não conta como sozinho
        lat('p-antigo', 'anunciante-c', 'no_ar', { publicado_em: '2026-11-01T00:00:00Z' }), // publicado antes do lançamento
        lat('p-em-analise', 'anunciante-d', 'em_analise'),
      ],
      classificados_anunciantes: [
        { id: A, tenant_id: T, criado_por: null }, { id: B, tenant_id: T, criado_por: 'user-equipe' },
        { id: 'anunciante-c', tenant_id: T, criado_por: null }, { id: 'anunciante-d', tenant_id: T, criado_por: null },
      ],
      classificados_eventos: [
        ev('clique_whatsapp', '2026-12-09'), // antes do lançamento
        ev('clique_whatsapp', '2026-12-10', { visitante: 'v1' }),
        ev('clique_whatsapp', '2026-12-16', { visitante: 'v2' }),
        { ...ev('clique_whatsapp', '2026-12-16', { visitante: 'v3' }), tenant_id: T2 },
      ],
    })
    const r = await painel()
    expect(r.metas.lancadoEm).toBe('2026-12-10')
    expect(r.metas.cliquesWhatsapp).toBe(2)
    expect(r.metas.anunciosAtivos).toBe(2)
    expect(r.metas.anunciantesSozinhos).toBe(1)
    expect(r.situacoes).toEqual({ em_analise: 1, recusado: 0, no_ar: 3, fora_do_ar: 0, encerrado: 0 })
  })

  test('porDia (7 dias por padrão, todos os dias presentes), origens e funil agregados', async () => {
    cenario({
      classificados_eventos: [
        ev('visita', '2026-12-16', { visitante: 'v1', origem: 'instagram' }),
        ev('visita', '2026-12-16', { visitante: 'v1', origem: 'instagram' }), // mesmo visitante, mesmo dia: 1
        ev('visita', '2026-12-16', { visitante: 'v2' }),
        ev('visita', '2026-12-17', { visitante: 'v3', origem: 'instagram' }),
        ev('busca', '2026-12-16', { visitante: 'v1' }),
        ev('busca_sem_resultado', '2026-12-16', { visitante: 'v2' }),
        ev('clique_whatsapp', '2026-12-17', { visitante: 'v3', origem: 'instagram', property_id: P1 }),
        ev('visita', '2026-12-05', { visitante: 'v9' }), // fora da janela de 7 dias
        ev('cadastro_inicio', '2026-12-15', { visitante: 'v1' }), ev('cadastro_inicio', '2026-12-16', { visitante: 'v2' }),
        ev('cadastro_fotos', '2026-12-16', { visitante: 'v1' }), ev('cadastro_concluido', '2026-12-17', { visitante: 'v1' }),
      ],
    })
    const r = await painel()
    expect(r.porDia).toHaveLength(7)
    expect(r.porDia[0].dia).toBe('2026-12-11')
    expect(r.porDia[6]).toEqual({ dia: '2026-12-17', visitantes: 1, buscas: 0, cliques: 1 })
    expect(r.porDia.find((d: any) => d.dia === '2026-12-16')).toEqual({ dia: '2026-12-16', visitantes: 2, buscas: 2, cliques: 0 })
    expect(r.origens).toContainEqual({ origem: 'instagram', visitantes: 2, cliques: 1 })
    expect(r.origens).toContainEqual({ origem: 'direto', visitantes: 1, cliques: 0 })
    expect(r.funilCadastro).toEqual({ inicio: 2, fotos: 1, concluido: 1 })
  })

  test('dias=30 amplia a janela; valor fora de 7|30 é 400', async () => {
    cenario()
    h.query = { dias: '30' }
    expect((await painel()).porDia).toHaveLength(30)
    h.query = { dias: '90' }
    await expect(painel()).rejects.toMatchObject({ statusCode: 400 })
  })

  test('semResultado: só filtros da lista fechada, agrupados e ordenados; top 20; texto livre do evento nunca sai', async () => {
    const f = { purpose: 'aluguel', type: 'casa', neighborhood: 'Centro', precoMax: 1500, quartosMin: 2 }
    const eventos = [
      ev('busca_sem_resultado', '2026-12-16', { filtros: { ...f, email: 'x@y.com', texto: 'procuro apto perto da casa da Maria', telefone: '67999990000' } }),
      ev('busca_sem_resultado', '2026-12-17', { filtros: f }),
      ev('busca_sem_resultado', '2026-12-17', { filtros: { purpose: 'venda' } }),
      ...Array.from({ length: 25 }, (_, i) => ev('busca_sem_resultado', '2026-12-17', { filtros: { precoMax: 1000 + i } })),
    ]
    cenario({ classificados_eventos: eventos })
    const r = await painel()
    expect(r.semResultado).toHaveLength(20)
    expect(r.semResultado[0]).toEqual({ filtros: f, vezes: 2 })
    const texto = JSON.stringify(r)
    for (const lixo of ['x@y.com', 'Maria', '67999990000', 'telefone']) expect(texto).not.toContain(lixo)
  })

  test('nenhum hash de visitante, chave de IP ou linha por visitante no payload', async () => {
    cenario({
      classificados_eventos: [
        ev('visita', '2026-12-16'), ev('busca', '2026-12-16'), ev('clique_whatsapp', '2026-12-16', { property_id: P1 }),
        ev('busca_sem_resultado', '2026-12-16', { filtros: { purpose: 'venda' } }),
      ],
    })
    const texto = JSON.stringify(await painel())
    for (const proibido of [HASH, IP, 'visitante"', 'chave_ip', 'chaveIp']) expect(texto).not.toContain(proibido)
  })

  test('toda leitura do painel leva tenant_id', async () => {
    const m = cenario({ classificados_config: [{ tenant_id: T, lancado_em: '2026-12-10' }] })
    await painel()
    const alvo = m.consultas.filter((c) => c.table.startsWith('classificados_') || c.table === 'properties')
    expect(alvo.length).toBeGreaterThan(0)
    expect(alvo.every((c) => c.eq.tenant_id === T)).toBe(true)
  })
})

describe('GET /api/classificados/anuncios/[id]/desempenho', () => {
  test('anúncio de outro anunciante (ou de outro tenant, ou inexistente) é 404, igual ao que não existe', async () => {
    cenario({ classificados_anuncios: [lat(PB, B, 'no_ar'), lat('de-fora', A, 'no_ar', {}, T2)], properties: [prop(PB)] })
    for (const id of [PB, '33333333-3333-4333-8333-333333333333']) {
      h.param = id
      await expect(desempenho()).rejects.toMatchObject({ statusCode: 404, statusMessage: 'Anúncio não encontrado.' })
    }
  })

  test('agrega só o anúncio do dono: aparições, aberturas, cliques, taxas, origens em % e porDia', async () => {
    cenario({
      classificados_anuncios: [lat(P1, A, 'no_ar'), lat(P2, A, 'no_ar')],
      properties: [prop(P1), prop(P2)],
      classificados_aparicoes: [
        { tenant_id: T, property_id: P1, dia: '2026-12-16', total: 40 }, { tenant_id: T, property_id: P1, dia: '2026-12-17', total: 60 },
        { tenant_id: T, property_id: P1, dia: '2026-11-01', total: 999 }, // fora da janela
        { tenant_id: T, property_id: P2, dia: '2026-12-17', total: 500 }, // outro anúncio
      ],
      classificados_eventos: [
        ev('abertura', '2026-12-16', { property_id: P1, visitante: 'v1', origem: 'instagram' }),
        ev('abertura', '2026-12-16', { property_id: P1, visitante: 'v2', origem: 'instagram' }),
        ev('abertura', '2026-12-17', { property_id: P1, visitante: 'v3' }),
        ev('abertura', '2026-12-17', { property_id: P1, visitante: 'v4', origem: 'olx' }),
        ev('clique_whatsapp', '2026-12-17', { property_id: P1, visitante: 'v1' }),
        ev('abertura', '2026-12-17', { property_id: P2, visitante: 'v1' }),
      ],
    })
    h.param = P1
    const r = await desempenho()
    expect(r.aparicoes).toBe(100)
    expect(r.aberturas).toBe(4)
    expect(r.cliques).toBe(1)
    expect(r.taxaAbertura).toBeCloseTo(0.04)
    expect(r.taxaClique).toBeCloseTo(0.25)
    expect(r.origens).toEqual([{ origem: 'instagram', pct: 50 }, { origem: 'direto', pct: 25 }, { origem: 'olx', pct: 25 }])
    expect(r.porDia).toHaveLength(7)
    expect(r.porDia.find((d: any) => d.dia === '2026-12-17')).toEqual({ dia: '2026-12-17', aparicoes: 60, aberturas: 2, cliques: 1 })
  })

  test('sem aparições as taxas são 0 (nada de NaN/Infinity); payload sem hash de visitante nem IP; consultas com tenant e anúncio', async () => {
    const m = cenario({
      classificados_anuncios: [lat(P1, A, 'no_ar')], properties: [prop(P1)],
      classificados_eventos: [ev('abertura', '2026-12-17', { property_id: P1 })],
    })
    h.param = P1
    const r = await desempenho()
    expect(r.taxaAbertura).toBe(0)
    expect(r.taxaClique).toBe(0)
    const texto = JSON.stringify(r)
    expect(texto).not.toContain(HASH)
    expect(texto).not.toContain(IP)
    const eventos = m.consultas.filter((c) => c.table === 'classificados_eventos')
    expect(eventos.every((c) => c.eq.tenant_id === T && c.eq.property_id === P1)).toBe(true)
  })

  test('dias inválido é 400', async () => {
    cenario({ classificados_anuncios: [lat(P1, A, 'no_ar')], properties: [prop(P1)] })
    h.param = P1
    h.query = { dias: '5' }
    await expect(desempenho()).rejects.toMatchObject({ statusCode: 400 })
  })
})
