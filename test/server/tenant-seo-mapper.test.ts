import { describe, expect, test } from 'vitest'
import { toTenantModel, type TenantPublicRow } from '~~/server/mappers/tenant.mapper'

/**
 * As três colunas são JSONB/texto sem CHECK e entram inteiras no HTML público:
 * linha gravada por SQL direto não pode levar chave de página arbitrária, horário
 * quebrado nem URL fora de https para o site. O mapper saneia na leitura.
 */
function row(extra: Record<string, unknown>): TenantPublicRow {
  return { id: 't1', slug: 'x', name: 'X', active: true, ...extra } as unknown as TenantPublicRow
}

describe('toTenantModel — SEO por tenant', () => {
  test('seo_pages descarta chave desconhecida e página fora da lista', () => {
    const t = toTenantModel(row({ seo_pages: { home: { title: 'X', lixo: 1 }, '../a': {} } }))
    expect(t.seoPages).toEqual({ home: { title: 'X' } })
  })

  test('opening_hours quebrado vira lista vazia', () => {
    expect(toTenantModel(row({ opening_hours: 'quebrado' })).openingHours).toEqual([])
  })

  test('google_business_url fora de https vira null', () => {
    expect(toTenantModel(row({ google_business_url: 'http://x' })).googleBusinessUrl).toBeNull()
  })

  test('colunas ausentes dão os vazios', () => {
    const t = toTenantModel(row({}))
    expect(t.seoPages).toEqual({})
    expect(t.openingHours).toEqual([])
    expect(t.googleBusinessUrl).toBeNull()
  })
})
