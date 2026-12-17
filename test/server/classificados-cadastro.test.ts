import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fakeSupabaseWithAuth } from '../helpers/fake-supabase'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * Ameaças cobertas:
 *  - enumeração de conta: e-mail já registrado (inclusive cliente da Área do Cliente) tem de receber a MESMA
 *    resposta que e-mail novo, e nada pode ser criado para ele;
 *  - a exclusão de conta apagar o usuário do Auth de quem também é do painel ou do portal (o pool de Auth é
 *    compartilhado entre o /admin, a Área do Cliente e os classificados);
 *  - a exclusão deixar foto de anúncio para trás (o cascade do banco não alcança o Storage).
 */
const T = 't-classificados'
const OUTRO_T = 't-outra'
const SLUG = 'classificados'
const tenant = { id: T, slug: SLUG, name: 'Classificados', email: null }

const h = vi.hoisted(() => ({
  db: null as unknown,
  auth: null as unknown,
  corpo: null as unknown,
  emails: [] as { para: string; assunto: string; texto: string }[],
  ip: 'hash-ip' as string | null,
}))

vi.mock('~~/server/utils/request-ip-hash', () => ({ requestIpHash: () => h.ip }))

vi.mock('~~/server/utils/portal-origin', () => ({ portalOrigin: async () => 'https://classificados.exemplo' }))
vi.mock('~~/server/utils/mail-sender', () => ({ remetenteDoTenant: async () => 'no-reply@exemplo' }))
vi.mock('~~/server/utils/mailer', () => ({
  enviarEmail: async (m: { para: string; assunto: string; texto: string }) => {
    h.emails.push(m)
    return { enviado: true, provedor: 'teste' }
  },
}))
vi.mock('~~/server/utils/classificados-auth', () => ({
  requireAnunciante: async () => h.auth,
  requireUsuarioClassificados: async () => h.auth,
}))

const VALIDO = { nome: 'Maria Souza', email: 'maria@exemplo.com', whatsapp: '(67) 99999-9999', senha: 'senha-forte-123', aceiteTermos: true }
let exigido: string[]

beforeEach(() => {
  h.emails = []
  h.ip = 'hash-ip'
  exigido = []
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readBody', async () => h.corpo)
  vi.stubGlobal('useTenantContext', () => tenant)
  vi.stubGlobal('serviceSupabase', () => h.db)
  vi.stubGlobal('exigirClassificados', async (id: string) => { exigido.push(id) })
  vi.stubGlobal('setResponseStatus', () => {})
})

/* eslint-disable @typescript-eslint/no-explicit-any */
const cadastro = async () => (await import('~~/server/api/classificados/cadastro.post')).default as (e: unknown) => Promise<any>
const linhaAnunciante = { id: 'an1', tenant_id: T, user_id: 'novo-user', nome: 'Maria Souza', email: 'maria@exemplo.com', whatsapp: '5567999999999', termos_aceitos_em: '2026-12-17T00:00:00Z', criado_por: null, consentimento_verbal_em: null }

