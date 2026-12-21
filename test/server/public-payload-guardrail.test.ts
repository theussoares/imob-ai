import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import {
  listActiveProperties,
  listActivePropertyCards,
  getPropertyByCode,
  getPropertyByCodeWithCaptador,
  getPropertyEncerradoByCode,
} from '~~/server/repositories/property.repository'
import { getTenantBySlug } from '~~/server/repositories/tenant.repository'
import { fakeSupabase } from '../helpers/fake-supabase'
import { stripComments } from '../helpers/strip-comments'

/**
 * Guardrail do payload público.
 *
 * Antes, quem barrava coluna interna numa leitura pública era o BANCO: o papel
 * anon tem GRANT SELECT só nas colunas públicas de `properties`, então um
 * `select('*')` quebrava alto com "permission denied". Com as leituras públicas
 * passando pela service_role (que tem BYPASSRLS e enxerga tudo), esse grito
 * desapareceu — e foi por aí que `updated_by` foi para o JSON público.
 *
 * Estes testes recolocam a checagem na aplicação, em duas camadas:
 *  1. comportamental — o modelo devolvido não carrega coluna interna, não
 *     importa o que a query tenha trazido;
 *  2. estática — leitura pública não usa `select('*')`, com exceções nomeadas.
 *
 * A camada 2 é redundante por design: se a 1 já garante o payload, a 2 é o que
 * faz a revisão perceber o problema antes de rodar. "Do not depend on any
 * single control" (OWASP Authorization Cheat Sheet).
 */

/** Colunas que NUNCA podem sair numa resposta pública, por tabela. */
const INTERNAL_PROPERTY_COLUMNS = [
  'location',
  'broker_id',
  'owner_name',
  'owner_phone',
  'updated_by',
  'address_zip',
  'address_street',
  'address_number',
  // Lateral dos classificados (0081): o WhatsApp do anunciante só sai pelo 302 de /contato.
  'whatsapp',
  'anunciante_id',
  'email',
  'situacao',
  'pendencia',
]
const INTERNAL_MODEL_KEYS = [
  'location',
  'brokerId',
  'broker',
  'ownerName',
  'ownerPhone',
  'updatedBy',
  'addressZip',
  'addressStreet',
  'addressNumber',
  'whatsapp',
  'anuncianteId',
  'email',
  'situacao',
  'pendencia',
]

/** Row de imóvel COM todas as colunas internas preenchidas — o pior caso. */
function fullPropertyRow(over: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    tenant_id: 't1',
    code: 'NC-0231',
    title: 'Casa no Centro',
    type: 'casa',
    purpose: 'venda',
    price: 350000,
    neighborhood: 'Centro',
    city: 'Três Lagoas',
    state: 'MS',
    bedrooms: 3,
    suites: 1,
    bathrooms: 2,
    parking: 2,
    area: 180,
    high_standard: false,
    description: 'Imóvel bem localizado',
    features: ['quintal'],
    status: 'active',
    featured: false,
    created_at: '2026-08-21T10:00:00.000Z',
    updated_at: '2026-08-21T10:00:00.000Z',
    location: 'Rua Secreta, 123',
    address_zip: '79600000',
    address_street: 'Rua Secreta',
    address_number: '123',
    broker_id: 'b1',
    owner_name: 'Dono Silva',
    owner_phone: '5567999990000',
    updated_by: 'uuid-do-funcionario',
    // Colunas da lateral dos classificados, como se um select largo as trouxesse: o mapper precisa descartá-las.
    whatsapp: '5567999998888',
    anunciante_id: 'an1',
    email: 'dono@exemplo.com',
    situacao: 'no_ar',
    pendencia: { campos: { whatsapp: '5567999998888' } },
    property_images: [],
    ...over,
  }
}

const brokerRow = {
  id: 'b1',
  tenant_id: 't1',
  name: 'Ana',
  phone: '5567999991111',
  email: 'ana@exemplo.com',
  creci: '12345',
  active: true,
}

/** Leituras públicas de imóvel: qualquer visitante do site chega nelas. */
const PUBLIC_PROPERTY_READS: { name: string; run: (client: never) => Promise<unknown> }[] = [
  { name: 'listActiveProperties', run: (c) => listActiveProperties(c, 't1') },
  { name: 'listActivePropertyCards', run: (c) => listActivePropertyCards(c, 't1') },
  { name: 'getPropertyByCode', run: (c) => getPropertyByCode(c, 't1', 'NC-0231') },
  { name: 'getPropertyByCodeWithCaptador', run: (c) => getPropertyByCodeWithCaptador(c, 't1', 'NC-0231') },
]

