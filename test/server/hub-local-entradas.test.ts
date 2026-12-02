import { afterEach, describe, expect, test, vi } from 'vitest'
import { buildLlmsTxt } from '~~/server/utils/markdown'
import type { Tenant } from '~~/shared/models/tenant'

/**
 * A página /imobiliaria-<cidade> saiu (301 para a home): sitemap e llms.txt não
 * podem mais listá-la. URL que redireciona no sitemap é pedir indexação do que
 * não vai ser indexado.
 */

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.doUnmock('~~/server/repositories/property.repository')
})

async function sitemap(city: string | null) {
  vi.doMock('~~/server/repositories/property.repository', () => ({ listActiveProperties: async () => [] }))
  vi.stubGlobal('defineEventHandler', (h: unknown) => h)
  vi.stubGlobal('getRequestURL', () => new URL('https://olmi.com.br/sitemap.xml'))
  vi.stubGlobal('setHeader', () => {})
  vi.stubGlobal('useTenantContext', () => ({ id: 't1', city }))
  vi.stubGlobal('cached', async (_k: string, fn: () => unknown) => fn())
  vi.stubGlobal('tenantCacheKey', (a: string, b: string) => `${a}:${b}`)
  vi.stubGlobal('publicSupabase', () => ({}))
  const h = (await import('~~/server/routes/sitemap.xml.get')).default as unknown as (e: unknown) => Promise<string>
  return h({ context: {} })
}

describe('sitemap', () => {
  test('com cidade, a página da cidade não entra', async () => {
    expect(await sitemap('Três Lagoas')).not.toContain('imobiliaria-')
  })
})

describe('llms.txt', () => {
  const tenant = { name: 'OLMI', city: 'Três Lagoas', state: 'MS', heroSubtitle: null, tagline: null } as unknown as Tenant

  test('com cidade, não lista a página da cidade', () => {
    expect(buildLlmsTxt(tenant, [], 'https://olmi.com.br')).not.toContain('imobiliaria-')
  })
})