describe('POST /api/classificados/cadastro', () => {
  test('e-mail novo: 202, generateLink signup, anunciante gravado no tenant do host e e-mail com o link', async () => {
    const f = fakeSupabaseWithAuth({ results: { classificados_anunciantes: { data: linhaAnunciante, error: null } }, hashedToken: 'tok123' })
    h.db = f.client
    h.corpo = { ...VALIDO, tenantId: OUTRO_T }
    const r = await (await cadastro())({})
    expect(r).toEqual({ ok: true })

    const gl = f.authCalls.find((c) => c.method === 'generateLink')!.args[0] as any
    expect(gl.type).toBe('signup')
    expect(gl.email).toBe('maria@exemplo.com')
    expect(gl.password).toBe('senha-forte-123')

    const ins = f.calls.find((c) => c.table === 'classificados_anunciantes' && c.method === 'insert')!.args[0] as any
    expect(ins.tenant_id).toBe(T) // nunca o do corpo
    expect(ins.whatsapp).toBe('5567999999999')
    expect(ins.user_id).toBe('novo-user')
    expect(ins.termos_aceitos_em).toBeTruthy()
    expect(exigido).toEqual([T])

    expect(h.emails).toHaveLength(1)
    expect(h.emails[0]!.para).toBe('maria@exemplo.com')
    expect(h.emails[0]!.texto).toContain('https://classificados.exemplo/anunciar/confirmar?token_hash=tok123')
  })

  test('e-mail já registrado: o MESMO 202, nada inserido, e-mail "você já tem conta" sem token', async () => {
    const f = fakeSupabaseWithAuth({ users: [{ id: 'u-portal', email: 'maria@exemplo.com' }] })
    h.db = f.client
    h.corpo = VALIDO
    const r = await (await cadastro())({})
    expect(r).toEqual({ ok: true })
    expect(f.calls.some((c) => c.table === 'classificados_anunciantes')).toBe(false)
    expect(f.authCalls.some((c) => c.method === 'deleteUser')).toBe(false)
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0]!.texto).toContain('https://classificados.exemplo/anunciar/entrar')
    expect(h.emails[0]!.texto).not.toContain('token')
  })

  test('falha ao gravar o anunciante desfaz o usuário recém-criado', async () => {
    const f = fakeSupabaseWithAuth({ results: { classificados_anunciantes: { data: null, error: { message: 'boom' } } } })
    const deleteUser = vi.fn(async () => ({ error: null }))
    ;(f.client.auth.admin as any).deleteUser = deleteUser
    h.db = f.client
    h.corpo = VALIDO
    await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 500 })
    expect(deleteUser).toHaveBeenCalledWith('novo-user')
    expect(h.emails).toHaveLength(0)
  })

  test('senha que o Auth recusa por fraca: o MESMO 202, e o dono do e-mail recebe o motivo', async () => {
    const f = fakeSupabaseWithAuth({})
    ;(f.client.auth.admin as any).generateLink = async () => ({ data: { user: null, properties: null }, error: { code: 'weak_password', message: 'Password is known to be weak' } })
    h.db = f.client
    h.corpo = VALIDO
    expect(await (await cadastro())({})).toEqual({ ok: true })
    expect(f.calls.some((c) => c.table === 'classificados_anunciantes')).toBe(false)
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0]!.texto).toContain('senha é fraca demais')
  })

  describe.each([['e-mail novo', []], ['e-mail já registrado', [{ id: 'u-x', email: 'maria@exemplo.com' }]]])('limite por IP (%s)', (_n, users) => {
    test('a 4a tentativa válida do mesmo IP é 429, sem criar nem enviar nada', async () => {
      const f = fakeSupabaseWithAuth({ users, results: { classificados_tentativas: { data: null, error: null, count: 3 } } })
      h.db = f.client
      h.corpo = VALIDO
      await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 429 })
      expect(f.authCalls).toEqual([])
      expect(h.emails).toHaveLength(0)
      const filtros = f.calls.filter((c) => c.table === 'classificados_tentativas' && c.method === 'eq').map((c) => c.args)
      expect(filtros).toContainEqual(['tenant_id', T])
      expect(filtros).toContainEqual(['ip_hash', 'hash-ip'])
      expect(filtros).toContainEqual(['acao', 'cadastro'])
    })

    test('abaixo do limite grava a tentativa (só tenant, ação e hash) e segue', async () => {
      const f = fakeSupabaseWithAuth({ users, results: { classificados_anunciantes: { data: linhaAnunciante, error: null } } })
      h.db = f.client
      h.corpo = VALIDO
      expect(await (await cadastro())({})).toEqual({ ok: true })
      const ins = f.calls.find((c) => c.table === 'classificados_tentativas' && c.method === 'insert')!.args[0]
      expect(ins).toEqual({ tenant_id: T, acao: 'cadastro', ip_hash: 'hash-ip' })
    })
  })

  test('corpo inválido não gasta tentativa', async () => {
    const f = fakeSupabaseWithAuth({})
    h.db = f.client
    h.corpo = { ...VALIDO, whatsapp: '1' }
    await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 400 })
    expect(f.calls.some((c) => c.table === 'classificados_tentativas')).toBe(false)
  })

  test('sem IP identificável o limite não roda e o cadastro segue', async () => {
    const f = fakeSupabaseWithAuth({ results: { classificados_anunciantes: { data: linhaAnunciante, error: null } } })
    h.db = f.client
    h.ip = null
    h.corpo = VALIDO
    expect(await (await cadastro())({})).toEqual({ ok: true })
    expect(f.calls.some((c) => c.table === 'classificados_tentativas')).toBe(false)
  })

  test.each([
    ['whatsapp curto', { ...VALIDO, whatsapp: '9999' }],
    ['sem aceite dos termos', { ...VALIDO, aceiteTermos: undefined }],
    ['aceite diferente de true', { ...VALIDO, aceiteTermos: 'true' }],
    ['e-mail inválido', { ...VALIDO, email: 'maria' }],
    ['senha curta', { ...VALIDO, senha: '123' }],
    ['sem nome', { ...VALIDO, nome: '  ' }],
  ])('corpo inválido (%s): 400 e nada é criado', async (_n, corpo) => {
    const f = fakeSupabaseWithAuth({})
    h.db = f.client
    h.corpo = corpo
    await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 400 })
    expect(f.authCalls).toEqual([])
    expect(f.calls).toEqual([])
  })
})

