import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoriaSupabase } from '../helpers/memoria-supabase'
import { idDeRota } from '~~/server/utils/validate'

/**
 * Ameaças cobertas:
 *  - aprovar sem a conferência do número (ou com a conferência velha, depois de o anunciante trocar o WhatsApp);
 *  - aprovação que deixa o imóvel exposto (`active`) com o anúncio ainda fora do ar quando uma escrita cai;
 *  - recusar uma edição apagar o anúncio que está no ar, ou deixar foto pendente no bucket privado;
 *  - tirar do ar por denúncia e o anunciante reviver o golpe por `renovar`;
 *  - moderador/tenant errado vendo a fila (a fila carrega nome, e-mail e WhatsApp do anunciante);
 *  - conta criada em nome de alguém: e-mail que já tem conta, e-mail nos logs, tenant vindo do corpo;
 *  - texto do moderador (motivo) virar HTML no e-mail ao anunciante.
 */
const T = 't-classificados'
const T2 = 't-outra-imobiliaria'
const SLUG = 'classificados'
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const tenant = { id: T, slug: SLUG, name: 'Classificados', email: 'equipe@exemplo.com' }
const tenant2 = { id: T2, slug: 'outra', name: 'Outra', email: 'o@exemplo.com' }
const AGORA = new Date('2026-12-17T15:00:00.000Z')
const DIA = 24 * 60 * 60 * 1000
const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const P3 = '33333333-3333-4333-8333-333333333333'
const PX = '99999999-9999-4999-8999-999999999999'
const D1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const D2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const DE_FORA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const WHATS = '5567999999999'
const WHATS_NOVO = '5567988887777'
const BUCKET = 'classificados-pendentes'

const h = vi.hoisted(() => ({
  db: null as any,
  ctx: null as any,
  ativos: new Set<string>(),
  corpo: null as unknown,
  param: '' as string,
  params: {} as Record<string, string>,
  query: {} as Record<string, unknown>,
  sessao: null as unknown,
  avisos: [] as unknown[][],
  emails: [] as any[],
  promover: vi.fn(async (..._a: unknown[]) => {}),
  status: 200,
}))

vi.mock('~~/server/utils/gestao-auth', async (orig) => ({
  ...(await orig<typeof import('~~/server/utils/gestao-auth')>()),
  requireGestaoMember: async () => h.ctx,
}))
vi.mock('~~/server/utils/entitlement', () => ({
  exigirClassificados: async (id: string) => {
    if (!h.ativos.has(id)) throw createError({ statusCode: 404, statusMessage: 'Classificados não está ativo.' })
  },
}))
vi.mock('~~/server/utils/classificados-auth', () => ({ requireAnunciante: async () => h.sessao }))
vi.mock('~~/server/utils/classificados-aviso', () => ({ avisarModeracao: async (...a: unknown[]) => { h.avisos.push(a) } }))
vi.mock('~~/server/utils/mailer', () => ({ enviarEmail: async (m: unknown) => { h.emails.push(m); return { enviado: true, provedor: 'teste' } } }))
vi.mock('~~/server/utils/mail-sender', () => ({ remetenteDoTenant: async () => 'no-reply@exemplo.com' }))
vi.mock('~~/server/utils/portal-origin', () => ({ portalOrigin: async () => 'https://classificados.exemplo' }))
vi.mock('~~/server/utils/classificados-fotos', async (orig) => ({
  ...(await orig<typeof import('~~/server/utils/classificados-fotos')>()),
  promoverFotos: (...a: unknown[]) => h.promover(...a),
}))
vi.mock('~~/server/repositories/property.repository', async () => {
  const real = await vi.importActual<typeof import('~~/server/repositories/property.repository')>('~~/server/repositories/property.repository')
  return {
    createProperty: async (client: any, tenantId: string, input: Record<string, unknown>) => {
      const { data, error } = await client.from('properties').insert({ ...input, tenant_id: tenantId }).select('id').single()
      if (error) throw error
      return { id: data.id }
    },
    deleteProperty: vi.fn(),
    insertPropertyImages: real.insertPropertyImages,
    updatePropertyImageOrder: vi.fn(),
    deletePropertyImage: vi.fn(),
  }
})

const logs = { warn: [] as unknown[][], error: [] as unknown[][] }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(AGORA)
  h.avisos = []
  h.emails = []
  h.corpo = null
  h.param = ''
  h.params = {}
  h.query = {}
  h.promover.mockClear()
  h.ativos = new Set([T])
  logs.warn = []
  logs.error = []
  h.ctx = null
  h.sessao = { user: { email_confirmed_at: '2026-12-01T00:00:00Z' }, tenant, anunciante: { id: A, criadoPor: null } }
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readBody', async () => h.corpo)
  vi.stubGlobal('getRouterParam', (_e: unknown, nome: string) => h.params[nome] ?? h.param)
  vi.stubGlobal('getQuery', () => h.query)
  vi.stubGlobal('useTenantContext', () => tenant)
  vi.stubGlobal('serviceSupabase', () => h.db)
  vi.stubGlobal('idDeRota', idDeRota)
  vi.stubGlobal('setResponseStatus', (_e: unknown, s: number) => { h.status = s })
  vi.stubGlobal('logWarn', (...a: unknown[]) => logs.warn.push(a))
  vi.stubGlobal('logError', (...a: unknown[]) => logs.error.push(a))
})
afterEach(() => vi.useRealTimers())

const rotas: Record<string, () => Promise<{ default: unknown }>> = {
  fila: () => import('~~/server/api/gestao/classificados/fila.get'),
  conferir: () => import('~~/server/api/gestao/classificados/[id]/conferir-numero.post'),
  aprovar: () => import('~~/server/api/gestao/classificados/[id]/aprovar.post'),
  recusar: () => import('~~/server/api/gestao/classificados/[id]/recusar.post'),
  denuncias: () => import('~~/server/api/gestao/classificados/denuncias.get'),
  resolver: () => import('~~/server/api/gestao/classificados/denuncias/[id]/resolver.post'),
  anunciantes: () => import('~~/server/api/gestao/classificados/anunciantes.post'),
  anuncioEmNome: () => import('~~/server/api/gestao/classificados/anunciantes/[id]/anuncios.post'),
  acao: () => import('~~/server/api/classificados/anuncios/[id]/acao.post'),
  put: () => import('~~/server/api/classificados/anuncios/[id].put'),
  fotosEmNome: () => import('~~/server/api/gestao/classificados/anunciantes/[id]/anuncios/[propertyId]/fotos.post'),
  editarEmNome: () => import('~~/server/api/gestao/classificados/anunciantes/[id]/anuncios/[propertyId].put'),
  convite: () => import('~~/server/api/gestao/classificados/anunciantes/[id]/convite.post'),
}
const handler = async (nome: string) => (await rotas[nome]!()).default as (e: unknown) => Promise<any>

