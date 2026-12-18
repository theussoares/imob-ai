import { describe, expect, test, vi } from 'vitest'
import { memoriaSupabase } from '../helpers/memoria-supabase'

vi.mock('~~/server/repositories/property.repository', () => ({ createProperty: vi.fn(), deleteProperty: vi.fn() }))

const { buscarAnuncioDoAnunciante, buscarAnuncio, salvarPendencia, listarAnunciosDoAnunciante, atualizarSituacao } =
  await import('~~/server/repositories/classificados.repository')

/**
 * Ameaça: o anunciante A age sobre o anúncio do anunciante B (mesmo tenant) ou
 * um tenant lê o anúncio de outro. O fake em memória filtra de verdade, então o
 * teste cai se um `.eq` sumir. Resposta é 404/null, e não 403: 403 confirmaria
 * que o id de outra pessoa existe.
 */
const T1 = 't1'
const T2 = 't2'

function linha(id: string, tenant: string, anunciante: string) {
  return {
    anuncio: {
      property_id: id, tenant_id: tenant, anunciante_id: anunciante, situacao: 'no_ar', whatsapp: '5567999999999',
      pendencia: null, fotos_pendentes: [], motivo_recusa: null, numero_conferido: null, numero_conferido_em: null,
      publicado_em: null, expira_em: null, saiu_do_ar_em: null, recusado_em: null, encerramento: null, pelo_site: null,
    },
    prop: {
      id, tenant_id: tenant, code: `C${id}`, type: 'casa', purpose: 'venda', price: 100,
      neighborhood: 'Centro', bedrooms: 1, bathrooms: 1, parking: 0, area: 50, description: 'x',
    },
  }
}

function cenario() {
  const dados = [linha('de-a', T1, 'A'), linha('de-b', T1, 'B'), linha('do-t2', T2, 'C')]
  return memoriaSupabase({
    classificados_anuncios: dados.map((d) => d.anuncio),
    properties: dados.map((d) => d.prop),
    property_images: [],
  })
}

describe('isolamento entre anunciantes do mesmo tenant', () => {
  test('buscarAnuncioDoAnunciante não devolve o anúncio de outro anunciante', async () => {
    const m = cenario()
    expect(await buscarAnuncioDoAnunciante(m.db, T1, 'A', 'de-b')).toBeNull()
    expect(await buscarAnuncioDoAnunciante(m.db, T1, 'A', 'de-a')).toMatchObject({ propertyId: 'de-a' })
  })

  test('salvarPendencia no anúncio de B rejeita com 404 e não altera a linha de B', async () => {
    const m = cenario()
    await expect(
      salvarPendencia(m.db, T1, 'A', 'de-b', { campos: { description: 'invasão' }, fotos: null, enviadaEm: '2026-12-17T10:00:00Z' }),
    ).rejects.toMatchObject({ statusCode: 404 })
    const b = m.tabelas.classificados_anuncios!.find((r) => r.property_id === 'de-b')!
    expect(b.pendencia).toBeNull()
    expect(b.fotos_pendentes).toEqual([])
  })

  test('listarAnunciosDoAnunciante traz só os do anunciante', async () => {
    const m = cenario()
    expect((await listarAnunciosDoAnunciante(m.db, T1, 'A')).map((a) => a.propertyId)).toEqual(['de-a'])
  })
})

describe('isolamento entre tenants', () => {
  test('buscarAnuncio em outro tenant devolve null', async () => {
    const m = cenario()
    expect(await buscarAnuncio(m.db, T2, 'de-a')).toBeNull()
    expect(await buscarAnuncio(m.db, T1, 'de-a')).toMatchObject({ propertyId: 'de-a' })
  })

  test('buscarAnuncioDoAnunciante com o tenant errado devolve null', async () => {
    const m = cenario()
    expect(await buscarAnuncioDoAnunciante(m.db, T2, 'A', 'de-a')).toBeNull()
  })

  test('atualizarSituacao com o tenant errado não altera a linha', async () => {
    const m = cenario()
    await atualizarSituacao(m.db, T2, 'de-a', { situacao: 'encerrado' })
    expect(m.tabelas.classificados_anuncios!.find((r) => r.property_id === 'de-a')!.situacao).toBe('no_ar')
  })
})
