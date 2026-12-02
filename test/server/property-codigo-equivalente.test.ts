import { describe, expect, test } from 'vitest'
import {
  buscarPorCodigoOuEquivalente,
  codigoEquivalente,
  getPropertyByCode,
  getPropertyEncerradoByCode,
} from '~~/server/repositories/property.repository'
import { fakeSupabase, hadEq, type RecordedCall } from '../helpers/fake-supabase'

/**
 * Link de imóvel sem o zero à esquerda (`VD-63` para `VD-063`).
 *
 * O handoff de SEO da Olmi trazia `VD-63`, o imóvel é `VD-063` e o link dava
 * 404, contra a regra da spec de que imóvel ainda no banco não responde 404. A
 * ameaça do outro lado é o 301 permanente para o imóvel ERRADO, que o Google
 * guarda: daí os casos de ambiguidade e de código exato em outro status.
 *
 * O fake não filtra: devolve as rows na ordem das consultas a `properties` —
 * busca exata, candidatos, busca pelo código real.
 */

function row(over: Record<string, unknown> = {}) {
  return {
    id: 'p63',
    tenant_id: 't1',
    code: 'VD-063',
    title: 'Casa na Nova Três Lagoas',
    type: 'casa',
    purpose: 'venda',
    price: 350000,
    neighborhood: 'Nova Três Lagoas',
    city: 'Três Lagoas',
    state: 'MS',
    bedrooms: 3,
    suites: 1,
    bathrooms: 2,
    parking: 2,
    area: 180,
    high_standard: false,
    description: 'Casa',
    features: [],
    status: 'active',
    featured: false,
    created_at: '2026-08-21T10:00:00.000Z',
    updated_at: '2026-08-21T10:00:00.000Z',
    property_images: [],
    ...over,
  }
}

const vazio = { data: [], error: null }
const candidatos = (...codes: string[]) => ({ data: codes.map((code) => ({ code })), error: null })

const consultas = (calls: RecordedCall[]) => calls.filter((c) => c.table === 'properties' && c.method === 'select').length
const ilikes = (calls: RecordedCall[]) =>
  calls.filter((c) => c.table === 'properties' && c.method === 'ilike').map((c) => c.args[1])

const ativo = (client: unknown, code: string) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buscarPorCodigoOuEquivalente(client as any, 't1', code, (c) => getPropertyByCode(client as any, 't1', c))

describe('buscarPorCodigoOuEquivalente (imóvel ativo)', () => {
  test('VD-63 encontra o VD-063, e a página recebe o código real para o 301', async () => {
    const { client, calls } = fakeSupabase({ properties: [vazio, candidatos('VD-063', 'VD-163'), { data: [row()], error: null }] })

    const p = await ativo(client, 'VD-63')

    expect(p?.code).toBe('VD-063')
    expect(ilikes(calls)).toEqual(['VD-63', 'VD-%63', 'VD-063'])
  })

  test('link com o código exato não paga a busca por equivalente', async () => {
    const { client, calls } = fakeSupabase({ properties: { data: [row()], error: null } })

    expect((await ativo(client, 'VD-063'))?.code).toBe('VD-063')
    expect(consultas(calls)).toBe(1)
  })

  test('código sem nenhum imóvel equivalente continua 404', async () => {
    const { client, calls } = fakeSupabase({ properties: [vazio, candidatos('VD-163', 'VD-630')] })

    expect(await ativo(client, 'VD-63')).toBeNull()
    expect(consultas(calls)).toBe(2)
  })

  // VD-063 e VD-0063 no mesmo tenant: qualquer escolha é chute, e chute com 301
  // permanente é pior que o 404.
  test('dois equivalentes é ambiguidade: nada de redirect', async () => {
    const { client, calls } = fakeSupabase({ properties: [vazio, candidatos('VD-063', 'VD-0063')] })

    expect(await ativo(client, 'VD-63')).toBeNull()
    expect(consultas(calls)).toBe(2)
  })

  // A busca exata do ativo falha porque o próprio VD-63 está vendido: ele é o
  // imóvel do link e merece o 410, não um 301 para o VD-063 à venda.
  test('código exato em outro status vence o equivalente', async () => {
    const { client } = fakeSupabase({ properties: [vazio, candidatos('vd-63', 'VD-063')] })

    expect(await ativo(client, 'VD-63')).toBeNull()
  })

  test('código fora de prefixo + número não gera a segunda query', async () => {
    const { client, calls } = fakeSupabase({ properties: vazio })

    expect(await ativo(client, 'casa-3-quartos')).toBeNull()
    expect(await ativo(client, 'V.D0013')).toBeNull()
    expect(consultas(calls)).toBe(2) // uma busca exata para cada, nenhuma por equivalente
  })
})

describe('buscarPorCodigoOuEquivalente (imóvel encerrado, 410)', () => {
  const encerrado = (client: unknown, code: string) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    buscarPorCodigoOuEquivalente(client as any, 't1', code, (c) => getPropertyEncerradoByCode(client as any, 't1', c))

  test('VD-63 de um VD-063 vendido responde como encerrado, não 404', async () => {
    const vendido = { code: 'VD-063', status: 'sold', purpose: 'venda', type: 'casa', bedrooms: 3, neighborhood: 'Centro', city: 'Três Lagoas', price: 1 }
    const { client } = fakeSupabase({ properties: [vazio, candidatos('VD-063'), { data: [vendido], error: null }] })

    const r = await encerrado(client, 'VD-63')

    expect(r?.imovel.code).toBe('VD-063')
    expect(r?.imovel.status).toBe('sold')
  })

  test('sem equivalente, continua 404', async () => {
    const { client } = fakeSupabase({ properties: [vazio, vazio] })

    expect(await encerrado(client, 'VD-63')).toBeNull()
  })
})

describe('codigoEquivalente', () => {
  // service_role, sem RLS: sem o tenant no where, o VD-063 de outra
  // imobiliária viraria destino do 301.
  test('a busca de candidatos é escopada pelo tenant', async () => {
    const { client, calls } = fakeSupabase({ properties: candidatos('VD-063') })

    expect(await codigoEquivalente(client, 't1', 'VD-63')).toBe('VD-063')
    expect(hadEq(calls, 'properties', 'tenant_id')).toBe(true)
    expect(calls.find((c) => c.method === 'eq' && c.args[0] === 'tenant_id')?.args[1]).toBe('t1')
  })

  test('só lê o código, nunca a row', async () => {
    const { client, calls } = fakeSupabase({ properties: candidatos('VD-063') })

    await codigoEquivalente(client, 't1', 'VD-63')

    expect(calls.find((c) => c.method === 'select')?.args[0]).toBe('code')
  })

  // Resposta cortada no teto pode esconder um segundo equivalente; "único" ali
  // seria falso.
  test('resposta no teto de candidatos não redireciona', async () => {
    const muitos = ['VD-063', ...Array.from({ length: 49 }, (_, i) => `VD-${i + 1}63`)]
    const { client } = fakeSupabase({ properties: candidatos(...muitos) })

    expect(await codigoEquivalente(client, 't1', 'VD-63')).toBeNull()
  })

  test('formato inválido não chega ao banco', async () => {
    const { client, calls } = fakeSupabase({})

    expect(await codigoEquivalente(client, 't1', 'a%b')).toBeNull()
    expect(await codigoEquivalente(client, 't1', '63')).toBeNull()
    expect(calls).toHaveLength(0)
  })
})