function linha(id: string, anunciante: string, situacao: string, extra: Record<string, unknown> = {}, prop: Record<string, unknown> = {}, tenantId = T) {
  return {
    anuncio: {
      property_id: id, tenant_id: tenantId, anunciante_id: anunciante, situacao, whatsapp: WHATS,
      pendencia: null, fotos_pendentes: [], motivo_recusa: null, numero_conferido: null, numero_conferido_em: null,
      publicado_em: null, expira_em: null, saiu_do_ar_em: null, recusado_em: null, encerramento: null, pelo_site: null, created_at: '2026-12-10T00:00:00Z', ...extra,
    },
    prop: {
      id, tenant_id: tenantId, code: `C${id.slice(0, 4).toUpperCase()}`, type: 'casa', purpose: 'venda', price: 100000,
      status: situacao === 'no_ar' ? 'active' : 'draft',
      neighborhood: 'Centro', bedrooms: 2, bathrooms: 1, parking: 0, area: 50, description: 'Casa antiga', title: 'Casa', ...prop,
    },
  }
}
const anunciante = (id: string, extra: Record<string, unknown> = {}, tenantId = T) => ({
  id, tenant_id: tenantId, user_id: `user-${id}`, nome: `Nome ${id}`, email: `${id}@exemplo.com`, whatsapp: WHATS,
  termos_aceitos_em: '2026-12-01T00:00:00Z', criado_por: null, consentimento_verbal_em: null, ...extra,
})

function cenario(linhas: ReturnType<typeof linha>[], extras: Record<string, Record<string, unknown>[]> = {}) {
  const m = memoriaSupabase({
    classificados_anuncios: linhas.map((l) => l.anuncio),
    properties: linhas.map((l) => l.prop),
    classificados_anunciantes: [anunciante(A), anunciante(B)],
    classificados_denuncias: [],
    tenants: [{ id: T, city: 'Campo Grande', state: 'MS' }],
    ...extras,
  })
  h.db = m.db
  h.ctx = {
    membro: { id: 'm1', userId: 'user-moderador', tenantId: T, nome: 'Moderadora', perfil: 'dono', brokerId: null },
    tenant,
    matriz: { admin: { dono: 'sim', recepcao: 'nao', corretor: 'nao', juridico: 'nao', vistoriador: 'nao' } },
    db: m.db,
  }
  return m
}
const lateral = (m: ReturnType<typeof cenario>, id: string) => m.tabelas.classificados_anuncios!.find((r) => r.property_id === id)!
const imovel = (m: ReturnType<typeof cenario>, id: string) => m.tabelas.properties!.find((r) => r.id === id)!
const pend = (campos: Record<string, unknown> = {}, fotos: unknown = null) => ({ campos, fotos, enviadaEm: '2026-12-15T00:00:00Z' })
const arquivo = (id: string, nome: string) => `${SLUG}/${id}/${nome}`
/**
 * O corpo que a fila manda ao conferir e aprovar: a assinatura do anúncio como ele está AGORA no banco, ou seja, o
 * moderador viu a versão atual. Teste que simula mudança no meio muda o banco depois desta chamada.
 */
async function assinar(id: string = h.param) {
  const { buscarAnuncio } = await import('~~/server/repositories/classificados.repository')
  const { assinaturaDeModeracao } = await import('~~/server/utils/classificados-moderacao')
  const a = await buscarAnuncio(h.db, T, id)
  h.corpo = { ...(h.corpo ?? {}), assinatura: a ? assinaturaDeModeracao(a) : 'nenhuma' }
}

describe('permissão e tenant', () => {
  test('perfil sem a permissão admin é 403 e membro de outra imobiliária (sem o recurso) é 404: nunca a fila', async () => {
    cenario([linha(P1, A, 'em_analise')])
    h.ctx.membro.perfil = 'recepcao'
    await expect((await handler('fila'))({})).rejects.toMatchObject({ statusCode: 403 })

    h.ctx.membro.perfil = 'dono'
    h.ctx = { ...h.ctx, tenant: tenant2, membro: { ...h.ctx.membro, tenantId: T2 } }
    await expect((await handler('fila'))({})).rejects.toMatchObject({ statusCode: 404 })
  })

  test('mesmo com o recurso ligado, a fila do outro tenant nunca traz anúncio de T (o where tem tenant_id)', async () => {
    const m = cenario([linha(P1, A, 'em_analise')])
    h.ativos.add(T2)
    h.ctx = { ...h.ctx, tenant: tenant2, membro: { ...h.ctx.membro, tenantId: T2 } }
    expect(await (await handler('fila'))({})).toEqual([])
    expect(m.consultas.filter((c) => c.table === 'classificados_anuncios').every((c) => c.eq.tenant_id === T2)).toBe(true)
  })

  test('aprovar/recusar/conferir um anúncio de outro tenant é 404 e não escreve', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS }, {}, T)])
    h.ativos.add(T2)
    h.ctx = { ...h.ctx, tenant: tenant2, membro: { ...h.ctx.membro, tenantId: T2 } }
    h.param = P1
    h.corpo = { motivo: 'x' }
    for (const r of ['aprovar', 'recusar', 'conferir']) {
      await expect((await handler(r))({})).rejects.toMatchObject({ statusCode: 404 })
    }
    expect(lateral(m, P1).situacao).toBe('em_analise')
    expect(imovel(m, P1).status).toBe('draft')
  })
})

describe('GET fila', () => {
  test('traz o anunciante (nome, e-mail, WhatsApp) e URLs assinadas das fotos pendentes; só o que espera moderação', async () => {
    const f = arquivo(P1, 'a.jpg')
    const m = cenario([
      linha(P1, A, 'em_analise', { pendencia: pend({}, [{ origem: 'pendente', path: f, pathSm: arquivo(P1, 'a@sm.jpg') }]) }),
      linha(P2, B, 'no_ar', { pendencia: pend({ description: 'nova' }) }),
      linha(P3, B, 'no_ar'),
    ])
    for (const c of [f, arquivo(P1, 'a@sm.jpg')]) await m.db.storage.from(BUCKET).upload(c, Buffer.from([1]))
    const r = await (await handler('fila'))({})
    expect(r.map((a: any) => a.propertyId).sort()).toEqual([P1, P2])
    const a1 = r.find((a: any) => a.propertyId === P1)
    expect(a1.anunciante).toEqual({ id: A, nome: `Nome ${A}`, email: `${A}@exemplo.com`, whatsapp: WHATS, aguardaAssumir: false })
    expect(a1.fotosPendentes[0].url).toContain('?sig')
    expect(a1).not.toHaveProperty('tenant_id')
  })

  test('conta criada em nome do dono e ainda não assumida vem marcada (a tela oferece "Reenviar convite")', async () => {
    cenario([linha(P1, A, 'em_analise')], {
      classificados_anunciantes: [anunciante(A, { criado_por: 'user-moderador', termos_aceitos_em: null })],
    })
    const r = await (await handler('fila'))({})
    expect(r[0].anunciante.aguardaAssumir).toBe(true)
  })
})

describe('POST [id]/conferir-numero', () => {
  test('grava o WhatsApp EFETIVO (o da pendência, se houver) e a data', async () => {
    const m = cenario([linha(P1, A, 'no_ar', { pendencia: pend({ whatsapp: WHATS_NOVO }) })])
    h.param = P1
    await assinar()
    await (await handler('conferir'))({})
    expect(lateral(m, P1).numero_conferido).toBe(WHATS_NOVO)
    expect(lateral(m, P1).numero_conferido_em).toBe(AGORA.toISOString())
  })
})

