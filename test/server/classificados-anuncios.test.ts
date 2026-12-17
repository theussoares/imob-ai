import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoriaSupabase } from '../helpers/memoria-supabase'
import { idDeRota } from '~~/server/utils/validate'

/**
 * Ameaças cobertas:
 *  - furar o limite de 3 anúncios (criar, renovar de fora do ar, voltar de recusado);
 *  - anunciante agir no anúncio de outro (404, nunca 403) e tenant/anunciante vindos do corpo;
 *  - edição moderada ir direto ao ar sem moderação (só preço é imediato);
 *  - foto pendente sobrar no bucket (conta no teto de 15 e nunca é apagada) ao encerrar ou descartar edição;
 *  - anúncio sair do ar sem `saiuDoArEm` (o prazo de 60 dias para apagar nunca começaria);
 *  - anúncio nunca moderado ir ao ar por `renovar`;
 *  - aviso à moderação levar dado do anunciante, ou derrubar a requisição quando falha.
 */
const T = 't-classificados'
const SLUG = 'classificados'
const A = 'anunciante-a'
const B = 'anunciante-b'
const tenant = { id: T, slug: SLUG, name: 'Classificados', email: 'equipe@exemplo.com' }
const AGORA = new Date('2026-12-17T15:00:00.000Z')
const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const P3 = '33333333-3333-4333-8333-333333333333'
const P4 = '44444444-4444-4444-8444-444444444444'
const PB = '99999999-9999-4999-8999-999999999999'

const h = vi.hoisted(() => ({
  db: null as unknown,
  sessao: null as unknown,
  corpo: null as unknown,
  param: '' as string,
  avisos: [] as unknown[][],
  status: 200,
}))

vi.mock('~~/server/utils/classificados-auth', () => ({ requireAnunciante: async () => h.sessao }))
vi.mock('~~/server/utils/classificados-aviso', () => ({ avisarModeracao: async (...a: unknown[]) => { h.avisos.push(a) } }))
vi.mock('~~/server/repositories/property.repository', async () => {
  const real = await vi.importActual<typeof import('~~/server/repositories/property.repository')>('~~/server/repositories/property.repository')
  return {
    // O real checa código duplicado e lê colunas demais para a memória; o que o teste afirma é a linha gravada.
    createProperty: async (client: any, tenantId: string, input: Record<string, unknown>) => {
      const { data, error } = await client.from('properties').insert({ ...input, tenant_id: tenantId }).select('id').single()
      if (error) throw error
      return { id: data.id }
    },
    deleteProperty: vi.fn(),
    insertPropertyImages: real.insertPropertyImages,
    updatePropertyImageOrder: vi.fn(),
    deletePropertyImage: vi.fn(),
  }
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(AGORA)
  h.avisos = []
  h.corpo = null
  h.param = ''
  h.sessao = { user: { email_confirmed_at: '2026-12-01T00:00:00Z' }, tenant, anunciante: { id: A, criadoPor: null } }
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readBody', async () => h.corpo)
  vi.stubGlobal('getRouterParam', () => h.param)
  vi.stubGlobal('useTenantContext', () => tenant)
  vi.stubGlobal('serviceSupabase', () => h.db)
  vi.stubGlobal('idDeRota', idDeRota)
  vi.stubGlobal('setResponseStatus', (_e: unknown, s: number) => { h.status = s })
})
afterEach(() => vi.useRealTimers())

const rotas: Record<string, () => Promise<{ default: unknown }>> = {
  'anuncios.get': () => import('~~/server/api/classificados/anuncios.get'),
  'anuncios.post': () => import('~~/server/api/classificados/anuncios.post'),
  'anuncios/[id].get': () => import('~~/server/api/classificados/anuncios/[id].get'),
  'anuncios/[id].put': () => import('~~/server/api/classificados/anuncios/[id].put'),
  'anuncios/[id]/acao.post': () => import('~~/server/api/classificados/anuncios/[id]/acao.post'),
}
const handler = async (nome: string) => (await rotas[nome]!()).default as (e: unknown) => Promise<any>

