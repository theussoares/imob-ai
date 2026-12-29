import { beforeEach, describe, expect, test, vi } from 'vitest'
import { matrizPadrao } from '~~/layers/gestao/domain/permissions'
import type { PerfilId } from '~~/layers/gestao/domain/types'
import { idDeRota } from '~~/server/utils/validate'
import { fakeSupabase, hadEq, touched } from '../helpers/fake-supabase'

/**
 * A geração de descrição pelo gestão, no endpoint de verdade. Ele usa a service role, que
 * ignora a RLS, e gasta dinheiro da plataforma: o que se cobre aqui é quem consegue chamar,
 * em nome de qual imobiliária, e que nada é publicado sem a pessoa ler.
 *
 * Dublês só nas fronteiras externas: a sessão (Supabase Auth) e o provedor de IA.
 */
const d = vi.hoisted(() => ({ ctx: null as unknown, prompts: [] as string[] }))

vi.mock('~~/server/utils/gestao-auth', async (original) => ({
  ...(await original<typeof import('~~/server/utils/gestao-auth')>()),
  requireGestaoMember: async () => d.ctx,
}))
vi.mock('~~/server/utils/ai', () => ({
  anthropicClient: () => ({}),
  gerarTexto: async (_c: unknown, o: { prompt: string }) => {
    d.prompts.push(o.prompt)
    return { texto: 'Casa clara no Centro.', inputTokens: 1, outputTokens: 1, model: 'm' }
  },
}))

const TA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const IMOVEL = '11111111-1111-4111-8111-111111111111'
const CORPO = { title: 'Casa', type: 'casa', purpose: 'venda' }

let calls: ReturnType<typeof fakeSupabase>['calls']
let corpo: unknown
let id: string

function montar(o: { ligado?: boolean; perfil?: PerfilId; imovel?: unknown; usadas?: number; reserva?: string | null } = {}) {
  const f = fakeSupabase(
    {
      tenant_features: { data: o.ligado === false ? [] : [{ feature: 'ai', enabled: true, grace_until: null }], error: null },
      properties: { data: o.imovel ?? null, error: null },
      tenants: { data: { ai_tone: 'caloroso' }, error: null },
      ai_generations: { data: null, error: null, count: o.usadas ?? 1 },
    },
    { reservar_geracao_ia: { data: o.reserva === undefined ? 'g1' : o.reserva, error: null } },
  )
  calls = f.calls
  vi.stubGlobal('serviceSupabase', () => f.client)
  const perfil = o.perfil ?? 'corretor'
  d.ctx = {
    tenant: { id: TA },
    membro: { id: 'm1', userId: 'u1', tenantId: TA, nome: 'Helena', perfil, brokerId: null },
    sessao: { perfil },
    matriz: matrizPadrao(),
  }
}

beforeEach(() => {
  d.prompts = []
  corpo = CORPO
  id = 'novo'
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readBody', async () => corpo)
  vi.stubGlobal('setHeader', () => {})
  vi.stubGlobal('getRouterParam', () => id)
  vi.stubGlobal('idDeRota', idDeRota)
  vi.stubGlobal('useRuntimeConfig', () => ({ aiModel: 'm', public: { supabaseUrl: 'https://x.supabase.co' } }))
})

type Handler = (e: unknown) => Promise<unknown>
const gerar = async () => ((await import('~~/server/api/gestao/recursos/descricao-ia/[id].post')).default as unknown as Handler)({})
const recurso = async () => ((await import('~~/server/api/gestao/recursos/descricao-ia.get')).default as unknown as Handler)({})
const codigo = (p: Promise<unknown>) => p.then(() => 200, (e) => e.statusCode as number)
const reservas = () => calls.filter((c) => c.table === 'rpc:reservar_geracao_ia').map((c) => c.args[0] as Record<string, unknown>)

