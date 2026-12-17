import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoriaSupabase } from '../helpers/memoria-supabase'
import type { CamposAnuncio } from '~~/shared/models/classificados'

/**
 * A escrita em `properties` é do repository de imóveis (reaproveitado, não
 * duplicado), e ele lê de volta por embed do PostgREST, que o fake em memória
 * não simula. O mock devolve o imóvel criado e deixa o teste conferir o que
 * `criarAnuncio` MANDOU gravar, que é a regra daqui.
 */
const createProperty = vi.fn()
const deleteProperty = vi.fn()
vi.mock('~~/server/repositories/property.repository', () => ({
  createProperty: (...a: unknown[]) => createProperty(...a),
  deleteProperty: (...a: unknown[]) => deleteProperty(...a),
}))

const {
  gerarCodigoAnuncio,
  criarAnuncio,
  criarAnunciante,
  buscarAnunciantePorUsuario,
  contarAnunciosNoLimite,
  listarAnunciosDoAnunciante,
  listarFila,
  listarParaCiclo,
  atualizarSituacao,
  salvarPendencia,
  apagarAnuncio,
  buscarAnuncio,
} = await import('~~/server/repositories/classificados.repository')
const { toAnunciante } = await import('~~/server/mappers/classificados.mapper')

const T = 't1'
const A = 'anunciante-a'

const campos: CamposAnuncio = {
  purpose: 'aluguel', type: 'apartamento', price: 1500, neighborhood: 'Centro',
  bedrooms: 2, bathrooms: 1, parking: 1, area: 60, description: 'Bom apartamento', whatsapp: '5567999999999',
}

function semear(situacoes: string[]) {
  const linhas = situacoes.map((situacao, i) => ({
    property_id: `p${i}`, tenant_id: T, anunciante_id: A, situacao, whatsapp: '5567999999999',
    pendencia: null, fotos_pendentes: [], motivo_recusa: null, numero_conferido: null, numero_conferido_em: null,
    publicado_em: null, expira_em: null, saiu_do_ar_em: null, recusado_em: null, encerramento: null, pelo_site: null,
  }))
  const props = linhas.map((l) => ({
    id: l.property_id, tenant_id: T, code: `C${l.property_id}`, type: 'casa', purpose: 'venda', price: 100,
    neighborhood: 'Centro', bedrooms: 1, bathrooms: 1, parking: 0, area: 50, description: 'x',
  }))
  return memoriaSupabase({ classificados_anuncios: linhas, properties: props, property_images: [] })
}

beforeEach(() => {
  createProperty.mockReset()
  deleteProperty.mockReset()
})