describe('POST /api/classificados/conta/assumir', () => {
  const assumir = async () => (await import('~~/server/api/classificados/conta/assumir.post')).default as (e: unknown) => Promise<any>

  test('grava termos_aceitos_em só onde está nulo, escopado por tenant e anunciante', async () => {
    const m = memoriaSupabase({ classificados_anunciantes: [
      { ...linhaAnunciante, id: 'an1', termos_aceitos_em: null },
      { ...linhaAnunciante, id: 'an2', user_id: 'u2', termos_aceitos_em: null },
    ] })
    h.db = m.db
    h.auth = { user: { id: 'novo-user' }, tenant, anunciante: { id: 'an1' } }
    h.corpo = { aceiteTermos: true }
    const r = await (await assumir())({})
    expect(r).toEqual({ ok: true })
    expect(m.tabelas.classificados_anunciantes!.find((x) => x.id === 'an1')!.termos_aceitos_em).toBeTruthy()
    expect(m.tabelas.classificados_anunciantes!.find((x) => x.id === 'an2')!.termos_aceitos_em).toBeNull()
  })

  test('idempotente: segunda chamada não troca a data do primeiro aceite', async () => {
    const m = memoriaSupabase({ classificados_anunciantes: [{ ...linhaAnunciante, id: 'an1', termos_aceitos_em: '2026-01-01T00:00:00Z' }] })
    h.db = m.db
    h.auth = { user: { id: 'novo-user' }, tenant, anunciante: { id: 'an1' } }
    h.corpo = { aceiteTermos: true }
    expect(await (await assumir())({})).toEqual({ ok: true })
    expect(m.tabelas.classificados_anunciantes![0]!.termos_aceitos_em).toBe('2026-01-01T00:00:00Z')
  })

  test('sem aceiteTermos: 400', async () => {
    h.db = memoriaSupabase({ classificados_anunciantes: [] }).db
    h.auth = { user: { id: 'u' }, tenant, anunciante: { id: 'an1' } }
    h.corpo = {}
    await expect((await assumir())({})).rejects.toMatchObject({ statusCode: 400 })
  })
})

describe('GET /api/classificados/conta', () => {
  test('devolve o anunciante e se o e-mail foi confirmado', async () => {
    const get = (await import('~~/server/api/classificados/conta.get')).default as (e: unknown) => Promise<any>
    const anunciante = { id: 'an1', nome: 'Maria', email: 'm@x.com', whatsapp: '5567999999999', termosAceitosEm: null, criadoPor: null, consentimentoVerbalEm: null }
    h.auth = { user: { id: 'u', email_confirmed_at: '2026-12-17T00:00:00Z' }, tenant, anunciante }
    expect(await get({})).toEqual({ anunciante, emailConfirmado: true })
    h.auth = { user: { id: 'u', email_confirmed_at: null }, tenant, anunciante }
    expect((await get({})).emailConfirmado).toBe(false)
  })
})