describe('POST [id]/aprovar', () => {
  test('sem número conferido é 409 e nada muda', async () => {
    const m = cenario([linha(P1, A, 'em_analise')])
    h.param = P1
    await assinar()
    await expect((await handler('aprovar'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(lateral(m, P1).situacao).toBe('em_analise')
    expect(imovel(m, P1).status).toBe('draft')
    expect(h.emails).toHaveLength(0)
  })

  test('com o número conferido: no_ar, imóvel active, publicadoEm e expiraEm = +30 dias, e-mail ao anunciante', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS })])
    h.param = P1
    await assinar()
    const r = await (await handler('aprovar'))({})
    expect(r.situacao).toBe('no_ar')
    expect(lateral(m, P1).situacao).toBe('no_ar')
    expect(lateral(m, P1).publicado_em).toBe(AGORA.toISOString())
    expect(lateral(m, P1).expira_em).toBe(new Date(AGORA.getTime() + 30 * DIA).toISOString())
    expect(imovel(m, P1).status).toBe('active')
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0].para).toBe(`${A}@exemplo.com`)
    expect(h.emails[0].assunto).toContain('Classificados')
    expect(h.emails[0].html).toContain('C1111')
    expect(h.emails[0].html).toContain('https://classificados.exemplo')
  })

  test('republicar mantém o publicadoEm de antes (a primeira aprovação é a que vale)', async () => {
    const m = cenario([linha(P1, A, 'no_ar', { numero_conferido: WHATS, publicado_em: '2026-11-01T00:00:00Z', pendencia: pend({ description: 'nova' }) })])
    h.param = P1
    await assinar()
    await (await handler('aprovar'))({})
    expect(lateral(m, P1).publicado_em).toBe('2026-11-01T00:00:00Z')
  })

  test('número conferido, anunciante troca o WhatsApp na pendência, aprovar → 409 (a conferência velha não vale)', async () => {
    const m = cenario([linha(P1, A, 'no_ar', { numero_conferido: WHATS, pendencia: pend({ whatsapp: WHATS_NOVO }) })])
    h.param = P1
    await assinar()
    await expect((await handler('aprovar'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(lateral(m, P1).whatsapp).toBe(WHATS)
    expect(lateral(m, P1).pendencia).not.toBeNull()
  })

  test('aprova a edição: campos na property, WhatsApp na lateral, fotos pelo plano da pendência com o slug do CONTEXTO, pendência zerada', async () => {
    const plano = [{ origem: 'pendente', path: arquivo(P1, 'n.jpg'), pathSm: arquivo(P1, 'n@sm.jpg') }]
    const m = cenario([linha(P1, A, 'no_ar', {
      numero_conferido: WHATS_NOVO, publicado_em: '2026-11-01T00:00:00Z',
      pendencia: pend({ description: 'Casa reformada', whatsapp: WHATS_NOVO, bedrooms: 3 }, plano),
      fotos_pendentes: [plano[0]!.path, plano[0]!.pathSm],
    })])
    h.param = P1
    h.corpo = { slug: 'invasor', tenantId: T2 }
    await assinar()
    await (await handler('aprovar'))({})
    expect(h.promover).toHaveBeenCalledWith(m.db, T, SLUG, P1, plano)
    expect(imovel(m, P1).description).toBe('Casa reformada')
    expect(imovel(m, P1).bedrooms).toBe(3)
    expect(imovel(m, P1).title).toContain('3 quartos')
    expect(lateral(m, P1).whatsapp).toBe(WHATS_NOVO)
    expect(lateral(m, P1).pendencia).toBeNull()
    expect(lateral(m, P1).fotos_pendentes).toEqual([])
    expect(lateral(m, P1).situacao).toBe('no_ar')
  })

  test('falha ao gravar a situação deixa o imóvel ESCONDIDO (draft), nunca exposto sem estar no ar', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS })])
    const from = m.db.from
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_anuncios') {
        c.update = () => { throw new Error('banco caiu') }
      }
      return c
    }
    h.param = P1
    await assinar()
    await expect((await handler('aprovar'))({})).rejects.toThrow('banco caiu')
    expect(imovel(m, P1).status).toBe('draft')
  })

  test('falha no e-mail é logada sem dado pessoal e não desfaz a aprovação', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS })])
    const mailer = await import('~~/server/utils/mailer')
    vi.spyOn(mailer, 'enviarEmail').mockRejectedValueOnce(new Error(`smtp recusou ${A}@exemplo.com`))
    h.param = P1
    await assinar()
    const r = await (await handler('aprovar'))({})
    expect(r.situacao).toBe('no_ar')
    expect(lateral(m, P1).situacao).toBe('no_ar')
    const todo = JSON.stringify(logs)
    expect(logs.error.length + logs.warn.length).toBeGreaterThan(0)
    expect(todo).not.toContain('@exemplo.com')
  })

  test('anúncio recusado ou encerrado não é aprovável: 409', async () => {
    cenario([linha(P1, A, 'recusado', { numero_conferido: WHATS }), linha(P2, A, 'encerrado', { numero_conferido: WHATS })])
    for (const id of [P1, P2]) {
      h.param = id
      await assinar()
      await expect((await handler('aprovar'))({})).rejects.toMatchObject({ statusCode: 409 })
    }
  })
})

describe('POST [id]/recusar', () => {
  test('sem motivo, só espaços ou com mais de 500 caracteres é 400', async () => {
    const m = cenario([linha(P1, A, 'em_analise')])
    h.param = P1
    for (const motivo of [undefined, '   ', 'x'.repeat(501), 42]) {
      h.corpo = { motivo }
      await expect((await handler('recusar'))({})).rejects.toMatchObject({ statusCode: 400 })
    }
    expect(lateral(m, P1).situacao).toBe('em_analise')
  })

  test('anúncio novo: vira recusado com recusadoEm e motivo; e-mail com o motivo ESCAPADO', async () => {
    const m = cenario([linha(P1, A, 'em_analise')])
    h.param = P1
    h.corpo = { motivo: 'Foto de outro <script>alert(1)</script> imóvel' }
    const r = await (await handler('recusar'))({})
    expect(r.situacao).toBe('recusado')
    expect(lateral(m, P1).situacao).toBe('recusado')
    expect(lateral(m, P1).recusado_em).toBe(AGORA.toISOString())
    expect(lateral(m, P1).motivo_recusa).toContain('Foto de outro')
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0].html).not.toContain('<script>')
    expect(h.emails[0].html).toContain('&lt;script&gt;')
  })

  test('edição de anúncio no ar: continua no ar, pendência zerada, imóvel intacto e fotos pendentes apagadas do bucket', async () => {
    const f = arquivo(P1, 'n.jpg')
    const m = cenario([linha(P1, A, 'no_ar', {
      publicado_em: '2026-11-01T00:00:00Z',
      pendencia: pend({ description: 'golpe' }, [{ origem: 'pendente', path: f, pathSm: f }]), fotos_pendentes: [f],
    })])
    for (const c of [f, arquivo(P1, 'solta.jpg')]) await m.db.storage.from(BUCKET).upload(c, Buffer.from([1]))
    h.param = P1
    h.corpo = { motivo: 'Descrição com telefone' }
    const r = await (await handler('recusar'))({})
    expect(r.situacao).toBe('no_ar')
    expect(lateral(m, P1).situacao).toBe('no_ar')
    expect(lateral(m, P1).pendencia).toBeNull()
    expect(lateral(m, P1).fotos_pendentes).toEqual([])
    expect(lateral(m, P1).recusado_em).toBeNull()
    expect(imovel(m, P1).status).toBe('active')
    expect(imovel(m, P1).description).toBe('Casa antiga')
    expect(m.noBucket(BUCKET)).toEqual([])
    expect(h.emails).toHaveLength(1)
  })

  test('anúncio no ar SEM pendência não é recusável (o caminho é denúncia): 409', async () => {
    cenario([linha(P1, A, 'no_ar')])
    h.param = P1
    h.corpo = { motivo: 'x' }
    await expect((await handler('recusar'))({})).rejects.toMatchObject({ statusCode: 409 })
  })
})