function linha(id: string, anunciante: string, situacao: string, extra: Record<string, unknown> = {}, prop: Record<string, unknown> = {}) {
  return {
    anuncio: {
      property_id: id, tenant_id: T, anunciante_id: anunciante, situacao, whatsapp: '5567999999999',
      pendencia: null, fotos_pendentes: [], motivo_recusa: null, numero_conferido: '5567999999999', numero_conferido_em: '2026-12-01T00:00:00Z',
      publicado_em: '2026-12-01T00:00:00Z', expira_em: null, saiu_do_ar_em: null, recusado_em: null, removido_por_abuso_em: null, encerramento: null, pelo_site: null, ...extra,
    },
    prop: {
      id, tenant_id: T, code: `C${id.slice(0, 4)}`, type: 'casa', purpose: 'venda', price: 100000, status: 'active',
      neighborhood: 'Centro', bedrooms: 2, bathrooms: 1, parking: 0, area: 50, description: 'Casa antiga', title: 'Casa', ...prop,
    },
  }
}
function cenario(linhas: ReturnType<typeof linha>[]) {
  const m = memoriaSupabase({
    classificados_anuncios: linhas.map((l) => l.anuncio),
    properties: linhas.map((l) => l.prop),
    tenants: [{ id: T, city: 'Campo Grande', state: 'MS' }],
  })
  h.db = m.db
  return m
}
const situacaoDe = (m: ReturnType<typeof cenario>, id: string) => m.tabelas.classificados_anuncios!.find((r) => r.property_id === id)!
const imovelDe = (m: ReturnType<typeof cenario>, id: string) => m.tabelas.properties!.find((r) => r.id === id)!

const CAMPOS = { purpose: 'venda', type: 'casa', price: 250000, neighborhood: 'Centro', bedrooms: 2, bathrooms: 1, parking: 1, area: 80, description: 'Casa ampla', whatsapp: '(67) 99999-9999' }