describe('DELETE /api/classificados/conta', () => {
  const apagar = async () => (await import('~~/server/api/classificados/conta.delete')).default as (e: unknown) => Promise<any>
  const P1 = 'p1'
  const P2 = 'p2'

  function cenario(extra: Record<string, any[]> = {}) {
    const m = memoriaSupabase({
      classificados_anunciantes: [
        { id: 'an1', tenant_id: T, user_id: 'u1' },
        { id: 'an2', tenant_id: T, user_id: 'u2' },
      ],
      classificados_anuncios: [
        { property_id: P1, tenant_id: T, anunciante_id: 'an1', fotos_pendentes: [`${SLUG}/${P1}/pend-1.jpg`] },
        { property_id: P2, tenant_id: T, anunciante_id: 'an1', fotos_pendentes: [] },
        { property_id: 'p-outro', tenant_id: T, anunciante_id: 'an2', fotos_pendentes: [] },
      ],
      properties: [{ id: P1, tenant_id: T }, { id: P2, tenant_id: T }, { id: 'p-outro', tenant_id: T }],
      property_images: [
        { id: 'i1', property_id: P1, url: `https://s.exemplo/storage/v1/object/public/property-images/${SLUG}/a.jpg`, url_sm: `https://s.exemplo/storage/v1/object/public/property-images/${SLUG}/a@sm.jpg` },
        { id: 'i2', property_id: 'p-outro', url: `https://s.exemplo/storage/v1/object/public/property-images/${SLUG}/b.jpg`, url_sm: null },
      ],
      tenant_members: [], gestao_members: [], portal_users: [],
      ...extra,
    })
    return m
  }
  const deleteUser = vi.fn(async () => ({ error: null }))
  const usar = async (m: ReturnType<typeof cenario>) => {
    deleteUser.mockClear()
    // Arquivos que existem no storage.
    for (const [bucket, caminho] of [
      ['property-images', `${SLUG}/a.jpg`], ['property-images', `${SLUG}/a@sm.jpg`], ['property-images', `${SLUG}/b.jpg`],
      ['classificados-pendentes', `${SLUG}/${P1}/pend-1.jpg`],
      // Solta: enviada ao bucket mas ainda não citada em fotos_pendentes.
      ['classificados-pendentes', `${SLUG}/${P2}/solta.jpg`],
    ] as const) await m.db.storage.from(bucket).upload(caminho, Buffer.from([1]))
    m.db.auth = { admin: { deleteUser } }
    h.db = m.db
    h.auth = { user: { id: 'u1' }, tenant, anunciante: { id: 'an1' } }
    return (await apagar())({})
  }

  test('apaga imóveis, fotos públicas e pendentes (inclusive as soltas) só do anunciante, e o usuário do Auth', async () => {
    const m = cenario()
    const r = await usar(m)
    expect(r).toEqual({ ok: true })
    expect(m.tabelas.properties!.map((p) => p.id)).toEqual(['p-outro'])
    expect(m.noBucket('property-images')).toEqual([`${SLUG}/b.jpg`])
    expect(m.noBucket('classificados-pendentes')).toEqual([])
    expect(m.tabelas.classificados_anunciantes!.map((a) => a.id)).toEqual(['an2'])
    expect(deleteUser).toHaveBeenCalledWith('u1')
    // Toda query de delete do imóvel levou o tenant.
    expect(m.consultas.filter((c) => c.table === 'properties' && c.op === 'delete').every((c) => c.eq.tenant_id === T)).toBe(true)
  })

  test.each([['tenant_members'], ['gestao_members'], ['portal_users']])('também é %s: apaga o papel de anunciante e MANTÉM o usuário do Auth', async (tabela) => {
    const m = cenario({ [tabela]: [{ user_id: 'u1', tenant_id: OUTRO_T }] })
    const r = await usar(m)
    expect(r).toEqual({ ok: true })
    expect(deleteUser).not.toHaveBeenCalled()
    expect(m.tabelas.classificados_anunciantes!.map((a) => a.id)).toEqual(['an2'])
    expect(m.tabelas.properties!.map((p) => p.id)).toEqual(['p-outro'])
  })

  test('também é anunciante em OUTRO tenant: MANTÉM o usuário do Auth', async () => {
    const m = cenario({ classificados_anunciantes: [
      { id: 'an1', tenant_id: T, user_id: 'u1' },
      { id: 'an2', tenant_id: T, user_id: 'u2' },
      { id: 'an-fora', tenant_id: OUTRO_T, user_id: 'u1' },
    ] })
    const r = await usar(m)
    expect(r).toEqual({ ok: true })
    expect(deleteUser).not.toHaveBeenCalled()
    expect(m.tabelas.classificados_anunciantes!.map((a) => a.id).sort()).toEqual(['an-fora', 'an2'])
    expect(m.tabelas.properties!.map((p) => p.id)).toEqual(['p-outro'])
  })

  test('falha ao apagar arquivo não aborta a exclusão das linhas', async () => {
    const m = cenario()
    const original = m.db.storage.from
    m.db.storage.from = (b: string) => ({ ...original(b), remove: async () => ({ data: null, error: { message: 'storage fora' } }) })
    const r = await usar(m)
    expect(r).toEqual({ ok: true })
    expect(m.tabelas.properties!.map((p) => p.id)).toEqual(['p-outro'])
    expect(deleteUser).toHaveBeenCalledWith('u1')
  })
})