describe('denúncias', () => {
  const denuncia = (id: string, propertyId: string, extra: Record<string, unknown> = {}, tenantId = T) => ({
    id, tenant_id: tenantId, property_id: propertyId, motivo: 'golpe', texto: 'pede dinheiro antes', resolvida_em: null, created_at: '2026-12-16T00:00:00Z', ...extra,
  })

  test('GET lista só as abertas do tenant, com o código do anúncio', async () => {
    cenario([linha(P1, A, 'no_ar'), linha(P2, B, 'no_ar')], {
      classificados_denuncias: [denuncia(D1, P1), denuncia(D2, P2, { resolvida_em: '2026-12-16T01:00:00Z' }), denuncia('ffffffff-ffff-4fff-8fff-ffffffffffff', PX, {}, T2)],
    })
    const r = await (await handler('denuncias'))({})
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ id: D1, propertyId: P1, motivo: 'golpe', texto: 'pede dinheiro antes' })
    expect(r[0].code).toBeTruthy()
    expect(r[0]).not.toHaveProperty('tenant_id')
  })

  test('tirar do ar: imóvel sai de active, anúncio vira RECUSADO (não fora_do_ar) e `renovar` do anunciante é recusado com 409', async () => {
    const m = cenario([linha(P1, A, 'no_ar', { publicado_em: '2026-11-01T00:00:00Z', expira_em: '2026-12-30T00:00:00Z' })], {
      classificados_denuncias: [denuncia(D1, P1)],
    })
    h.param = D1
    h.corpo = { desfecho: 'tirar_do_ar' }
    await (await handler('resolver'))({})
    expect(imovel(m, P1).status).toBe('draft')
    expect(lateral(m, P1).situacao).toBe('recusado')
    expect(lateral(m, P1).recusado_em).toBe(AGORA.toISOString())
    expect(lateral(m, P1).motivo_recusa).toBeTruthy()
    expect(m.tabelas.classificados_denuncias![0]!.resolvida_em).toBe(AGORA.toISOString())

    h.param = P1
    h.corpo = { acao: 'renovar' }
    await expect((await handler('acao'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(imovel(m, P1).status).toBe('draft')
  })

  test('tirar do ar também alcança o anúncio fora_do_ar que já foi publicado (senão renovar o reviveria)', async () => {
    const m = cenario([linha(P1, A, 'fora_do_ar', { publicado_em: '2026-11-01T00:00:00Z' })], { classificados_denuncias: [denuncia(D1, P1)] })
    h.param = D1
    h.corpo = { desfecho: 'tirar_do_ar' }
    await (await handler('resolver'))({})
    expect(lateral(m, P1).situacao).toBe('recusado')
  })

  test('tirar do ar descarta a edição pendente e as fotos pendentes', async () => {
    const f = arquivo(P1, 'n.jpg')
    const m = cenario([linha(P1, A, 'no_ar', { publicado_em: '2026-11-01T00:00:00Z', pendencia: pend({}, [{ origem: 'pendente', path: f, pathSm: f }]), fotos_pendentes: [f] })], {
      classificados_denuncias: [denuncia(D1, P1)],
    })
    await m.db.storage.from(BUCKET).upload(f, Buffer.from([1]))
    h.param = D1
    h.corpo = { desfecho: 'tirar_do_ar' }
    await (await handler('resolver'))({})
    expect(lateral(m, P1).pendencia).toBeNull()
    expect(m.noBucket(BUCKET)).toEqual([])
  })

  test('manter: o anúncio fica como está e só a denúncia é resolvida', async () => {
    const m = cenario([linha(P1, A, 'no_ar', { publicado_em: '2026-11-01T00:00:00Z' })], { classificados_denuncias: [denuncia(D1, P1)] })
    h.param = D1
    h.corpo = { desfecho: 'manter' }
    await (await handler('resolver'))({})
    expect(lateral(m, P1).situacao).toBe('no_ar')
    expect(imovel(m, P1).status).toBe('active')
    expect(m.tabelas.classificados_denuncias![0]!.resolvida_em).toBe(AGORA.toISOString())
  })

  test('desfecho inválido é 400; denúncia de outro tenant ou já resolvida não é tocada', async () => {
    const m = cenario([linha(P1, A, 'no_ar')], {
      classificados_denuncias: [denuncia(D1, P1, {}, T2), denuncia(D2, P1, { resolvida_em: '2026-12-01T00:00:00Z' })],
    })
    h.param = D1
    h.corpo = { desfecho: 'apagar_tudo' }
    await expect((await handler('resolver'))({})).rejects.toMatchObject({ statusCode: 400 })
    h.corpo = { desfecho: 'tirar_do_ar' }
    await expect((await handler('resolver'))({})).rejects.toMatchObject({ statusCode: 404 })
    h.param = D2
    await expect((await handler('resolver'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(lateral(m, P1).situacao).toBe('no_ar')
  })
})

describe('renovar com edição pendente', () => {
  test('a pendência de um fora_do_ar entra na fila ao renovar: avisa a moderação', async () => {
    cenario([linha(P1, A, 'fora_do_ar', { publicado_em: '2026-11-01T00:00:00Z', numero_conferido: WHATS, pendencia: pend({ description: 'nova' }) })])
    h.param = P1
    h.corpo = { acao: 'renovar' }
    await (await handler('acao'))({})
    expect(h.avisos).toEqual([[tenant, 'edicao', P1]])
  })

  test('renovar sem pendência não avisa ninguém', async () => {
    cenario([linha(P1, A, 'fora_do_ar', { publicado_em: '2026-11-01T00:00:00Z', numero_conferido: WHATS })])
    h.param = P1
    h.corpo = { acao: 'renovar' }
    await (await handler('acao'))({})
    expect(h.avisos).toHaveLength(0)
  })
})

describe('POST anunciantes (cadastro em nome)', () => {
  const CORPO = { nome: 'Dona Maria', email: 'Maria@Exemplo.com', whatsapp: '(67) 99999-9999', consentimentoVerbal: true }
  function comAuth(m: ReturnType<typeof cenario>, resposta: { data?: unknown; error?: unknown; criadoEm?: string } = {}) {
    const generateLink = vi.fn(async (_a: unknown) =>
      resposta.error
        ? { data: { user: null, properties: null }, error: resposta.error }
        : { data: { user: { id: 'user-novo', created_at: resposta.criadoEm ?? new Date().toISOString() }, properties: { hashed_token: 'tok123', verification_type: 'invite' } }, error: null })
    const deleteUser = vi.fn(async () => ({ error: null }))
    m.db.auth = { admin: { generateLink, deleteUser } }
    return { generateLink, deleteUser }
  }

  test('cria o usuário por convite, o anunciante com criadoPor do moderador e consentimento verbal, e manda o e-mail de assumir', async () => {
    const m = cenario([])
    const auth = comAuth(m)
    h.corpo = { ...CORPO, tenantId: T2, criadoPor: 'outro' }
    const r = await (await handler('anunciantes'))({})
    expect(h.status).toBe(201)
    expect(auth.generateLink).toHaveBeenCalledWith(expect.objectContaining({ type: 'invite', email: 'maria@exemplo.com' }))
    const novo = m.tabelas.classificados_anunciantes!.find((a) => a.user_id === 'user-novo')!
    expect(novo).toMatchObject({
      tenant_id: T, nome: 'Dona Maria', email: 'maria@exemplo.com', whatsapp: '5567999999999',
      criado_por: 'user-moderador', consentimento_verbal_em: AGORA.toISOString(), termos_aceitos_em: null,
    })
    expect(r.anunciante.id).toBe(novo.id)
    expect(JSON.stringify(r)).not.toContain('tok123')
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0].para).toBe('maria@exemplo.com')
    expect(h.emails[0].html).toContain('https://classificados.exemplo/anunciar/assumir')
    expect(h.emails[0].html).toContain('tok123')
  })

  test('sem consentimentoVerbal true, nome, e-mail ou WhatsApp válidos: 400 e nada é criado', async () => {
    const m = cenario([])
    const auth = comAuth(m)
    for (const mudanca of [{ consentimentoVerbal: false }, { consentimentoVerbal: 'sim' }, { nome: ' ' }, { email: 'sem-arroba' }, { whatsapp: '9999' }]) {
      h.corpo = { ...CORPO, ...mudanca }
      await expect((await handler('anunciantes'))({})).rejects.toMatchObject({ statusCode: 400 })
    }
    expect(auth.generateLink).not.toHaveBeenCalled()
    expect(m.tabelas.classificados_anunciantes).toHaveLength(2)
  })

  test('e-mail que já pertence a um usuário (de outro papel, inclusive) é 409, sem anunciante, sem e-mail e sem o e-mail nos logs', async () => {
    const m = cenario([])
    const auth = comAuth(m, { error: { code: 'email_exists', message: 'A user with this email address has already been registered' } })
    h.corpo = CORPO
    await expect((await handler('anunciantes'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(m.tabelas.classificados_anunciantes).toHaveLength(2)
    expect(h.emails).toHaveLength(0)
    expect(auth.deleteUser).not.toHaveBeenCalled()
    expect(JSON.stringify(logs).toLowerCase()).not.toContain('maria@exemplo.com')
  })

  test('falha ao gravar o anunciante desfaz o usuário recém-criado (conta presa no Auth) e não loga o e-mail', async () => {
    const m = cenario([])
    const auth = comAuth(m)
    const from = m.db.from
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_anunciantes') c.insert = () => { throw new Error('boom maria@exemplo.com') }
      return c
    }
    h.corpo = CORPO
    await expect((await handler('anunciantes'))({})).rejects.toMatchObject({ statusCode: 500 })
    expect(auth.deleteUser).toHaveBeenCalledWith('user-novo')
    expect(h.emails).toHaveLength(0)
    expect(JSON.stringify(logs).toLowerCase()).not.toContain('maria@exemplo.com')
  })

  test('e-mail que não saiu não derruba o cadastro: resposta diz emailEnviado false e nunca traz o link', async () => {
    const m = cenario([])
    comAuth(m)
    const mailer = await import('~~/server/utils/mailer')
    vi.spyOn(mailer, 'enviarEmail').mockRejectedValueOnce(new Error('smtp'))
    h.corpo = CORPO
    const r = await (await handler('anunciantes'))({})
    expect(r.emailEnviado).toBe(false)
    expect(JSON.stringify(r)).not.toContain('tok123')
  })
})

describe('POST anunciantes/[id]/anuncios (cadastro assistido do anúncio)', () => {
  const CAMPOS = { purpose: 'venda', type: 'casa', price: 250000, neighborhood: 'Centro', bedrooms: 2, bathrooms: 1, parking: 1, area: 80, description: 'Casa ampla', whatsapp: '(67) 99999-9999' }

  test('cria em análise no tenant do moderador para o anunciante da URL, mesmo sem e-mail confirmado nem aceite dos termos', async () => {
    const m = cenario([], {
      classificados_anunciantes: [anunciante(A, { termos_aceitos_em: null, criado_por: 'user-moderador' })],
    })
    h.param = A
    h.corpo = { campos: CAMPOS, fotos: [], tenantId: T2, anuncianteId: B }
    const r = await (await handler('anuncioEmNome'))({})
    expect(h.status).toBe(201)
    expect(r.situacao).toBe('em_analise')
    const l = m.tabelas.classificados_anuncios![0]!
    expect(l).toMatchObject({ tenant_id: T, anunciante_id: A, situacao: 'em_analise', whatsapp: '5567999999999' })
    expect(m.tabelas.properties![0]!.status).toBe('draft')
    expect(h.avisos).toHaveLength(1)
  })

  test('anunciante de outro tenant ou inexistente é 404; o limite de 3 também vale (409)', async () => {
    cenario([linha(P1, A, 'no_ar'), linha(P2, A, 'no_ar'), linha(P3, A, 'em_analise')], {
      classificados_anunciantes: [anunciante(A), anunciante(DE_FORA, {}, T2)],
    })
    h.corpo = { campos: CAMPOS, fotos: [] }
    h.param = DE_FORA
    await expect((await handler('anuncioEmNome'))({})).rejects.toMatchObject({ statusCode: 404 })
    h.param = A
    await expect((await handler('anuncioEmNome'))({})).rejects.toMatchObject({ statusCode: 409 })
  })
})

describe('convite em nome: nunca apaga nem reaproveita usuário que este fluxo não criou', () => {
  const CORPO = { nome: 'Dona Maria', email: 'maria@exemplo.com', whatsapp: '(67) 99999-9999', consentimentoVerbal: true }
  function auth(m: ReturnType<typeof cenario>, criadoEm?: string) {
    const generateLink = vi.fn(async (_a: unknown) => ({
      data: { user: { id: 'user-existente', created_at: criadoEm ?? new Date().toISOString() }, properties: { hashed_token: 'tok', verification_type: 'invite' } },
      error: null,
    }))
    const deleteUser = vi.fn(async () => ({ error: null }))
    m.db.auth = { admin: { generateLink, deleteUser } }
    return { generateLink, deleteUser }
  }

  test('usuário não confirmado que já existia (convite do GoTrue devolve o id dele): 409, sem anunciante, sem e-mail e sem deleteUser', async () => {
    const m = cenario([])
    const a = auth(m, '2026-12-01T00:00:00.000Z')
    h.corpo = CORPO
    await expect((await handler('anunciantes'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(a.deleteUser).not.toHaveBeenCalled()
    expect(m.tabelas.classificados_anunciantes).toHaveLength(2)
    expect(h.emails).toHaveLength(0)
  })

  test('usuário existente + falha ao gravar o anunciante: deleteUser NÃO é chamado (era o do primeiro convite)', async () => {
    const m = cenario([])
    const a = auth(m, '2026-12-01T00:00:00.000Z')
    const from = m.db.from
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_anunciantes') c.insert = () => { throw new Error('duplicado') }
      return c
    }
    h.corpo = CORPO
    await expect((await handler('anunciantes'))({})).rejects.toBeTruthy()
    expect(a.deleteUser).not.toHaveBeenCalled()
  })

  test('repetir o convite de um anunciante deste tenant (e-mail não saiu na 1ª vez) é 409 e não toca no registro nem no Auth', async () => {
    const m = cenario([], { classificados_anunciantes: [anunciante(A, { email: 'maria@exemplo.com', criado_por: 'user-moderador', termos_aceitos_em: null })] })
    const a = auth(m)
    h.corpo = CORPO
    await expect((await handler('anunciantes'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(a.generateLink).not.toHaveBeenCalled()
    expect(a.deleteUser).not.toHaveBeenCalled()
    expect(m.tabelas.classificados_anunciantes).toHaveLength(1)
  })

  /**
   * Ameaça (M1 da revisão / L6 da auditoria): o proprietário se cadastra pelo site e, menos de 10 s depois, a equipe
   * cadastra o mesmo e-mail. O convite devolve o usuário recém-criado, que parece "meu" pela janela de 10 s; o insert
   * bate no índice único e o rollback antigo apagava a conta que o proprietário acabou de criar. `temOutroPapel` não
   * olha o próprio tenant, então a guarda é o 23505 e a busca do anunciante deste tenant.
   */
  test.each([
    ['23505 no insert', { code: '23505', message: 'duplicate key' }],
    ['outro erro, com a linha deste tenant já gravada por quem correu junto', { message: 'timeout' }],
  ])('usuário recém-criado que já é anunciante deste tenant (%s): não é apagado', async (_n, erro) => {
    const m = cenario([], { classificados_anunciantes: [anunciante(A, { user_id: 'user-existente', email: 'outro@exemplo.com' })] })
    const a = auth(m)
    const from = m.db.from
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_anunciantes') c.insert = () => ({ select: () => ({ single: async () => ({ data: null, error: erro }) }) })
      return c
    }
    h.corpo = CORPO
    await expect((await handler('anunciantes'))({})).rejects.toBeTruthy()
    expect(a.deleteUser).not.toHaveBeenCalled()
    expect(m.tabelas.classificados_anunciantes).toHaveLength(1)
  })

  test('usuário recém-criado que, por corrida, já tem outro papel (temOutroPapel) não é apagado no rollback', async () => {
    const m = cenario([], { gestao_members: [{ user_id: 'user-existente', tenant_id: T2 }] })
    const a = auth(m)
    const from = m.db.from
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_anunciantes') c.insert = () => { throw new Error('boom') }
      return c
    }
    h.corpo = CORPO
    await expect((await handler('anunciantes'))({})).rejects.toBeTruthy()
    expect(a.deleteUser).not.toHaveBeenCalled()
  })
})

/**
 * B11: o convite de assumir conta é de uso único e expira, e a spec diz "expirou, gera outro". Não havia como: a tela
 * mandava "pedir o reenvio ao suporte", que não existe. O reenvio é da equipe (mesma permissão da moderação), só para
 * conta criada em nome do dono e ainda não assumida, e o link nunca volta na resposta.
 */
describe('POST anunciantes/[id]/convite (reenviar o convite de assumir conta)', () => {
  const EM_NOME = { criado_por: 'user-moderador', termos_aceitos_em: null, consentimento_verbal_em: '2026-12-10T00:00:00Z' }
  function comAuth(m: ReturnType<typeof cenario>, o: { userId?: string; erro?: unknown } = {}) {
    const generateLink = vi.fn(async (_a: unknown) =>
      o.erro
        ? { data: { user: null, properties: null }, error: o.erro }
        : { data: { user: { id: o.userId ?? `user-${A}`, created_at: '2026-12-10T00:00:00Z' }, properties: { hashed_token: 'tok-novo', verification_type: 'invite' } }, error: null })
    const deleteUser = vi.fn(async () => ({ error: null }))
    m.db.auth = { admin: { generateLink, deleteUser } }
    return { generateLink, deleteUser }
  }

  test('gera um convite novo para o e-mail do anunciante e manda o e-mail de assumir; o link não volta na resposta', async () => {
    const m = cenario([], { classificados_anunciantes: [anunciante(A, EM_NOME)] })
    const a = comAuth(m)
    h.params = { id: A }
    h.corpo = { email: 'outro@golpe.com', tenantId: T2 }
    const r = await (await handler('convite'))({})
    expect(a.generateLink).toHaveBeenCalledWith(expect.objectContaining({ type: 'invite', email: `${A}@exemplo.com` }))
    expect(r).toEqual({ emailEnviado: true })
    expect(JSON.stringify(r)).not.toContain('tok-novo')
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0].para).toBe(`${A}@exemplo.com`)
    expect(h.emails[0].html).toContain('https://classificados.exemplo/anunciar/assumir')
    expect(h.emails[0].html).toContain('tok-novo')
    expect(a.deleteUser).not.toHaveBeenCalled()
  })

  test('conta já assumida (termos aceitos) ou criada pelo próprio anunciante: 409, sem Auth e sem e-mail', async () => {
    for (const extra of [{ ...EM_NOME, termos_aceitos_em: '2026-12-12T00:00:00Z' }, { criado_por: null }]) {
      const m = cenario([], { classificados_anunciantes: [anunciante(A, extra)] })
      const a = comAuth(m)
      h.params = { id: A }
      await expect((await handler('convite'))({})).rejects.toMatchObject({ statusCode: 409 })
      expect(a.generateLink).not.toHaveBeenCalled()
      expect(h.emails).toHaveLength(0)
    }
  })

  test('usuário já confirmado no Auth (email_exists) ou id diferente do anunciante: 409 e nenhum e-mail', async () => {
    for (const o of [{ erro: { code: 'email_exists', message: 'already registered' } }, { userId: 'user-de-outra-pessoa' }]) {
      const m = cenario([], { classificados_anunciantes: [anunciante(A, EM_NOME)] })
      comAuth(m, o)
      h.emails = []
      h.params = { id: A }
      await expect((await handler('convite'))({})).rejects.toMatchObject({ statusCode: 409 })
      expect(h.emails).toHaveLength(0)
    }
  })

  test('anunciante de outro tenant é 404 (o tenant vem do contexto, não da URL nem do corpo)', async () => {
    const m = cenario([], { classificados_anunciantes: [anunciante(DE_FORA, EM_NOME, T2)] })
    const a = comAuth(m)
    h.params = { id: DE_FORA }
    h.corpo = { tenantId: T2 }
    await expect((await handler('convite'))({})).rejects.toMatchObject({ statusCode: 404 })
    expect(a.generateLink).not.toHaveBeenCalled()
  })

  test('perfil sem a permissão de moderação é 403', async () => {
    const m = cenario([], { classificados_anunciantes: [anunciante(A, EM_NOME)] })
    const a = comAuth(m)
    h.ctx.membro.perfil = 'recepcao'
    h.params = { id: A }
    await expect((await handler('convite'))({})).rejects.toMatchObject({ statusCode: 403 })
    expect(a.generateLink).not.toHaveBeenCalled()
  })
})

describe('anúncio removido por abuso que o anunciante reenvia', () => {
  test('a fila mostra a marca removidoPorAbusoEm mesmo depois da edição limpar motivo e data da recusa', async () => {
    const m = cenario([linha(P1, A, 'no_ar', { publicado_em: '2026-11-01T00:00:00Z' })], {
      classificados_denuncias: [{ id: D1, tenant_id: T, property_id: P1, motivo: 'golpe', texto: null, resolvida_em: null, created_at: '2026-12-16T00:00:00Z' }],
    })
    h.param = D1
    h.corpo = { desfecho: 'tirar_do_ar' }
    await (await handler('resolver'))({})
    expect(lateral(m, P1).removido_por_abuso_em).toBe(AGORA.toISOString())

    h.param = P1
    h.corpo = { campos: { description: 'Casa reformada, agora é outra' } }
    await (await handler('put'))({})
    expect(lateral(m, P1).situacao).toBe('em_analise')
    expect(lateral(m, P1).recusado_em).toBeNull()

    const fila = await (await handler('fila'))({})
    expect(fila.find((a: any) => a.propertyId === P1).removidoPorAbusoEm).toBe(AGORA.toISOString())
  })

  test('quando o moderador aprova, a marca some', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS, removido_por_abuso_em: '2026-12-10T00:00:00Z' })])
    h.param = P1
    await assinar()
    await (await handler('aprovar'))({})
    expect(lateral(m, P1).removido_por_abuso_em).toBeNull()
  })
})

