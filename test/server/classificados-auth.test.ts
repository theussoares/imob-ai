import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoriaSupabase } from '../helpers/memoria-supabase'

let usuario: { id: string } | null = { id: 'u1' }
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: usuario }, error: usuario ? null : { message: 'x' } }) } }),
}))
vi.mock('~~/server/repositories/property.repository', () => ({ createProperty: vi.fn(), deleteProperty: vi.fn() }))

const { requireUsuarioClassificados, requireAnunciante } = await import('~~/server/utils/classificados-auth')

/**
 * Ameaça: conta válida do pool compartilhado do Supabase Auth (membro do admin,
 * cliente da Área do Cliente) entrando em rota de anunciante, ou o tenant vindo
 * de outro lugar que não o host.
 */
const evento = (auth?: string) => ({ path: '/x', headers: auth ? { authorization: auth } : {} })
let flag = true
let db = memoriaSupabase()

beforeEach(() => {
  usuario = { id: 'u1' }
  flag = true
  db = memoriaSupabase({ classificados_anunciantes: [] })
  Object.assign(globalThis, {
    getHeader: (e: { headers: Record<string, string> }, n: string) => e.headers[n],
    useRuntimeConfig: () => ({ public: { supabaseUrl: 'http://x', supabaseKey: 'k' } }),
    useTenantContext: () => ({ id: 't1', slug: 'classificados' }),
    exigirClassificados: async () => {
      if (!flag) throw Object.assign(new Error('off'), { statusCode: 404 })
    },
    serviceSupabase: () => db.db,
  })
})
afterEach(() => {
  for (const k of ['getHeader', 'useRuntimeConfig', 'useTenantContext', 'exigirClassificados', 'serviceSupabase']) Reflect.deleteProperty(globalThis, k)
})

describe('requireUsuarioClassificados', () => {
  test('sem Bearer: 401', async () => {
    await expect(requireUsuarioClassificados(evento() as never)).rejects.toMatchObject({ statusCode: 401 })
  })

  test('token inválido: 401', async () => {
    usuario = null
    await expect(requireUsuarioClassificados(evento('Bearer ruim') as never)).rejects.toMatchObject({ statusCode: 401 })
  })

  test('recurso desligado no tenant: 404', async () => {
    flag = false
    await expect(requireUsuarioClassificados(evento('Bearer ok') as never)).rejects.toMatchObject({ statusCode: 404 })
  })

  test('usuário válido devolve user e o tenant do host', async () => {
    const r = await requireUsuarioClassificados(evento('Bearer ok') as never)
    expect(r.user.id).toBe('u1')
    expect(r.tenant.id).toBe('t1')
  })
})

describe('requireAnunciante', () => {
  test('conta sem linha em classificados_anunciantes: 403', async () => {
    await expect(requireAnunciante(evento('Bearer ok') as never)).rejects.toMatchObject({ statusCode: 403 })
  })

  test('anunciante de outro tenant não vale neste: 403', async () => {
    db = memoriaSupabase({ classificados_anunciantes: [{ id: 'a1', tenant_id: 'outro', user_id: 'u1', nome: 'M', email: 'e', whatsapp: 'w' }] })
    await expect(requireAnunciante(evento('Bearer ok') as never)).rejects.toMatchObject({ statusCode: 403 })
  })

  test('anunciante do tenant passa e traz o modelo', async () => {
    db = memoriaSupabase({ classificados_anunciantes: [{ id: 'a1', tenant_id: 't1', user_id: 'u1', nome: 'M', email: 'e', whatsapp: 'w' }] })
    const r = await requireAnunciante(evento('Bearer ok') as never)
    expect(r.anunciante.id).toBe('a1')
  })
})
