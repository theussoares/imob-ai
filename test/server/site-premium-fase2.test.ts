import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { Tenant } from '~~/shared/models/tenant'
import { listPublicReviews, updateReview } from '~~/server/repositories/review.repository'
import { buildLlmsTxt } from '~~/server/utils/markdown'
import { sitemapUrls } from '~~/server/utils/sitemap'
import { sanitizePremiumSite, PREMIUM_SITE_OFF } from '~~/shared/utils/premium-site'
import { PREMIUM_SECTION_FEATURE } from '~~/shared/models/premium-site'
import { toPropertyRow } from '~~/server/mappers/property.mapper'
import { fakeSupabase } from '../helpers/fake-supabase'
import { imovelPublico } from '../helpers/imovel-publico'

const ORIGIN = 'https://www.olmiimoveis.com.br'
const MIGRATION = readFileSync(join(process.cwd(), 'supabase/migrations/0073_site_premium.sql'), 'utf8').replace(/--.*$/gm, '')

const premiumComMcmv = sanitizePremiumSite({
  sections: { mcmv: true },
  mcmv: { faixas: [{ name: 'Faixa 1', income: 'Até R$ 2.850' }], checkedOn: '2026-12-01' },
})
const tenant = (premiumSite = PREMIUM_SITE_OFF) =>
  ({ name: 'OLMI Imóveis', city: 'Três Lagoas', state: 'MS', aboutEnabled: false, premiumSite }) as Tenant

describe('0073: o que é público e o que só o servidor lê', () => {
  test('tenant_reviews: RLS ligada e revoke de anon E authenticated (tem nome de pessoa não moderado)', () => {
    expect(MIGRATION).toMatch(/alter table public\.tenant_reviews enable row level security/i)
    expect(MIGRATION).toMatch(/revoke all on public\.tenant_reviews from anon, authenticated/i)
    expect(MIGRATION).not.toMatch(/create policy[^;]*tenant_reviews/i)
  })

  test('accepts_mcmv no grant do anon (o select explícito do catálogo cairia sem ele)', () => {
    expect(MIGRATION).toMatch(/grant select \(accepts_mcmv\) on public\.properties to anon/i)
  })

  test('cada seção premium tem o seu recurso na lista fechada, sem perder os anteriores', () => {
    // Uma flag por seção é o que deixa vender a página do MCMV sem as
    // avaliações. Se o mapa do código ganhar um recurso que a constraint não
    // conhece, o insert em `tenant_features` cai — e a seção nunca liga.
    const lista = MIGRATION.match(/check \(feature in \(([^)]*)\)\)/)?.[1] ?? ''
    const recursos = [...lista.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
    for (const antigo of ['portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias']) expect(recursos).toContain(antigo)
    for (const novo of Object.values(PREMIUM_SECTION_FEATURE)) expect(recursos).toContain(novo)
    expect(recursos).not.toContain('premium')
  })
})

describe('avaliações: escopo por tenant e só publicadas', () => {
  test('a leitura pública filtra tenant e status, lista colunas e abrevia o nome', async () => {
    const db = fakeSupabase({
      tenant_reviews: {
        data: [{ author_name: 'Maria da Silva', rating: 5, body: 'Ótimo', reviewed_on: '2026-10-01', source: 'google' }],
        error: null,
      },
    })
    const r = await listPublicReviews(db.client as never, 't1')
    expect(r).toEqual([{ authorName: 'Maria S.', rating: 5, body: 'Ótimo', reviewedOn: '2026-10-01', source: 'google' }])
    const chain = db.calls.filter((c) => c.table === 'tenant_reviews')
    expect(chain).toContainEqual(expect.objectContaining({ method: 'eq', args: ['tenant_id', 't1'] }))
    expect(chain).toContainEqual(expect.objectContaining({ method: 'eq', args: ['status', 'approved'] }))
    const select = chain.find((c) => c.method === 'select')
    expect(select?.args[0]).not.toContain('*')
    expect(select?.args[0]).not.toContain('status')
  })

  test('o update de outro tenant não acha a linha (tenant_id no where)', async () => {
    const db = fakeSupabase({ tenant_reviews: { data: null, error: null } })
    const r = await updateReview(
      db.client as never,
      't1',
      '00000000-0000-0000-0000-000000000000',
      { authorName: 'A', rating: 5, body: 'b', reviewedOn: '2026-01-01', source: 'manual', status: 'approved' },
      'u1',
    )
    expect(r).toBeNull()
    expect(db.calls).toContainEqual(expect.objectContaining({ table: 'tenant_reviews', method: 'eq', args: ['tenant_id', 't1'] }))
    const update = db.calls.find((c) => c.method === 'update')
    expect(update?.args[0]).not.toHaveProperty('tenant_id')
  })
})

describe('MCMV no sitemap e no llms.txt só quando a página existe', () => {
  test('ativa: entra com lastmod da conferência', () => {
    const urls = sitemapUrls(ORIGIN, tenant(premiumComMcmv), [])
    expect(urls).toContainEqual({ loc: `${ORIGIN}/minha-casa-minha-vida`, lastmod: '2026-12-01', priority: '0.9' })
    const txt = buildLlmsTxt(tenant(premiumComMcmv), [imovelPublico({ acceptsMcmv: true })], ORIGIN)
    expect(txt).toContain('[Minha Casa Minha Vida em Três Lagoas](https://www.olmiimoveis.com.br/minha-casa-minha-vida): faixas conferidas em 01/12/2026, 1 imóvel aceita o programa')
  })

  test('sem o pacote (payload efetivo zerado): fora', () => {
    expect(sitemapUrls(ORIGIN, tenant(), []).some((u) => u.loc.includes('minha-casa'))).toBe(false)
    expect(buildLlmsTxt(tenant(), [], ORIGIN)).not.toContain('Minha Casa')
  })
})

describe('aceita MCMV no cadastro', () => {
  const base = { code: 'VD-1', title: 'Casa', type: 'casa', purpose: 'venda', price: 1 } as const

  test('ausente no corpo não mexe na coluna (formulário antigo não desmarca)', () => {
    expect(toPropertyRow({ ...base }, 't1')).not.toHaveProperty('accepts_mcmv')
  })

  test('aluguel nunca grava true', () => {
    expect(toPropertyRow({ ...base, purpose: 'aluguel', acceptsMcmv: true }, 't1').accepts_mcmv).toBe(false)
    expect(toPropertyRow({ ...base, acceptsMcmv: true }, 't1').accepts_mcmv).toBe(true)
  })
})
