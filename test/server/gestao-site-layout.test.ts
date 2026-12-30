import { beforeEach, describe, expect, test, vi } from 'vitest'
import { matrizPadrao } from '~~/layers/gestao/domain/permissions'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * PUT /api/gestao/site-layout: o seletor de layout saiu do /admin (descontinuado) para
 * as Configurações do painel de gestão. As ameaças que este endpoint herda do /admin:
 *
 * - escrever no tenant de OUTRO cliente: o id vem do contexto da sessão, nunca do body;
 * - um perfil sem `admin` (corretor, recepção) trocar a cara do site da imobiliária;
 * - gravar um layout que ainda não está pronto, e o site cair calado na Vitrine.
 *
 * Só `requireGestaoMember` é dublê (resolve JWT e sessão no Supabase Auth); a matriz de
 * permissões e o `exigirPermissao` são os reais.
 */
const f = vi.hoisted(() => ({ ctx: null as unknown }))

vi.mock('~~/server/utils/gestao-auth', async (original) => ({
  ...(await original<typeof import('~~/server/utils/gestao-auth')>()),
  requireGestaoMember: async () => f.ctx,
}))

const TA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
let m: ReturnType<typeof memoriaSupabase>
let corpo: unknown
const invalidados: string[] = []

function contexto(perfil: 'dono' | 'corretor') {
  return {
    membro: { id: 'm1', userId: 'u1', tenantId: TA, nome: 'Helena', perfil, brokerId: null },
    tenant: { id: TA, slug: 'olmi', name: 'Olmi' },
    matriz: matrizPadrao(),
    db: m.db,
  }
}

beforeEach(() => {
  m = memoriaSupabase({
    tenants: [
      { id: TA, slug: 'olmi', name: 'Olmi', site_layout: 'vitrine' },
      { id: TB, slug: 'outra', name: 'Outra', site_layout: 'vitrine' },
    ],
  })
  invalidados.length = 0
  f.ctx = contexto('dono')
  corpo = {}
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readBody', async () => corpo)
  vi.stubGlobal('invalidateTenantCache', async (id: string) => { invalidados.push(id) })
  vi.stubGlobal('clearTenantHostCache', () => {})
})

type Handler = (e: unknown) => Promise<{ siteLayout: string }>
const handler = async () => (await import('~~/server/api/gestao/site-layout.put')).default as unknown as Handler
const layoutDe = (id: string) => (m.tabelas.tenants as Array<{ id: string; site_layout: string }>).find((t) => t.id === id)?.site_layout

describe('PUT /api/gestao/site-layout', () => {
  test('o Dono troca o layout do PRÓPRIO tenant, e o cache dele é limpo', async () => {
    corpo = { siteLayout: 'editorial' }
    expect(await (await handler())({})).toEqual({ siteLayout: 'editorial' })
    expect(layoutDe(TA)).toBe('editorial')
    expect(layoutDe(TB)).toBe('vitrine')
    expect(invalidados).toEqual([TA])
  })

  test('tenantId no body é ignorado: quem manda é a sessão', async () => {
    corpo = { siteLayout: 'portal', tenantId: TB }
    await (await handler())({})
    expect(layoutDe(TA)).toBe('portal')
    expect(layoutDe(TB)).toBe('vitrine')
  })

  test('corretor (sem `admin`) recebe 403 e nada muda', async () => {
    f.ctx = contexto('corretor')
    corpo = { siteLayout: 'editorial' }
    await expect((await handler())({})).rejects.toMatchObject({ statusCode: 403 })
    expect(layoutDe(TA)).toBe('vitrine')
  })

  test.each([['neon'], [''], [null], [42]])('layout %j é recusado com 422', async (v) => {
    corpo = { siteLayout: v }
    await expect((await handler())({})).rejects.toMatchObject({ statusCode: 422 })
    expect(layoutDe(TA)).toBe('vitrine')
  })
})