describe('payload público de imóvel', () => {
  for (const { name, run } of PUBLIC_PROPERTY_READS) {
    test(`${name} não devolve coluna interna, mesmo com a row completa`, async () => {
      const { client } = fakeSupabase({
        properties: { data: [fullPropertyRow()], error: null },
        brokers: { data: [brokerRow], error: null },
      })

      const result = await run(client as never)
      const models = Array.isArray(result) ? result : [result]

      expect(models.length).toBeGreaterThan(0)
      for (const model of models) {
        const keys = Object.keys(model as Record<string, unknown>)
        const vazando = keys.filter((k) => INTERNAL_MODEL_KEYS.includes(k))
        expect(vazando, `${name} vazou: ${vazando.join(', ')}`).toEqual([])
      }
    })
  }

  // Antes o telefone do captador era a exceção deliberada. Agora o WhatsApp do
  // site é o da imobiliária, e do corretor só chega o recorte de PublicBroker.
  test('card não carrega nada de corretor', async () => {
    const { client } = fakeSupabase({
      properties: { data: [fullPropertyRow()], error: null },
      brokers: { data: [brokerRow], error: null },
    })

    const [card] = await listActivePropertyCards(client, 't1')

    const json = JSON.stringify(card)
    expect(json).not.toContain('5567999991111')
    expect(json).not.toContain('ana@exemplo.com')
    expect(json).not.toContain('12345')
    expect(Object.keys(card ?? {})).not.toContain('brokerPhone')
  })

  test('detalhe só mostra nome, foto, minibio e CRECI do captador', async () => {
    const { client } = fakeSupabase({
      properties: { data: [fullPropertyRow()], error: null },
      brokers: { data: [brokerRow], error: null },
    })

    const detalhe = await getPropertyByCodeWithCaptador(client, 't1', 'NC-0231')

    const json = JSON.stringify(detalhe)
    expect(json).not.toContain('5567999991111')
    expect(json).not.toContain('ana@exemplo.com')
    expect(Object.keys(detalhe?.capturedBy ?? {}).sort()).toEqual(['bio', 'creci', 'id', 'name', 'photoUrl'])
  })
})

describe('payload público de tenant', () => {
  test('getTenantBySlug não devolve updated_by', async () => {
    const { client } = fakeSupabase({
      tenants: {
        data: [
          {
            id: 't1',
            slug: 'tres-lagoas',
            name: 'Imóveis Exemplo',
            active: true,
            updated_by: 'uuid-do-funcionario',
          },
        ],
        error: null,
      },
    })

    const tenant = await getTenantBySlug(client, 'tres-lagoas')

    expect(Object.keys(tenant ?? {})).not.toContain('updatedBy')

    // `aiTone` foi deliberadamente mantido fora do modelo `Tenant`: `/api/tenant`
    // devolve `useTenantContext(event)` INTEIRO ao público, sem seleção de
    // campo, então qualquer propriedade mapeada em `toTenantModel` sai junto.
    // Desde a 0047 o `anon` também não lê `ai_tone` pelo PostgREST; e mesmo
    // antes, o payload público não tinha motivo para carregar configuração interna.
    // Se um dia alguém mapear `ai_tone` aqui "por conveniência", esta linha cai.
    expect(Object.keys(tenant ?? {})).not.toContain('aiTone')
  })
})

// ---------------------------------------------------------------------------

/**
 * Funções que podem usar `select('*')`, com o motivo. Lista de exceções: uma
 * função nova cai no teste por padrão ("deny by default", OWASP), e incluí-la
 * aqui é um ato consciente que aparece na revisão.
 */
const SELECT_ALL_PERMITIDO: Record<string, string> = {
  // Painel — só se chega nelas depois de `requireTenantMember`.
  attachBrokersAdmin: 'painel',
  listAllProperties: 'painel',
  listPropertiesPage: 'painel (lista paginada do gestão; passa pelo mapper do gestão)',
  listPropertiesByIds: 'painel (imóveis vinculados aos contratos do corretor; passa pelo mapper do gestão)',
  getPropertyById: 'painel',
  createProperty: 'painel (releitura pós-insert)',
  updateProperty: 'painel (releitura pós-update)',
  listBrokers: 'painel',
  getBroker: 'painel',
  createBroker: 'painel',
  updateBroker: 'painel',
  updateTenantSettings: 'painel',
  getMembership: 'painel',
  listLeads: 'painel',
  createLead: 'gravação, não leitura pública',
  createManualLead: 'painel',
  updateLead: 'painel',
  listMembers: 'painel',
  inviteMember: 'painel',
  // Cron de lembrete de leads: não há requisição pública, e o tenant vira
  // só nome e e-mail dentro de um aviso para a própria imobiliária.
  getTenantById: 'cron interno, sem payload público',
  // Só o painel a usa (modelo admin). O site lê o captador por fetchPublicCaptador.
  fetchBrokersById: 'helper do painel (modelo admin); o site usa fetchPublicCaptador, com colunas explícitas',
}