describe('quem pode gerar', () => {
  test('sem o recurso contratado é 403 antes de ler o imóvel, sem confirmar que o id existe', async () => {
    montar({ ligado: false, imovel: { id: IMOVEL } })
    id = IMOVEL
    expect(await codigo(gerar())).toBe(403)
    expect(touched(calls, 'properties')).toBe(false)
    expect(reservas()).toHaveLength(0)
  })

  test('vistoriador é 403 sem tocar no banco: costuma ser terceiro e nem vê o cadastro', async () => {
    montar({ perfil: 'vistoriador' })
    expect(await codigo(gerar())).toBe(403)
    expect(calls).toHaveLength(0)
  })

  test('sem permissão de cadastrar, não gera para imóvel novo', async () => {
    montar()
    ;(d.ctx as { matriz: Record<string, Record<string, string>> }).matriz.criar!.corretor = 'nao'
    expect(await codigo(gerar())).toBe(403)
    expect(reservas()).toHaveLength(0)
  })

  test('cota esgotada é 429 e o provedor não é chamado', async () => {
    montar({ reserva: null })
    expect(await codigo(gerar())).toBe(429)
    expect(d.prompts).toHaveLength(0)
  })
})

describe('em nome de qual imobiliária', () => {
  test('imóvel de outra imobiliária é 404, com a busca filtrada pelo tenant da sessão, e não gasta cota', async () => {
    montar({ imovel: null })
    id = IMOVEL
    expect(await codigo(gerar())).toBe(404)
    expect(calls.find((c) => c.table === 'properties' && c.method === 'eq' && c.args[0] === 'tenant_id')?.args[1]).toBe(TA)
    expect(reservas()).toHaveLength(0)
  })

  test('`tenantId` no corpo é ignorado: a cota e o tom são os da sessão', async () => {
    montar()
    corpo = { ...CORPO, tenantId: TB, tenant_id: TB }
    await gerar()
    expect(reservas()).toMatchObject([{ p_tenant_id: TA, p_created_by: 'u1' }])
    expect(JSON.stringify(calls)).not.toContain(TB)
  })
})

describe('o que sai', () => {
  // Os dois caminhos: só com imóvel já cadastrado existe linha onde gravar por engano.
  test.each([['imóvel novo', 'novo'], ['imóvel cadastrado', IMOVEL]])('%s: devolve o texto e nunca grava, publicar depende de alguém ler e salvar', async (_n, rota) => {
    montar({ usadas: 40, imovel: { id: IMOVEL, tenant_id: TA, title: 'Casa', type: 'casa', purpose: 'venda', status: 'active', property_images: [] } })
    id = rota
    expect(await gerar()).toEqual({ texto: 'Casa clara no Centro.', restanteNoMes: 60 })
    expect(touched(calls, 'properties')).toBe(rota === IMOVEL)
    for (const tabela of ['properties', 'property_images']) {
      for (const m of ['update', 'insert', 'upsert', 'delete']) {
        expect(calls.some((c) => c.table === tabela && c.method === m), `${tabela}.${m}`).toBe(false)
      }
    }
  })

  test('dado interno enviado no corpo não chega ao provedor', async () => {
    montar()
    corpo = { ...CORPO, ownerName: 'Maria-interna', ownerPhone: '67999990000', location: 'Bloco-B' }
    await gerar()
    expect(d.prompts).toHaveLength(1)
    for (const s of ['Maria-interna', '67999990000', 'Bloco-B']) expect(d.prompts[0]).not.toContain(s)
  })
})

describe('GET do recurso', () => {
  test('sem o recurso, só diz que está desligado; nada sobre consumo', async () => {
    montar({ ligado: false })
    expect(await recurso()).toEqual({ ativo: false })
    expect(touched(calls, 'ai_generations')).toBe(false)
  })

  test('ligado: saldo e tom desta imobiliária', async () => {
    montar({ usadas: 97 })
    expect(await recurso()).toEqual({ ativo: true, restantes: 3, tom: 'caloroso' })
    expect(hadEq(calls, 'ai_generations', 'tenant_id')).toBe(true)
  })
})
