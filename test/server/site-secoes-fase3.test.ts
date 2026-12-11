import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { SITE_SECTION_FEATURE } from '~~/shared/models/site-sections'
import { PREMIUM_SECTION_FEATURE } from '~~/shared/models/premium-site'
import { LEAD_SOURCES } from '~~/shared/models/lead'
import { recursosDoSite } from '~~/server/utils/entitlement'
import { fakeSupabase } from '../helpers/fake-supabase'

const MIGRATION = readFileSync(join(process.cwd(), 'supabase/migrations/0074_site_tema.sql'), 'utf8').replace(/--.*$/gm, '')
const lista = (re: RegExp) => [...(MIGRATION.match(re)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1])

afterEach(() => vi.unstubAllGlobals())

describe('0074: seções do site', () => {
  test('cada seção tem o seu recurso na lista fechada, sem perder os anteriores nem os premium', () => {
    const recursos = lista(/check \(feature in \(([^)]*)\)\)/)
    for (const f of ['portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias']) expect(recursos).toContain(f)
    for (const f of Object.values(PREMIUM_SECTION_FEATURE)) expect(recursos).toContain(f)
    for (const f of Object.values(SITE_SECTION_FEATURE)) expect(recursos).toContain(f)
  })

  test('coluna própria, jsonb, no grant do anon — e NÃO a `site_theme` (texto, tema da vitrine)', () => {
    // `add column if not exists site_theme` passaria calado sobre a coluna de
    // texto da 0049, e o código leria um jsonb que nunca existiu.
    expect(MIGRATION).toMatch(/add column if not exists site_sections jsonb not null default '\{\}'::jsonb/i)
    expect(MIGRATION).toMatch(/grant select \(site_sections\) on public\.tenants to anon/i)
    expect(MIGRATION).not.toMatch(/add column if not exists site_theme/i)
  })

  test('toda origem de lead do código cabe na constraint (lead fora dela vira 500 no site)', () => {
    const fontes = lista(/check \(source in \(([^)]*)\)\)/)
    for (const s of LEAD_SOURCES) expect(fontes).toContain(s)
  })
})

describe('recursosDoSite: premium e seções do site numa leitura só', () => {
  test('uma consulta a tenant_features, escopada pelo tenant, com os recursos pedidos', async () => {
    const fake = fakeSupabase({
      tenant_features: {
        data: [
          { feature: 'faixa_numeros', enabled: true, grace_until: null },
          { feature: 'avaliacoes', enabled: true, grace_until: null },
          { feature: 'tour_fotos', enabled: false, grace_until: null },
        ],
        error: null,
      },
    })
    vi.stubGlobal('serviceSupabase', () => fake.client)
    const r = await recursosDoSite('t1', ['reviews'], ['statsBand', 'hoverTour'])

    expect(r.premium.reviews).toBe(true)
    expect(r.site.statsBand).toBe(true)
    expect(r.site.hoverTour).toBe(false)
    // Não pedida = falsa, mesmo que a linha exista: a resolução só pergunta pelas ligadas.
    expect(r.site.fullHero).toBe(false)

    const selects = fake.calls.filter((c) => c.table === 'tenant_features' && c.method === 'select')
    expect(selects).toHaveLength(1)
    expect(fake.calls).toContainEqual({ table: 'tenant_features', method: 'eq', args: ['tenant_id', 't1'] })
  })

  test('falha da leitura fecha tudo (e não derruba a resolução do tenant)', async () => {
    const fake = fakeSupabase({ tenant_features: { data: null, error: { message: 'permission denied' } } })
    vi.stubGlobal('serviceSupabase', () => fake.client)
    const r = await recursosDoSite('t1', ['mcmv'], ['fullHero'])
    expect(r.premium.mcmv).toBe(false)
    expect(r.site.fullHero).toBe(false)
  })
})