/** Nomes das funções do arquivo que chamam `.select('*')` / `.select(`*, ...`)`. */
function functionsUsingSelectAll(source: string): string[] {
  const code = stripComments(source)
  const bounds: { name: string; start: number }[] = []
  const fnRe = /(?:export\s+)?(?:async\s+)?function\s+(\w+)/g
  let m: RegExpExecArray | null
  while ((m = fnRe.exec(code))) bounds.push({ name: m[1]!, start: m.index })

  return bounds
    .filter(({ start }, i) => {
      const body = code.slice(start, bounds[i + 1]?.start ?? code.length)
      return /\.select\(\s*['"`]\s*\*/.test(body)
    })
    .map(({ name }) => name)
}

describe('leitura pública não usa select(*)', () => {
  const repos = ['property', 'broker', 'tenant', 'lead', 'member', 'portal-feed', 'classificados', 'classificados-rastreio']

  for (const repo of repos) {
    test(`${repo}.repository: todo select(*) é declarado`, () => {
      const source = readFileSync(join(process.cwd(), `server/repositories/${repo}.repository.ts`), 'utf8')

      const naoDeclaradas = functionsUsingSelectAll(source).filter((fn) => !(fn in SELECT_ALL_PERMITIDO))

      expect(
        naoDeclaradas,
        `usa select('*') sem estar em SELECT_ALL_PERMITIDO: ${naoDeclaradas.join(', ')}. ` +
          `Se for leitura pública, troque por lista de colunas explícita.`,
      ).toEqual([])
    })
  }

  test('o detector realmente acha select(*) — senão o teste acima passa vazio', () => {
    const source = `
      export async function comSelectAll(c) { return c.from('t').select('*') }
      export async function comColunas(c) { return c.from('t').select('id, code') }
      /** Doc comment citando select('*') não conta. */
      export async function soComentario(c) { return c.from('t').select('id') }
    `

    expect(functionsUsingSelectAll(source)).toEqual(['comSelectAll'])
  })
})

describe('imóvel encerrado (vendido, alugado, rascunho)', () => {
  const PROIBIDAS = [...INTERNAL_MODEL_KEYS, 'price', 'description', 'images', 'title']

  test('vendido devolve só identidade e tipo, sem preço, texto, fotos nem coluna interna', async () => {
    const { client } = fakeSupabase({
      properties: { data: [fullPropertyRow({ status: 'sold' })], error: null },
    })

    const r = await getPropertyEncerradoByCode(client, 't1', 'NC-0231')

    const keys = Object.keys(r?.imovel ?? {})
    expect(keys.filter((k) => PROIBIDAS.includes(k))).toEqual([])
    expect(r?.imovel.type).toBe('casa')
    expect(r?.imovel.status).toBe('sold')
    expect(JSON.stringify(r?.imovel)).not.toContain('350000')
    // `price` só vive em `referencia`, para escolher semelhantes.
    expect(r?.referencia.price).toBe(350000)
  })

  test('rascunho zera tipo, quartos, bairro e cidade', async () => {
    const { client } = fakeSupabase({
      properties: { data: [fullPropertyRow({ status: 'draft' })], error: null },
    })

    const r = await getPropertyEncerradoByCode(client, 't1', 'NC-0231')

    expect(r?.imovel).toMatchObject({ status: 'draft', purpose: null, type: null, bedrooms: null, neighborhood: null, city: null })
  })

  test('query escopada por tenant, só status encerrados, código escapado e colunas explícitas', async () => {
    const { client, calls } = fakeSupabase({
      properties: { data: [fullPropertyRow({ status: 'rented' })], error: null },
    })

    await getPropertyEncerradoByCode(client, 't1', 'a%b_c')

    expect(calls).toContainEqual({ table: 'properties', method: 'eq', args: ['tenant_id', 't1'] })
    expect(calls).toContainEqual({ table: 'properties', method: 'in', args: ['status', ['sold', 'rented', 'draft']] })
    expect(calls).toContainEqual({ table: 'properties', method: 'ilike', args: ['code', 'a\\%b\\_c'] })
    const select = calls.find((c) => c.method === 'select')
    expect(select?.args[0]).toBe('id, code, status, purpose, type, bedrooms, neighborhood, city, price')
  })

  test('sem linha devolve null', async () => {
    const { client } = fakeSupabase({ properties: { data: [], error: null } })

    expect(await getPropertyEncerradoByCode(client, 't1', 'NC-0231')).toBeNull()
  })
})