/**
 * Ameaça: o anunciante troca o conteúdo DEPOIS de o moderador ler a fila. Num anúncio em análise a edição vai direto
 * ao imóvel (sem pendência), e as condições antigas do aprovar (situação, WhatsApp, número, `enviadaEm`) não a viam:
 * o golpista trocava descrição e preço e o clique publicava o que ninguém leu. E "número conferido" gravava o número
 * da hora do clique, não o que o moderador ligou. A fila manda uma assinatura do conteúdo, e conferir e aprovar a
 * exigem de volta.
 */
describe('conferir e aprovar exigem o conteúdo que o moderador viu', () => {
  test('descrição trocada depois da leitura da fila: aprovar é 409 e nada vai ao ar', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS })])
    const fila = await (await handler('fila'))({})
    h.param = P1
    h.corpo = { assinatura: fila.find((a: any) => a.propertyId === P1).assinatura }
    imovel(m, P1).description = 'Pix antecipado para reservar'
    await expect((await handler('aprovar'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(lateral(m, P1).situacao).toBe('em_analise')
    expect(imovel(m, P1).status).toBe('draft')
    expect(h.emails).toHaveLength(0)
  })

  test('número trocado durante a ligação: conferir é 409 e o número novo não fica conferido', async () => {
    const m = cenario([linha(P1, A, 'em_analise')])
    const fila = await (await handler('fila'))({})
    h.param = P1
    h.corpo = { assinatura: fila.find((a: any) => a.propertyId === P1).assinatura }
    lateral(m, P1).whatsapp = WHATS_NOVO
    await expect((await handler('conferir'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(lateral(m, P1).numero_conferido).toBeNull()
  })

  test('sem assinatura no corpo: conferir e aprovar são 409, sem escrever', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS })])
    h.param = P1
    h.corpo = {}
    await expect((await handler('conferir'))({})).rejects.toMatchObject({ statusCode: 409 })
    await expect((await handler('aprovar'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(lateral(m, P1).numero_conferido_em).toBeNull()
    expect(lateral(m, P1).situacao).toBe('em_analise')
  })

  test('a fila não muda de assinatura só por conferir: o aprovar logo depois passa', async () => {
    const m = cenario([linha(P1, A, 'em_analise')])
    const fila = await (await handler('fila'))({})
    h.param = P1
    h.corpo = { assinatura: fila.find((a: any) => a.propertyId === P1).assinatura }
    await (await handler('conferir'))({})
    await (await handler('aprovar'))({})
    expect(lateral(m, P1).situacao).toBe('no_ar')
  })

  test('edição de anúncio em análise zera o número conferido: precisa conferir de novo', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS, numero_conferido_em: '2026-12-16T00:00:00Z' })])
    h.param = P1
    h.corpo = { campos: { description: 'Outra descrição' } }
    await (await handler('put'))({})
    expect(imovel(m, P1).description).toBe('Outra descrição')
    expect(lateral(m, P1).numero_conferido).toBeNull()
    expect(lateral(m, P1).numero_conferido_em).toBeNull()
  })

  test('edição que perde a corrida para a aprovação (já no ar) é 409 e não escreve no imóvel', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS })])
    const from = m.db.from
    let trocou = false
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_anuncios') {
        const update = c.update
        c.update = (...a: unknown[]) => {
          if (!trocou) { trocou = true; lateral(m, P1).situacao = 'no_ar' }
          return update(...a)
        }
      }
      return c
    }
    h.param = P1
    h.corpo = { campos: { description: 'Pix antecipado para reservar' } }
    await expect((await handler('put'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(imovel(m, P1).description).toBe('Casa antiga')
  })
})

