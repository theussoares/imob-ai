import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fakeSupabase } from '../helpers/fake-supabase'

/**
 * O atalho `?tenant=` e o fallback de dev resolvem por slug. Se esse caminho devolvesse o tenant "cru", os campos
 * efetivos (`classificados`, link do portal) ficariam false só ali: o rastreio dos classificados e a exclusão do
 * Analytics se comportariam diferente em dev/preview do que em produção, e o defeito só apareceria lá.
 */
vi.mock('~~/server/repositories/tenant.repository', async (orig) => ({
  ...(await orig<object>()),
  getTenantBySlug: async (_c: unknown, slug: string) => ({ id: 't1', slug, portalEnabled: false, aboutEnabled: false, classificados: false }),
}))

beforeEach(async () => {
  Object.assign(globalThis, { publicSupabase: () => ({}) })
  const { clearTenantHostCache } = await import('~~/server/utils/tenant')
  clearTenantHostCache()
})
afterEach(() => {
  Reflect.deleteProperty(globalThis, 'serviceSupabase')
  Reflect.deleteProperty(globalThis, 'publicSupabase')
})

const comRecurso = (ligado: boolean) =>
  Object.assign(globalThis, {
    serviceSupabase: () =>
      fakeSupabase({ tenant_features: { data: ligado ? [{ feature: 'classificados', enabled: true, grace_until: null }] : [], error: null } }).client,
  })

describe('resolveTenantBySlug', () => {
  test('com o recurso classificados ligado, o tenant sai com classificados: true', async () => {
    comRecurso(true)
    const { resolveTenantBySlug } = await import('~~/server/utils/tenant')
    expect((await resolveTenantBySlug('imoveis'))?.classificados).toBe(true)
  })

  test('sem o recurso, false', async () => {
    comRecurso(false)
    const { resolveTenantBySlug } = await import('~~/server/utils/tenant')
    expect((await resolveTenantBySlug('imoveis'))?.classificados).toBe(false)
  })
})
