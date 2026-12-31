import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { getLogoEscura } from '~~/server/repositories/tenant.repository'
import { clearTenantHostCache, resolveTenantBySlug, resolveTenantForHost } from '~~/server/utils/tenant'
import { fakeSupabase } from '../helpers/fake-supabase'

/**
 * A ameaça: develop e produção dividem o banco e a migration 0085 é aplicada à parte
 * do código. Se a resolução de tenant dependesse da coluna, publicar antes de aplicar
 * tiraria do ar todos os sites de todos os clientes.
 */
const SEM_COLUNA = { data: null, error: { code: '42703', message: 'column tenants.logo_dark_url does not exist' } }
const LINHA = { id: 't1', slug: 'exemplo', name: 'Imobiliária Exemplo', active: true, logo_url: 'clara.png' }

describe('getLogoEscura', () => {
  test('lê só a coluna, da imobiliária pedida', async () => {
    const { client, calls } = fakeSupabase({ tenants: { data: { logo_dark_url: 'escura.png' }, error: null } })
    expect(await getLogoEscura(client, 't1')).toBe('escura.png')
    expect(calls).toContainEqual({ table: 'tenants', method: 'select', args: ['logo_dark_url'] })
    expect(calls).toContainEqual({ table: 'tenants', method: 'eq', args: ['id', 't1'] })
  })

  test('coluna que ainda não existe é "sem logo escura"', async () => {
    expect(await getLogoEscura(fakeSupabase({ tenants: SEM_COLUNA }).client, 't1')).toBeNull()
  })

  // Engolir tudo esconderia um grant revogado: a logo sumiria sem rastro.
  test('qualquer outro erro sobe', async () => {
    const erro = { code: '42501', message: 'permission denied' }
    await expect(getLogoEscura(fakeSupabase({ tenants: { data: null, error: erro } }).client, 't1')).rejects.toEqual(erro)
  })
})

describe('resolução de tenant', () => {
  const log = vi.fn()

  function montar(logo: { data: unknown; error: unknown }) {
    vi.stubGlobal('publicSupabase', () => fakeSupabase({
      tenants: { data: LINHA, error: null },
      tenant_domains: { data: { tenants: LINHA }, error: null },
    }).client)
    vi.stubGlobal('serviceSupabase', () => fakeSupabase({ tenants: logo, tenant_features: { data: [], error: null } }).client)
    vi.stubGlobal('logError', log)
  }

  beforeEach(() => {
    clearTenantHostCache()
    log.mockClear()
  })
  afterEach(() => vi.unstubAllGlobals())

  const caminhos = [
    ['domínio', () => resolveTenantForHost('exemplo.com.br')],
    ['slug', () => resolveTenantBySlug('exemplo')],
  ] as const

  test.each(caminhos)('por %s: traz a logo escura', async (_, resolver) => {
    montar({ data: { logo_dark_url: 'escura.png' }, error: null })
    expect(await resolver()).toMatchObject({ logoUrl: 'clara.png', logoDarkUrl: 'escura.png' })
  })

  test.each(caminhos)('por %s: sem a coluna, o site resolve e não enche o log', async (_, resolver) => {
    montar(SEM_COLUNA)
    expect(await resolver()).toMatchObject({ id: 't1', logoUrl: 'clara.png', logoDarkUrl: null })
    expect(log).not.toHaveBeenCalled()
  })

  test.each(caminhos)('por %s: outra falha não derruba o site, e fica registrada', async (_, resolver) => {
    montar({ data: null, error: { code: '42501', message: 'permission denied' } })
    expect(await resolver()).toMatchObject({ id: 't1', logoDarkUrl: null })
    expect(log).toHaveBeenCalledWith('tenant.logo_escura_falhou', expect.objectContaining({ tenant: 't1' }))
  })
})