describe('gerarCodigoAnuncio', () => {
  test("começa com 'C' e usa só o alfabeto sem caracteres ambíguos", () => {
    for (let i = 0; i < 200; i++) expect(gerarCodigoAnuncio()).toMatch(/^C[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/)
  })

  test('não é constante', () => {
    expect(new Set(Array.from({ length: 50 }, gerarCodigoAnuncio)).size).toBeGreaterThan(40)
  })
})

describe('contarAnunciosNoLimite', () => {
  // Review Focus 2: a fila não pode ser caminho para furar o limite de 3.
  test('conta em_analise e no_ar; recusado fica de fora', async () => {
    const m = semear(['no_ar', 'no_ar', 'em_analise', 'recusado'])
    expect(await contarAnunciosNoLimite(m.db, T, A)).toBe(3)
  })

  test('encerrado e fora_do_ar não contam', async () => {
    const m = semear(['encerrado', 'fora_do_ar', 'no_ar'])
    expect(await contarAnunciosNoLimite(m.db, T, A)).toBe(1)
  })
})

describe('criarAnuncio: colisão de código', () => {
  const comTenant = () => memoriaSupabase({ tenants: [{ id: T, city: 'X', state: 'MS' }], classificados_anuncios: [], properties: [], property_images: [] })
  const conflito = () => Object.assign(new Error('dup'), { statusCode: 409 })

  test('409 na primeira tentativa sorteia outro código e cria o anúncio', async () => {
    const m = comTenant()
    createProperty.mockRejectedValueOnce(conflito()).mockResolvedValueOnce({ id: 'prop-2', code: 'CXYZ234' })
    await criarAnuncio(m.db, T, A, campos)
    expect(createProperty).toHaveBeenCalledTimes(2)
    expect(m.tabelas.classificados_anuncios![0]).toMatchObject({ property_id: 'prop-2' })
  })

  test('5 colisões seguidas: relança o 409 e não cria a lateral', async () => {
    const m = comTenant()
    createProperty.mockRejectedValue(conflito())
    await expect(criarAnuncio(m.db, T, A, campos)).rejects.toMatchObject({ statusCode: 409 })
    expect(createProperty).toHaveBeenCalledTimes(5)
    expect(m.tabelas.classificados_anuncios).toHaveLength(0)
  })
})

describe('criarAnuncio', () => {
  test('grava a property como rascunho e a lateral em em_analise', async () => {
    const m = memoriaSupabase({ tenants: [{ id: T, city: 'Campo Grande', state: 'MS' }], classificados_anuncios: [], properties: [], property_images: [] })
    createProperty.mockResolvedValue({ id: 'prop-1', code: 'CABC234' })

    await criarAnuncio(m.db, T, A, campos)

    const [, tenantId, input] = createProperty.mock.calls[0]!
    expect(tenantId).toBe(T)
    expect(input).toMatchObject({
      status: 'draft', city: 'Campo Grande', state: 'MS', purpose: 'aluguel', type: 'apartamento', price: 1500,
      title: 'Apartamento com 2 quartos para alugar no Centro',
    })
    expect(input.code).toMatch(/^C[A-Z2-9]{6}$/)
    // O WhatsApp é do anúncio de classificado, não da property: nunca vai a `properties`.
    expect(JSON.stringify(input)).not.toContain('5567999999999')
    expect(m.tabelas.classificados_anuncios).toHaveLength(1)
    expect(m.tabelas.classificados_anuncios![0]).toMatchObject({
      property_id: 'prop-1', tenant_id: T, anunciante_id: A, situacao: 'em_analise', whatsapp: '5567999999999',
    })
  })

  test('se a lateral falha, apaga a property para não deixar imóvel órfão', async () => {
    const m = memoriaSupabase({ tenants: [{ id: T, city: 'X', state: 'MS' }], properties: [] })
    createProperty.mockResolvedValue({ id: 'prop-1', code: 'CABC234' })
    const original = m.db.from
    m.db.from = (t: string) => {
      if (t !== 'classificados_anuncios') return original(t)
      const c: Record<string, unknown> = { insert: () => c, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'boom' } }).then(ok) }
      return c
    }
    await expect(criarAnuncio(m.db, T, A, campos)).rejects.toBeTruthy()
    expect(deleteProperty).toHaveBeenCalledWith(expect.anything(), T, 'prop-1')
  })
})

describe('anunciante', () => {
  test('criarAnunciante grava no tenant e o mapper devolve camelCase', async () => {
    const m = memoriaSupabase({ classificados_anunciantes: [] })
    const a = await criarAnunciante(m.db, T, {
      userId: 'u1', nome: 'Maria', email: 'm@x.com', whatsapp: '5567999999999',
      termosAceitosEm: '2026-12-17T10:00:00Z', criadoPor: null, consentimentoVerbalEm: null,
    })
    expect(a).toMatchObject({ nome: 'Maria', email: 'm@x.com', termosAceitosEm: '2026-12-17T10:00:00Z' })
    expect(m.tabelas.classificados_anunciantes![0]).toMatchObject({ tenant_id: T, user_id: 'u1' })
    expect(await buscarAnunciantePorUsuario(m.db, T, 'u1')).toMatchObject({ id: a.id })
    expect(await buscarAnunciantePorUsuario(m.db, 'outro-tenant', 'u1')).toBeNull()
  })
})