describe('aprovar não publica número que mudou durante a aprovação', () => {
  test('o anunciante troca o WhatsApp entre a leitura e a escrita: 409, anúncio segue em análise e imóvel escondido', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS })])
    const from = m.db.from
    let trocou = false
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_anuncios') {
        const update = c.update
        c.update = (...a: unknown[]) => {
          if (!trocou) { trocou = true; lateral(m, P1).whatsapp = WHATS_NOVO }
          return update(...a)
        }
      }
      return c
    }
    h.param = P1
    await assinar()
    await expect((await handler('aprovar'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(lateral(m, P1).situacao).toBe('em_analise')
    expect(imovel(m, P1).status).toBe('draft')
    expect(h.emails).toHaveLength(0)
  })

  test('a edição pendente é reenviada durante a aprovação: 409 e nada vai ao ar', async () => {
    const m = cenario([linha(P1, A, 'no_ar', { numero_conferido: WHATS, publicado_em: '2026-11-01T00:00:00Z', pendencia: pend({ description: 'v1' }) })])
    const from = m.db.from
    let trocou = false
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_anuncios') {
        const update = c.update
        c.update = (...a: unknown[]) => {
          if (!trocou) { trocou = true; lateral(m, P1).pendencia = { ...pend({ description: 'v2' }), enviadaEm: '2026-12-17T14:59:00Z' } }
          return update(...a)
        }
      }
      return c
    }
    h.param = P1
    await assinar()
    await expect((await handler('aprovar'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(imovel(m, P1).description).toBe('Casa antiga')
    expect(lateral(m, P1).pendencia).not.toBeNull()
  })

  /**
   * L1 da auditoria / I1 da revisão: a SEGUNDA escrita (a que publica) não olhava a situação. Entre ela e a leitura
   * (janela que inclui `promoverFotos`, segundos) outro moderador derrubava o anúncio por denúncia; número e pendência
   * continuavam batendo, e o UPDATE gravava `no_ar`, zerava a marca de abuso e punha o imóvel `active`.
   */
  test('o anúncio é derrubado entre a 1ª e a 2ª escrita: 409, nada vai ao ar e ninguém recebe "aprovado"', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS })])
    const from = m.db.from
    let updates = 0
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_anuncios') {
        const update = c.update
        c.update = (...a: unknown[]) => {
          if (++updates === 2) Object.assign(lateral(m, P1), { situacao: 'recusado', removido_por_abuso_em: '2026-12-17T14:59:00Z' })
          return update(...a)
        }
      }
      return c
    }
    h.param = P1
    await assinar()
    await expect((await handler('aprovar'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(lateral(m, P1).situacao).toBe('recusado')
    expect(lateral(m, P1).removido_por_abuso_em).not.toBeNull()
    expect(imovel(m, P1).status).toBe('draft')
    expect(h.emails).toHaveLength(0)
  })
})