describe('POST /api/classificados/anuncios', () => {
  test('o 4º anúncio com 3 no limite (2 no ar + 1 em análise) é 409', async () => {
    cenario([linha(P1, A, 'no_ar'), linha(P2, A, 'no_ar'), linha(P3, A, 'em_analise'), linha(P4, A, 'fora_do_ar')])
    h.corpo = { campos: CAMPOS, fotos: [] }
    await expect((await handler('anuncios.post'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(h.avisos).toHaveLength(0)
  })

  test('e-mail não confirmado é 403; conta criada pela equipe (criadoPor) passa', async () => {
    const m = cenario([])
    h.sessao = { user: { email_confirmed_at: null }, tenant, anunciante: { id: A, criadoPor: null } }
    h.corpo = { campos: CAMPOS, fotos: [] }
    await expect((await handler('anuncios.post'))({})).rejects.toMatchObject({ statusCode: 403 })
    expect(m.tabelas.classificados_anuncios).toHaveLength(0)

    h.sessao = { user: { email_confirmed_at: null }, tenant, anunciante: { id: A, criadoPor: 'user-da-equipe' } }
    const r = await (await handler('anuncios.post'))({})
    expect(r.situacao).toBe('em_analise')
  })

  test('cria em análise no tenant da sessão, ignora tenantId/anuncianteId do corpo, normaliza o WhatsApp e avisa a moderação', async () => {
    const m = cenario([])
    h.corpo = { campos: CAMPOS, fotos: [], tenantId: 'outro-tenant', anuncianteId: B, situacao: 'no_ar' }
    const r = await (await handler('anuncios.post'))({})
    expect(h.status).toBe(201)
    expect(r.situacao).toBe('em_analise')
    expect(r.campos.whatsapp).toBe('5567999999999')
    expect(r).not.toHaveProperty('tenant_id') // modelo do mapper, nunca a row
    const lateral = m.tabelas.classificados_anuncios![0]!
    expect(lateral.tenant_id).toBe(T)
    expect(lateral.anunciante_id).toBe(A)
    expect(lateral.situacao).toBe('em_analise')
    expect(m.tabelas.properties![0]!.status).toBe('draft')
    expect(h.avisos).toEqual([[tenant, 'anuncio', r.propertyId]])
  })

  test('WhatsApp inválido e campo fora da faixa são 400/422; foto planejada no POST é recusada (o imóvel ainda não existe)', async () => {
    cenario([])
    const post = await handler('anuncios.post')
    h.corpo = { campos: { ...CAMPOS, whatsapp: '9999' }, fotos: [] }
    await expect(post({})).rejects.toMatchObject({ statusCode: 400 })
    h.corpo = { campos: { ...CAMPOS, price: -1 }, fotos: [] }
    await expect(post({})).rejects.toMatchObject({ statusCode: 400 })
    h.corpo = { campos: { ...CAMPOS, type: 'castelo' }, fotos: [] }
    await expect(post({})).rejects.toMatchObject({ statusCode: 400 })
    h.corpo = { campos: CAMPOS, fotos: [{ origem: 'pendente', path: `${SLUG}/${P1}/a.jpg`, pathSm: `${SLUG}/${P1}/a.jpg` }] }
    await expect(post({})).rejects.toMatchObject({ statusCode: 400 })
  })
})

describe('GET /api/classificados/anuncios', () => {
  test('só os do anunciante da sessão, como modelo, com fotos pendentes em URL assinada', async () => {
    const m = cenario([
      linha(P1, A, 'no_ar', { pendencia: { campos: {}, fotos: [{ origem: 'pendente', path: `${SLUG}/${P1}/x.jpg`, pathSm: `${SLUG}/${P1}/x@sm.jpg` }], enviadaEm: 'x' } }),
      linha(PB, B, 'no_ar'),
    ])
    const r = await (await handler('anuncios.get'))({})
    expect(r.map((a: any) => a.propertyId)).toEqual([P1])
    expect(r[0]).not.toHaveProperty('tenant_id')
    expect(r[0].fotosPendentes[0].urlSm).toContain('classificados-pendentes')
    expect(r[0].fotosPendentes[0].urlSm).toContain('?sig')
    expect(m.consultas.filter((c) => c.table === 'classificados_anuncios').every((c) => c.eq.tenant_id === T && c.eq.anunciante_id === A)).toBe(true)
  })
})

describe('GET /api/classificados/anuncios/[id]', () => {
  test('anúncio de outro anunciante é 404', async () => {
    cenario([linha(PB, B, 'no_ar')])
    h.param = PB
    await expect((await handler('anuncios/[id].get'))({})).rejects.toMatchObject({ statusCode: 404 })
  })
  test('id malformado é 400', async () => {
    cenario([])
    h.param = 'nao-e-uuid'
    await expect((await handler('anuncios/[id].get'))({})).rejects.toMatchObject({ statusCode: 400 })
  })
})

describe('PUT /api/classificados/anuncios/[id]', () => {
  test('preço num anúncio no ar vai direto para o imóvel e não cria pendência', async () => {
    const m = cenario([linha(P1, A, 'no_ar')])
    h.param = P1
    h.corpo = { campos: { price: 120000 } }
    const r = await (await handler('anuncios/[id].put'))({})
    expect(imovelDe(m, P1).price).toBe(120000)
    expect(situacaoDe(m, P1).pendencia).toBeNull()
    expect(r.pendencia).toBeNull()
    expect(r.situacao).toBe('no_ar')
    expect(h.avisos).toHaveLength(0)
  })

  test('descrição num anúncio no ar NÃO muda o imóvel: vira pendência e a situação continua no_ar', async () => {
    const m = cenario([linha(P1, A, 'no_ar')])
    h.param = P1
    h.corpo = { campos: { description: 'Casa reformada', price: 110000 } }
    const r = await (await handler('anuncios/[id].put'))({})
    expect(imovelDe(m, P1).description).toBe('Casa antiga')
    expect(imovelDe(m, P1).price).toBe(110000)
    expect((situacaoDe(m, P1).pendencia as any).campos).toEqual({ description: 'Casa reformada' })
    expect(situacaoDe(m, P1).situacao).toBe('no_ar')
    expect(r.pendencia.campos.description).toBe('Casa reformada')
    expect(h.avisos).toEqual([[tenant, 'edicao', P1]])
  })

  test('campo moderado igual ao atual não cria pendência (a fila não enche de não-edições)', async () => {
    const m = cenario([linha(P1, A, 'no_ar')])
    h.param = P1
    h.corpo = { campos: { description: 'Casa antiga' } }
    await (await handler('anuncios/[id].put'))({})
    expect(situacaoDe(m, P1).pendencia).toBeNull()
    expect(h.avisos).toHaveLength(0)
  })

  test('fotos do plano viram pendência; arquivo que saiu do plano é apagado do bucket privado', async () => {
    const m = cenario([linha(P1, A, 'no_ar', { pendencia: { campos: {}, fotos: [{ origem: 'pendente', path: `${SLUG}/${P1}/velha.jpg`, pathSm: `${SLUG}/${P1}/velha.jpg` }], enviadaEm: 'x' }, fotos_pendentes: [`${SLUG}/${P1}/velha.jpg`] })])
    for (const n of ['velha.jpg', 'nova.jpg']) await m.db.storage.from('classificados-pendentes').upload(`${SLUG}/${P1}/${n}`, Buffer.from([1]))
    h.param = P1
    h.corpo = { campos: {}, fotos: [{ origem: 'pendente', path: `${SLUG}/${P1}/nova.jpg`, pathSm: `${SLUG}/${P1}/nova.jpg` }] }
    await (await handler('anuncios/[id].put'))({})
    expect((situacaoDe(m, P1).pendencia as any).fotos).toHaveLength(1)
    expect([...new Set(situacaoDe(m, P1).fotos_pendentes as string[])]).toEqual([`${SLUG}/${P1}/nova.jpg`])
    expect(m.noBucket('classificados-pendentes')).toEqual([`${SLUG}/${P1}/nova.jpg`])
  })

  test('editar só texto num anúncio com plano de fotos pendente NÃO apaga as fotos do plano', async () => {
    const a = `${SLUG}/${P1}/a.jpg`
    const b = `${SLUG}/${P1}/b.jpg`
    const plano = [{ origem: 'pendente', path: a, pathSm: a }, { origem: 'pendente', path: b, pathSm: b }]
    const m = cenario([linha(P1, A, 'no_ar', { pendencia: { campos: {}, fotos: plano, enviadaEm: 'x' }, fotos_pendentes: [a, b] })])
    for (const c of [a, b]) await m.db.storage.from('classificados-pendentes').upload(c, Buffer.from([1]))
    h.param = P1
    h.corpo = { campos: { description: 'Texto novo' } }
    await (await handler('anuncios/[id].put'))({})
    expect(m.noBucket('classificados-pendentes')).toEqual([a, b])
    expect((situacaoDe(m, P1).pendencia as any).fotos).toEqual(plano)
  })

  test('novo plano que tira uma foto pendente apaga exatamente esse arquivo', async () => {
    const a = `${SLUG}/${P1}/a.jpg`
    const b = `${SLUG}/${P1}/b.jpg`
    const m = cenario([linha(P1, A, 'no_ar', { pendencia: { campos: {}, fotos: [{ origem: 'pendente', path: a, pathSm: a }, { origem: 'pendente', path: b, pathSm: b }], enviadaEm: 'x' }, fotos_pendentes: [a, b] })])
    for (const c of [a, b]) await m.db.storage.from('classificados-pendentes').upload(c, Buffer.from([1]))
    h.param = P1
    h.corpo = { fotos: [{ origem: 'pendente', path: a, pathSm: a }] }
    await (await handler('anuncios/[id].put'))({})
    expect(m.noBucket('classificados-pendentes')).toEqual([a])
  })

  // Ameaça: upload que subiu e nunca entrou num plano (aba fechada, PUT que caiu). Só o plano anterior era limpo, e
  // o órfão ficava no bucket para sempre, contando no teto de 15 sem a tela ter como tirá-lo.
  test('salvar um plano apaga também o arquivo solto que nenhum plano citava (no ar e em análise)', async () => {
    for (const situacao of ['no_ar', 'em_analise'] as const) {
      const fica = `${SLUG}/${P1}/fica.jpg`
      const orfao = `${SLUG}/${P1}/orfao.jpg`
      const m = cenario([linha(P1, A, situacao)])
      for (const c of [fica, orfao]) await m.db.storage.from('classificados-pendentes').upload(c, Buffer.from([1]))
      h.param = P1
      h.corpo = { fotos: [{ origem: 'pendente', path: fica, pathSm: fica }] }
      await (await handler('anuncios/[id].put'))({})
      expect(m.noBucket('classificados-pendentes')).toEqual([fica])
    }
  })

  test('pendência em anúncio fora_do_ar não avisa a moderação (a fila só lista no_ar)', async () => {
    const m = cenario([linha(P1, A, 'fora_do_ar')])
    h.param = P1
    h.corpo = { campos: { description: 'Texto novo' } }
    await (await handler('anuncios/[id].put'))({})
    expect((situacaoDe(m, P1).pendencia as any).campos.description).toBe('Texto novo')
    expect(h.avisos).toHaveLength(0)
  })

  test('plano que cita foto pendente de OUTRO anúncio, ou foto atual que não é deste anúncio, é 400', async () => {
    cenario([linha(P1, A, 'no_ar')])
    h.param = P1
    h.corpo = { campos: {}, fotos: [{ origem: 'pendente', path: `${SLUG}/${PB}/x.jpg`, pathSm: `${SLUG}/${PB}/x.jpg` }] }
    await expect((await handler('anuncios/[id].put'))({})).rejects.toMatchObject({ statusCode: 400 })
    h.corpo = { campos: {}, fotos: [{ origem: 'atual', id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }] }
    await expect((await handler('anuncios/[id].put'))({})).rejects.toMatchObject({ statusCode: 400 })
  })

  test('em análise: tudo vai direto (inclusive WhatsApp e título) e a situação não muda', async () => {
    const m = cenario([linha(P1, A, 'em_analise')])
    h.param = P1
    h.corpo = { campos: { description: 'Nova', whatsapp: '67988887777', bedrooms: 3 } }
    await (await handler('anuncios/[id].put'))({})
    expect(imovelDe(m, P1).description).toBe('Nova')
    expect(imovelDe(m, P1).title).toContain('3 quartos')
    expect(situacaoDe(m, P1).whatsapp).toBe('5567988887777')
    expect(situacaoDe(m, P1).pendencia).toBeNull()
    expect(situacaoDe(m, P1).situacao).toBe('em_analise')
  })

  test('recusado volta para em_analise, limpa o motivo e avisa a moderação', async () => {
    const m = cenario([linha(P1, A, 'recusado', { motivo_recusa: 'Fotos ruins', recusado_em: '2026-12-10T00:00:00Z' })])
    h.param = P1
    h.corpo = { campos: { description: 'Corrigida' } }
    await (await handler('anuncios/[id].put'))({})
    expect(situacaoDe(m, P1).situacao).toBe('em_analise')
    expect(situacaoDe(m, P1).motivo_recusa).toBeNull()
    expect(situacaoDe(m, P1).recusado_em).toBeNull()
    expect(imovelDe(m, P1).description).toBe('Corrigida')
    expect(h.avisos).toEqual([[tenant, 'anuncio', P1]])
  })

  test('recusado com 3 no limite não volta para em_analise (409) e nada é gravado', async () => {
    const m = cenario([linha(P1, A, 'recusado'), linha(P2, A, 'no_ar'), linha(P3, A, 'no_ar'), linha(P4, A, 'em_analise')])
    h.param = P1
    h.corpo = { campos: { description: 'Corrigida' } }
    await expect((await handler('anuncios/[id].put'))({})).rejects.toMatchObject({ statusCode: 409 })
    expect(situacaoDe(m, P1).situacao).toBe('recusado')
    expect(imovelDe(m, P1).description).toBe('Casa antiga')
  })

  test('encerrado é 409 ("crie um novo")', async () => {
    const m = cenario([linha(P1, A, 'encerrado', { encerramento: 'vendido' })])
    h.param = P1
    h.corpo = { campos: { price: 1 } }
    await expect((await handler('anuncios/[id].put'))({})).rejects.toMatchObject({ statusCode: 409, statusMessage: expect.stringContaining('crie um novo') })
    expect(imovelDe(m, P1).price).toBe(100000)
  })

  test('anúncio de outro anunciante é 404 e a linha dele não muda', async () => {
    const m = cenario([linha(PB, B, 'no_ar')])
    h.param = PB
    h.corpo = { campos: { price: 1 } }
    await expect((await handler('anuncios/[id].put'))({})).rejects.toMatchObject({ statusCode: 404 })
    expect(imovelDe(m, PB).price).toBe(100000)
  })

  test('campo desconhecido é ignorado; valor inválido é 400', async () => {
    const m = cenario([linha(P1, A, 'no_ar')])
    h.param = P1
    h.corpo = { campos: { price: 90000, status: 'sold', tenant_id: 'x' } }
    await (await handler('anuncios/[id].put'))({})
    expect(imovelDe(m, P1).status).toBe('active')
    expect(imovelDe(m, P1).tenant_id).toBe(T)
    h.corpo = { campos: { whatsapp: '123' } }
    await expect((await handler('anuncios/[id].put'))({})).rejects.toMatchObject({ statusCode: 400 })
  })
})

describe('POST /api/classificados/anuncios/[id]/acao', () => {
  const acao = async (a: string, extra: Record<string, unknown> = {}) => {
    h.corpo = { acao: a, ...extra }
    return (await handler('anuncios/[id]/acao.post'))({})
  }

  test('renovar de fora_do_ar: no_ar, imóvel active, expira em 30 dias, saiuDoArEm zerado', async () => {
    const m = cenario([linha(P1, A, 'fora_do_ar', { saiu_do_ar_em: '2026-12-10T00:00:00Z' }, { status: 'draft' })])
    h.param = P1
    const r = await acao('renovar')
    expect(situacaoDe(m, P1).situacao).toBe('no_ar')
    expect(situacaoDe(m, P1).saiu_do_ar_em).toBeNull()
    expect(situacaoDe(m, P1).expira_em).toBe(new Date(AGORA.getTime() + 30 * 86_400_000).toISOString())
    expect(imovelDe(m, P1).status).toBe('active')
    expect(r.situacao).toBe('no_ar')
  })

  test('renovar de fora_do_ar com 3 no limite é 409', async () => {
    const m = cenario([linha(P1, A, 'fora_do_ar'), linha(P2, A, 'no_ar'), linha(P3, A, 'no_ar'), linha(P4, A, 'em_analise')])
    h.param = P1
    await expect(acao('renovar')).rejects.toMatchObject({ statusCode: 409 })
    expect(situacaoDe(m, P1).situacao).toBe('fora_do_ar')
  })

  test('renovar de no_ar não conta de novo contra o limite e só estende o prazo', async () => {
    const m = cenario([linha(P1, A, 'no_ar'), linha(P2, A, 'no_ar'), linha(P3, A, 'no_ar')])
    h.param = P1
    await acao('renovar')
    expect(situacaoDe(m, P1).expira_em).toBe(new Date(AGORA.getTime() + 30 * 86_400_000).toISOString())
  })

  test('renovar de fora_do_ar de anúncio que nunca foi aprovado é 409 (não pode ir ao ar sem moderação)', async () => {
    cenario([linha(P1, A, 'fora_do_ar', { publicado_em: null }, { status: 'draft' })])
    h.param = P1
    await expect(acao('renovar')).rejects.toMatchObject({ statusCode: 409 })
  })

  /**
   * Ameaça (H2 da auditoria, reproduzida em PoC): o anúncio de golpe derrubado por denúncia vira `recusado` mas guarda
   * `publicadoEm`. O golpista editava (o WhatsApp novo ia direto para a lateral e o anúncio voltava a `em_analise`),
   * tirava do ar e renovava: `renovar` só olhava `publicadoEm`, e o anúncio voltava ao ar com um número que ninguém
   * conferiu, entregue pelo redirect do contato.
   */
  test('derrubado por denúncia → edita o WhatsApp → tira do ar → renova: não volta ao ar nem entrega o número novo', async () => {
    const m = cenario([linha(P1, A, 'recusado', { removido_por_abuso_em: '2026-12-15T00:00:00Z', recusado_em: '2026-12-15T00:00:00Z' }, { status: 'draft' })])
    h.param = P1
    h.corpo = { campos: { whatsapp: '(11) 98888-7777', description: 'Agora vai' } }
    await (await handler('anuncios/[id].put'))({})
    expect(situacaoDe(m, P1).situacao).toBe('em_analise')

    await expect(acao('tirar_do_ar')).rejects.toMatchObject({ statusCode: 409 })
    await expect(acao('renovar')).rejects.toMatchObject({ statusCode: 409 })

    expect(situacaoDe(m, P1).situacao).toBe('em_analise')
    expect(imovelDe(m, P1).status).toBe('draft')
    const { buscarContatoDoAnuncio } = await import('~~/server/repositories/classificados.repository')
    expect(await buscarContatoDoAnuncio(m.db, T, imovelDe(m, P1).code as string)).toBeNull()
  })

  test.each([
    ['com remoção por denúncia ainda não revista', { removido_por_abuso_em: '2026-12-15T00:00:00Z' }],
    ['com WhatsApp diferente do conferido', { whatsapp: '5511988887777' }],
    ['sem número conferido', { numero_conferido: null }],
  ])('renovar fora_do_ar %s é 409 e o imóvel continua escondido', async (_n, extra) => {
    const m = cenario([linha(P1, A, 'fora_do_ar', extra, { status: 'draft' })])
    h.param = P1
    await expect(acao('renovar')).rejects.toMatchObject({ statusCode: 409 })
    expect(situacaoDe(m, P1).situacao).toBe('fora_do_ar')
    expect(imovelDe(m, P1).status).toBe('draft')
  })

  /**
   * I4 da revisão: tirar do ar um anúncio que nunca foi aprovado o deixava `fora_do_ar` sem `publicadoEm`, um beco
   * (não renova, não edita para reenviar) que o ciclo depois registrava em `classificados_encerrados` como se tivesse
   * ido ao ar. Agora é cancelar o envio: sai da fila e é apagado, sem resumo.
   */
  test('tirar_do_ar de anúncio em análise nunca aprovado cancela o envio: apaga o anúncio e os arquivos pendentes', async () => {
    const f = `${SLUG}/${P1}/p.jpg`
    const solto = `${SLUG}/${P1}/solto.jpg`
    const m = cenario([linha(P1, A, 'em_analise', { publicado_em: null, numero_conferido: null, pendencia: { campos: {}, fotos: [{ origem: 'pendente', path: f, pathSm: f }], enviadaEm: 'x' }, fotos_pendentes: [f] }, { status: 'draft' })])
    for (const c of [f, solto]) await m.db.storage.from('classificados-pendentes').upload(c, Buffer.from([1]))
    h.param = P1
    const { deleteProperty } = await import('~~/server/repositories/property.repository')
    expect(await acao('tirar_do_ar')).toEqual({ apagado: true })
    expect(deleteProperty).toHaveBeenLastCalledWith(m.db, T, P1)
    expect(m.noBucket('classificados-pendentes')).toEqual([])
    expect(m.tabelas.classificados_encerrados ?? []).toHaveLength(0)
  })

  test('tirar_do_ar de anúncio em reanálise depois de derrubado (já foi publicado) é 409: ele espera a moderação', async () => {
    const m = cenario([linha(P1, A, 'em_analise', {}, { status: 'draft' })])
    h.param = P1
    await expect(acao('tirar_do_ar')).rejects.toMatchObject({ statusCode: 409 })
    expect(situacaoDe(m, P1).situacao).toBe('em_analise')
  })

  test('renovar e tirar_do_ar fora das situações permitidas são 409', async () => {
    cenario([linha(P1, A, 'em_analise'), linha(P2, A, 'encerrado', { encerramento: 'vendido' }), linha(P3, A, 'recusado')])
    h.param = P1
    await expect(acao('renovar')).rejects.toMatchObject({ statusCode: 409 })
    h.param = P2
    await expect(acao('tirar_do_ar')).rejects.toMatchObject({ statusCode: 409 })
    await expect(acao('renovar')).rejects.toMatchObject({ statusCode: 409 })
    await expect(acao('vendido')).rejects.toMatchObject({ statusCode: 409 })
    h.param = P3
    await expect(acao('tirar_do_ar')).rejects.toMatchObject({ statusCode: 409 })
    await expect(acao('alugado')).rejects.toMatchObject({ statusCode: 409 })
  })

  test('alugado em anúncio em análise é 409 (só no ar ou fora do ar)', async () => {
    cenario([linha(P1, A, 'em_analise')])
    h.param = P1
    await expect(acao('alugado')).rejects.toMatchObject({ statusCode: 409 })
  })

  test('tirar_do_ar: fora_do_ar, imóvel draft e saiuDoArEm = agora (o prazo de 60 dias conta dele)', async () => {
    const m = cenario([linha(P1, A, 'no_ar')])
    h.param = P1
    await acao('tirar_do_ar')
    expect(situacaoDe(m, P1).situacao).toBe('fora_do_ar')
    expect(situacaoDe(m, P1).saiu_do_ar_em).toBe(AGORA.toISOString())
    expect(imovelDe(m, P1).status).toBe('draft')
  })

  test('tirar_do_ar descarta a edição pendente: zera a pendência e apaga as fotos do bucket privado', async () => {
    const f = `${SLUG}/${P1}/p.jpg`
    const m = cenario([linha(P1, A, 'no_ar', { pendencia: { campos: { description: 'x' }, fotos: [{ origem: 'pendente', path: f, pathSm: f }], enviadaEm: 'x' }, fotos_pendentes: [f] })])
    await m.db.storage.from('classificados-pendentes').upload(f, Buffer.from([1]))
    h.param = P1
    await acao('tirar_do_ar')
    expect(situacaoDe(m, P1).pendencia).toBeNull()
    expect(situacaoDe(m, P1).fotos_pendentes).toEqual([])
    expect(m.noBucket('classificados-pendentes')).toEqual([])
  })

  test('alugado pelo site: imóvel rented, encerramento alugado, peloSite, saiuDoArEm, pendência zerada e fotos pendentes apagadas', async () => {
    const f = `${SLUG}/${P1}/p.jpg`
    const sm = `${SLUG}/${P1}/p@sm.jpg`
    const m = cenario([linha(P1, A, 'no_ar', { pendencia: { campos: {}, fotos: [{ origem: 'pendente', path: f, pathSm: sm }], enviadaEm: 'x' }, fotos_pendentes: [f, sm] })])
    for (const c of [f, sm]) await m.db.storage.from('classificados-pendentes').upload(c, Buffer.from([1]))
    h.param = P1
    const r = await acao('alugado', { peloSite: true })
    expect(imovelDe(m, P1).status).toBe('rented')
    const l = situacaoDe(m, P1)
    expect(l.situacao).toBe('encerrado')
    expect(l.encerramento).toBe('alugado')
    expect(l.pelo_site).toBe(true)
    expect(l.saiu_do_ar_em).toBe(AGORA.toISOString())
    expect(l.pendencia).toBeNull()
    expect(l.fotos_pendentes).toEqual([])
    expect(m.noBucket('classificados-pendentes')).toEqual([])
    expect(r.encerramento).toBe('alugado')
  })

  test('vendido sem peloSite grava null; de fora_do_ar também vale', async () => {
    const m = cenario([linha(P1, A, 'fora_do_ar')])
    h.param = P1
    await acao('vendido')
    expect(imovelDe(m, P1).status).toBe('sold')
    expect(situacaoDe(m, P1).encerramento).toBe('vendido')
    expect(situacaoDe(m, P1).pelo_site).toBeNull()
  })

  test('ação desconhecida e peloSite que não é booleano são 400', async () => {
    cenario([linha(P1, A, 'no_ar')])
    h.param = P1
    await expect(acao('apagar')).rejects.toMatchObject({ statusCode: 400 })
    await expect(acao('vendido', { peloSite: 'sim' })).rejects.toMatchObject({ statusCode: 400 })
  })

  test('anúncio de outro anunciante é 404 e nada muda', async () => {
    const m = cenario([linha(PB, B, 'no_ar')])
    h.param = PB
    await expect(acao('tirar_do_ar')).rejects.toMatchObject({ statusCode: 404 })
    expect(situacaoDe(m, PB).situacao).toBe('no_ar')
    expect(imovelDe(m, PB).status).toBe('active')
  })

  /**
   * I3 da revisão: "sem `user`" significava "ação da equipe" e pulava a conferência de e-mail. Uma sessão montada sem
   * `user` por engano (um endpoint novo, um refactor do `requireAnunciante`) passaria calada. Agora a dispensa exige a
   * marca explícita `emNome: true`, e a ausência dos dois fecha.
   */
  test('sessão sem user e sem a marca emNome é 403 no que exige e-mail confirmado (falha fechada)', async () => {
    const m = cenario([linha(P1, A, 'fora_do_ar', {}, { status: 'draft' })])
    h.sessao = { tenant, anunciante: { id: A, criadoPor: null } }
    h.param = P1
    await expect(acao('renovar')).rejects.toMatchObject({ statusCode: 403 })
    expect(situacaoDe(m, P1).situacao).toBe('fora_do_ar')
    h.corpo = { campos: { description: 'x' } }
    await expect((await handler('anuncios/[id].put'))({})).rejects.toMatchObject({ statusCode: 403 })
  })

  test('renovar exige e-mail confirmado; tirar do ar e encerrar não', async () => {
    cenario([linha(P1, A, 'fora_do_ar'), linha(P2, A, 'no_ar')])
    h.sessao = { user: { email_confirmed_at: null }, tenant, anunciante: { id: A, criadoPor: null } }
    h.param = P1
    await expect(acao('renovar')).rejects.toMatchObject({ statusCode: 403 })
    h.param = P2
    await acao('tirar_do_ar')
  })
})

describe('upload de fotos em anúncio encerrado', () => {
  test('é 409 e nada sobe no bucket', async () => {
    const m = cenario([linha(P1, A, 'encerrado', { encerramento: 'alugado' })])
    const { adicionarFotosAnuncio } = await import('~~/server/utils/classificados-fotos')
    await expect(adicionarFotosAnuncio(m.db, { id: T, slug: SLUG }, A, P1, { fotos: [] })).rejects.toMatchObject({ statusCode: 409 })
    expect(m.eventosStorage.filter((e) => e.op === 'upload')).toHaveLength(0)
  })
})

describe('avisarModeracao', () => {
  const real = async () => {
    vi.doUnmock('~~/server/utils/classificados-aviso')
    vi.resetModules()
    return import('~~/server/utils/classificados-aviso')
  }

  test('o e-mail leva tipo, referência do anúncio e link da moderação, e nenhum dado do anunciante', async () => {
    const { emailNovoNaFila } = await import('~~/server/utils/email-templates')
    const c = emailNovoNaFila({ nomeSite: 'Classificados', tipo: 'edicao', propertyId: P1, link: 'https://x.exemplo/gestao/classificados/fila' })
    expect(c.assunto).toContain('edição')
    expect(c.texto).toContain(P1)
    expect(c.texto).toContain('https://x.exemplo/gestao/classificados/fila')
    expect(c.html).toContain(P1)
  })

  test('falha no envio é logada e NÃO lança', async () => {
    vi.doMock('~~/server/utils/mailer', () => ({ enviarEmail: async () => { throw new Error('provedor fora') } }))
    vi.doMock('~~/server/repositories/lead-alert.repository', () => ({ destinatariosDoAviso: async () => ['equipe@exemplo.com'] }))
    vi.doMock('~~/server/utils/portal-origin', () => ({ portalOrigin: async () => 'https://x.exemplo' }))
    vi.doMock('~~/server/utils/mail-sender', () => ({ remetenteDoTenant: async () => 'no-reply@exemplo' }))
    const { avisarModeracao } = await real()
    await expect(avisarModeracao(tenant as any, 'denuncia', P1)).resolves.toBeUndefined()
  })
})