describe('leituras e atualização', () => {
  test('listarFila: em_analise e no_ar com pendência; no_ar limpo fica de fora', async () => {
    const m = semear(['em_analise', 'no_ar', 'no_ar', 'recusado'])
    m.tabelas.classificados_anuncios![1]!.pendencia = { campos: { description: 'nova' }, fotos: null, enviadaEm: '2026-12-17T10:00:00Z' }
    const fila = await listarFila(m.db, T)
    expect(fila.map((a) => a.propertyId).sort()).toEqual(['p0', 'p1'])
  })

  test('listarFila devolve o mais antigo primeiro, qualquer que seja a ordem de inserção', async () => {
    const m = semear(['em_analise', 'em_analise', 'no_ar'])
    Object.assign(m.tabelas.classificados_anuncios![0]!, { created_at: '2026-12-17T12:00:00Z' })
    Object.assign(m.tabelas.classificados_anuncios![1]!, { created_at: '2026-12-17T08:00:00Z' })
    Object.assign(m.tabelas.classificados_anuncios![2]!, { created_at: '2026-12-17T10:00:00Z', pendencia: { campos: {}, fotos: null, enviadaEm: 'x' } })
    expect((await listarFila(m.db, T)).map((a) => a.propertyId)).toEqual(['p1', 'p2', 'p0'])
  })

  test('listarParaCiclo traz no_ar, fora_do_ar, encerrado e recusado', async () => {
    const m = semear(['em_analise', 'no_ar', 'fora_do_ar', 'recusado', 'encerrado'])
    const l = await listarParaCiclo(m.db, T)
    expect(l.map((a) => a.situacao).sort()).toEqual(['encerrado', 'fora_do_ar', 'no_ar', 'recusado'])
  })

  test('atualizarSituacao aceita saiuDoArEm e traduz para snake_case', async () => {
    const m = semear(['no_ar'])
    await atualizarSituacao(m.db, T, 'p0', { situacao: 'fora_do_ar', saiuDoArEm: '2026-12-17T10:00:00Z', encerramento: 'expirou' })
    expect(m.tabelas.classificados_anuncios![0]).toMatchObject({ situacao: 'fora_do_ar', saiu_do_ar_em: '2026-12-17T10:00:00Z', encerramento: 'expirou' })
  })

  test('pendencia null zera também a lista de fotos pendentes', async () => {
    const m = semear(['no_ar'])
    Object.assign(m.tabelas.classificados_anuncios![0]!, { pendencia: { campos: {} }, fotos_pendentes: ['a.jpg'] })
    await atualizarSituacao(m.db, T, 'p0', { pendencia: null })
    expect(m.tabelas.classificados_anuncios![0]).toMatchObject({ pendencia: null, fotos_pendentes: [] })
  })

  test('salvarPendencia guarda a edição e os caminhos das fotos pendentes', async () => {
    const m = semear(['no_ar'])
    const p = { campos: { description: 'nova' }, fotos: [{ origem: 'pendente' as const, path: 'a/b.jpg', pathSm: 'a/b-sm.jpg' }, { origem: 'atual' as const, id: 'f1' }], enviadaEm: '2026-12-17T10:00:00Z' }
    const a = await salvarPendencia(m.db, T, A, 'p0', p)
    expect(a.pendencia).toEqual(p)
    expect(m.tabelas.classificados_anuncios![0]!.fotos_pendentes).toEqual(['a/b.jpg', 'a/b-sm.jpg'])
  })

  test('apagarAnuncio apaga a property pelo repository de imóveis, no tenant', async () => {
    const m = semear(['no_ar'])
    await apagarAnuncio(m.db, T, 'p0')
    expect(deleteProperty).toHaveBeenCalledWith(m.db, T, 'p0')
  })

  test('anuncio sem property correspondente não volta', async () => {
    const m = semear(['no_ar'])
    m.tabelas.properties = []
    expect(await buscarAnuncio(m.db, T, 'p0')).toBeNull()
    expect(await listarAnunciosDoAnunciante(m.db, T, A)).toEqual([])
  })
})

describe('mapper', () => {
  test('não devolve chave em snake_case, nem no anúncio nem no anunciante', async () => {
    const m = semear(['no_ar'])
    const a = await buscarAnuncio(m.db, T, 'p0')
    const todas = (o: unknown): string[] =>
      o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...todas(v)]) : []
    expect(todas(a).filter((k) => k.includes('_'))).toEqual([])
    expect(Object.keys(toAnunciante({
      id: '1', tenant_id: T, user_id: 'u', nome: 'n', email: 'e', whatsapp: 'w',
      termos_aceitos_em: null, criado_por: null, consentimento_verbal_em: null,
    })).filter((k) => k.includes('_'))).toEqual([])
  })

  test('não vaza tenant_id nem user_id do anunciante', () => {
    const a = toAnunciante({
      id: '1', tenant_id: T, user_id: 'u', nome: 'n', email: 'e', whatsapp: 'w',
      termos_aceitos_em: null, criado_por: null, consentimento_verbal_em: null,
    })
    expect(a).not.toHaveProperty('userId')
    expect(a).not.toHaveProperty('tenantId')
  })
})