/**
 * M-N1 da auditoria de 17/12: `renovar` lia o anúncio, conferia, e gravava `no_ar` sem condição. Um golpista que
 * dispara renovações em laço (renovar um `no_ar` é permitido e só estende o prazo) tinha alguma intercalada com a
 * retirada por denúncia: a situação voltava a `no_ar`, o imóvel a `active`, a denúncia saía da fila resolvida e o
 * contato voltava a entregar o número. Na outra ordem sobrava `recusado` com o imóvel `active`, e descrição e fotos
 * voltavam ao site (a listagem pública só olha `properties.status`). A mesma janela existia entre a escrita que
 * publica no `aprovar` e o `active` dele.
 */
describe('corrida entre renovar/aprovar e a retirada por denúncia', () => {
  const RETIRADA = { situacao: 'recusado', removido_por_abuso_em: '2026-12-17T14:59:00Z', recusado_em: '2026-12-17T14:59:00Z' }

  /** Roda `efeito` logo antes da n-ésima escrita (que satisfaz `filtro`) em `tabela`, simulando quem chegou no meio. */
  function antesDaEscrita(m: ReturnType<typeof cenario>, tabela: string, filtro: (patch: Record<string, unknown>) => boolean, efeito: () => void) {
    const from = m.db.from
    let feito = false
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === tabela) {
        const update = c.update
        c.update = (patch: Record<string, unknown>) => {
          if (!feito && filtro(patch)) { feito = true; efeito() }
          return update(patch)
        }
      }
      return c
    }
  }
  const renovar = async () => {
    h.param = P1
    h.corpo = { acao: 'renovar' }
    return (await handler('acao'))({})
  }

  test('retirada entre a leitura e a escrita do renovar: 409, segue recusado, imóvel escondido e contato fechado', async () => {
    const m = cenario([linha(P1, A, 'no_ar', { publicado_em: '2026-11-01T00:00:00Z', numero_conferido: WHATS })])
    antesDaEscrita(m, 'classificados_anuncios', () => true, () => {
      Object.assign(lateral(m, P1), RETIRADA)
      imovel(m, P1).status = 'draft'
    })

    await expect(renovar()).rejects.toMatchObject({ statusCode: 409 })

    expect(lateral(m, P1)).toMatchObject({ situacao: 'recusado', removido_por_abuso_em: RETIRADA.removido_por_abuso_em })
    expect(imovel(m, P1).status).toBe('draft')
    const { buscarContatoDoAnuncio } = await import('~~/server/repositories/classificados.repository')
    expect(await buscarContatoDoAnuncio(m.db, T, imovel(m, P1).code as string)).toBeNull()
  })

  test('retirada entre a escrita do renovar e o imóvel active: o renovar devolve o imóvel a draft (409)', async () => {
    const m = cenario([linha(P1, A, 'fora_do_ar', { publicado_em: '2026-11-01T00:00:00Z', numero_conferido: WHATS }, { status: 'draft' })])
    antesDaEscrita(m, 'properties', (p) => p.status === 'active', () => {
      Object.assign(lateral(m, P1), RETIRADA)
    })

    await expect(renovar()).rejects.toMatchObject({ statusCode: 409 })

    expect(lateral(m, P1).situacao).toBe('recusado')
    expect(imovel(m, P1).status).toBe('draft')
  })

  test('retirada entre a escrita que publica e o imóvel active do aprovar: imóvel volta a draft, 409 e ninguém recebe "aprovado"', async () => {
    const m = cenario([linha(P1, A, 'em_analise', { numero_conferido: WHATS })])
    antesDaEscrita(m, 'properties', (p) => p.status === 'active', () => {
      Object.assign(lateral(m, P1), RETIRADA)
    })
    h.param = P1

    await assinar()
    await expect((await handler('aprovar'))({})).rejects.toMatchObject({ statusCode: 409 })

    expect(lateral(m, P1).situacao).toBe('recusado')
    expect(imovel(m, P1).status).toBe('draft')
    expect(h.emails).toHaveLength(0)
  })

  test('o active de um renovar que conferiu antes cai entre o draft e o recusado da retirada: a retirada termina escondendo', async () => {
    // A intercalação que o renovar sozinho não vê: ele relê a situação ainda `no_ar` (a retirada só escondeu o
    // imóvel) e o `recusado` chega depois. Quem fecha é a retirada, escondendo o imóvel de novo depois da situação.
    const m = cenario([linha(P1, A, 'no_ar', { publicado_em: '2026-11-01T00:00:00Z', numero_conferido: WHATS })], {
      classificados_denuncias: [{ id: D1, tenant_id: T, property_id: P1, motivo: 'golpe', texto: 'x', resolvida_em: null, created_at: '2026-12-16T00:00:00Z' }],
    })
    antesDaEscrita(m, 'classificados_anuncios', (p) => p.situacao === 'recusado', () => {
      imovel(m, P1).status = 'active'
    })
    h.param = D1
    h.corpo = { desfecho: 'tirar_do_ar' }

    await (await handler('resolver'))({})

    expect(lateral(m, P1).situacao).toBe('recusado')
    expect(imovel(m, P1).status).toBe('draft')
  })
})

describe('moderador sobe fotos e edita em nome do anunciante', () => {
  const jpeg = (n = 0) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, n, 1, 2, 3]).toString('base64')}`

  test('POST fotos: grava no bucket privado do anúncio do anunciante da URL, no tenant do contexto', async () => {
    const m = cenario([linha(P1, A, 'em_analise')])
    h.params = { id: A, propertyId: P1 }
    h.corpo = { fotos: [{ url: jpeg(1), urlSm: jpeg(2) }], tenantId: T2 }
    const r = await (await handler('fotosEmNome'))({})
    expect(r.fotos).toHaveLength(1)
    expect(r.fotos[0].path.startsWith(`${SLUG}/${P1}/`)).toBe(true)
    expect(m.noBucket(BUCKET)).toHaveLength(2)
  })

  test('PUT: com anunciante sem e-mail confirmado, aplica o texto e o plano em nome dele', async () => {
    const m = cenario([linha(P1, A, 'em_analise')], { classificados_anunciantes: [anunciante(A, { criado_por: null }), anunciante(B)] })
    h.params = { id: A, propertyId: P1 }
    h.corpo = { campos: { description: 'Descrição pelo telefone' } }
    await (await handler('editarEmNome'))({})
    expect(imovel(m, P1).description).toBe('Descrição pelo telefone')
  })

  test('anunciante ou anúncio de outro tenant/anunciante é 404, nos dois endpoints, sem escrever', async () => {
    const m = cenario([linha(P1, A, 'em_analise'), linha(P2, B, 'em_analise')], {
      classificados_anunciantes: [anunciante(A), anunciante(B), anunciante(DE_FORA, {}, T2)],
    })
    h.corpo = { fotos: [{ url: jpeg(1), urlSm: jpeg(2) }], campos: { description: 'invasão' } }
    for (const par of [{ id: DE_FORA, propertyId: P1 }, { id: A, propertyId: P2 }, { id: A, propertyId: PX }]) {
      h.params = par
      await expect((await handler('fotosEmNome'))({})).rejects.toMatchObject({ statusCode: 404 })
      await expect((await handler('editarEmNome'))({})).rejects.toMatchObject({ statusCode: 404 })
    }
    expect(m.noBucket(BUCKET)).toEqual([])
    expect(imovel(m, P2).description).toBe('Casa antiga')
  })
})
