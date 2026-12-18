import { beforeEach, describe, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { memoriaSupabase } from '../helpers/memoria-supabase'
import { limparCacheDoSal, visitanteDoDia } from '~~/server/utils/classificados-visitante'

/**
 * Ameaças cobertas:
 *  - o WhatsApp do anunciante sair em HTML/JSON público: ele só existe no `Location` do 302, e o 302 só responde
 *    a anúncio NO AR deste tenant (anúncio em análise, de outro tenant ou inexistente é 404 igual);
 *  - raspagem em massa dos telefones pelo redirect: limite por IP (sem user-agent, então trocar o UA não escapa),
 *    e robô não recebe número;
 *  - a denúncia virar sonda de códigos (código desconhecido responde 202 como o válido), gravar quem denunciou,
 *    ou aceitar motivo/texto fora do combinado;
 *  - um anúncio nunca publicado responder 410 ("existiu") em vez de 404 no tenant de classificados.
 */
const T = 't-classificados'
const OUTRO_T = 't-outra'
const tenant = { id: T, slug: 'classificados', name: 'Classificados', classificados: true }
const IP = '203.0.113.77'
const UA = 'Mozilla/5.0 (Macintosh) Safari/605.1'
const FONE = '5567999998888'

const h = vi.hoisted(() => ({
  db: null as unknown,
  corpo: null as unknown,
  headers: {} as Record<string, string>,
  params: {} as Record<string, string>,
  query: {} as Record<string, string>,
  ativo: true,
  status: 0,
  resposta: {} as Record<string, string>,
  redirect: null as null | { local: string; codigo: number },
  ipHash: 'hash-ip' as string | null,
  avisos: [] as unknown[][],
}))

vi.mock('~~/server/utils/request-ip-hash', () => ({ requestIpHash: () => h.ipHash }))
vi.mock('~~/server/utils/portal-origin', () => ({ portalOrigin: async () => 'https://classificados.exemplo' }))
vi.mock('~~/server/utils/classificados-aviso', () => ({
  avisarModeracao: async (...a: unknown[]) => { h.avisos.push(a) },
}))

/* eslint-disable @typescript-eslint/no-explicit-any */
let m: ReturnType<typeof memoriaSupabase>

const agora = () => new Date().toISOString()

function banco(extra: Record<string, any[]> = {}) {
  m = memoriaSupabase({
    properties: [
      { id: 'p1', tenant_id: T, code: 'CABCD23', type: 'apartamento', purpose: 'aluguel', neighborhood: 'Centro', bedrooms: 2 },
      { id: 'p2', tenant_id: T, code: 'CEMANAL', type: 'casa', purpose: 'venda', neighborhood: 'Jardim', bedrooms: 3 },
      { id: 'p3', tenant_id: OUTRO_T, code: 'COUTRO2', type: 'casa', purpose: 'venda', neighborhood: 'Vila', bedrooms: 1 },
    ],
    classificados_anuncios: [
      { property_id: 'p1', tenant_id: T, situacao: 'no_ar', whatsapp: FONE, publicado_em: '2026-12-01T00:00:00Z' },
      { property_id: 'p2', tenant_id: T, situacao: 'em_analise', whatsapp: FONE, publicado_em: null },
      { property_id: 'p3', tenant_id: OUTRO_T, situacao: 'no_ar', whatsapp: FONE, publicado_em: '2026-12-01T00:00:00Z' },
    ],
    ...extra,
  })
  // Como o default `now()` do banco: sem isto as linhas do fake nascem no relógio do fake e a janela de 10 min não as vê.
  const from = m.db.from
  m.db.from = (t: string) => {
    const c = from(t)
    if (t === 'classificados_tentativas' || t === 'classificados_eventos') {
      const ins = c.insert
      c.insert = (v: any) => ins({ created_at: agora(), ...v })
    }
    return c
  }
  h.db = m.db
}

beforeEach(() => {
  h.corpo = null
  h.headers = { 'user-agent': UA, 'x-forwarded-for': IP, host: 'classificados.exemplo' }
  h.params = {}
  h.query = {}
  h.ativo = true
  h.status = 0
  h.resposta = {}
  h.redirect = null
  h.ipHash = 'hash-ip'
  h.avisos = []
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readBody', async () => h.corpo)
  vi.stubGlobal('getHeader', (_e: unknown, n: string) => h.headers[n.toLowerCase()])
  vi.stubGlobal('getRouterParam', (e: any, n: string) => e?.params?.[n] ?? h.params[n])
  vi.stubGlobal('getQuery', () => h.query)
  vi.stubGlobal('setHeader', (_e: unknown, n: string, v: string) => { h.resposta[n.toLowerCase()] = v })
  vi.stubGlobal('setResponseStatus', (_e: unknown, s: number) => { h.status = s })
  vi.stubGlobal('sendRedirect', (_e: unknown, local: string, codigo: number) => { h.redirect = { local, codigo }; return local })
  vi.stubGlobal('useTenantContext', () => ({ ...tenant, classificados: h.ativo }))
  vi.stubGlobal('serviceSupabase', () => h.db)
  limparCacheDoSal()
  banco()
})

const contato = async () => (await import('~~/server/api/classificados/contato/[codigo].get')).default as (e: unknown) => Promise<any>
const denuncia = async () => (await import('~~/server/api/classificados/denuncias.post')).default as (e: unknown) => Promise<any>
const eventos = () => m.tabelas.classificados_eventos ?? []

describe('GET /api/classificados/contato/[codigo]', () => {
  test('anúncio no ar: 302 para o wa.me do anunciante, com título e link, sem cache e sem indexação', async () => {
    h.params.codigo = 'CABCD23'
    await (await contato())({})

    expect(h.redirect?.codigo).toBe(302)
    expect(h.redirect?.local.startsWith(`https://wa.me/${FONE}?text=`)).toBe(true)
    const texto = decodeURIComponent(h.redirect!.local.split('?text=')[1]!)
    expect(texto).toContain('Apartamento com 2 quartos para alugar no Centro')
    expect(texto).toContain('https://classificados.exemplo/apartamento-2-quartos-centro/CABCD23')
    // O texto vai codificado: espaço, acento e dois-pontos soltos quebrariam a URL.
    expect(h.redirect!.local.split('?text=')[1]).not.toMatch(/[\s"]/)
    expect(h.resposta['cache-control']).toBe('no-store')
    expect(h.resposta['x-robots-tag']).toBe('noindex')
  })

  test('em análise, de outro tenant e inexistente respondem o mesmo 404 e não redirecionam', async () => {
    const f = await contato()
    for (const codigo of ['CEMANAL', 'COUTRO2', 'CZZZZZZ', '../x', 'abc']) {
      h.params.codigo = codigo
      await expect(f({})).rejects.toMatchObject({ statusCode: 404 })
    }
    expect(h.redirect).toBeNull()
    expect(eventos()).toHaveLength(0)
  })

  test('recurso desligado: 404', async () => {
    h.ativo = false
    h.params.codigo = 'CABCD23'
    await expect((await contato())({})).rejects.toMatchObject({ statusCode: 404 })
  })

  test('grava clique_whatsapp no servidor, com a origem pedida; origem desconhecida vira imovel', async () => {
    const f = await contato()
    h.params.codigo = 'CABCD23'
    h.query = { o: 'barra_fixa' }
    await f({})
    expect(eventos()).toHaveLength(1)
    expect(eventos()[0]).toMatchObject({ tenant_id: T, tipo: 'clique_whatsapp', property_id: 'p1', origem: 'barra_fixa' })

    banco()
    h.query = { o: '<script>' }
    await f({})
    expect(eventos()[0]).toMatchObject({ origem: 'imovel' })
  })

  test('o evento não guarda IP nem user-agent em claro', async () => {
    h.params.codigo = 'CABCD23'
    await (await contato())({})
    const json = JSON.stringify(eventos())
    expect(json).not.toContain(IP)
    expect(json).not.toContain('Macintosh')
    expect(json).not.toContain(FONE)
  })

  test('o 21º anúncio distinto na janela é 429, mesmo trocando o user-agent', async () => {
    const v = await visitanteDoDia({} as any, m.db)
    const recentes = Array.from({ length: 20 }, (_, i) => ({
      tenant_id: T, tipo: 'clique_whatsapp', chave_ip: v!.chaveIp, visitante: `v${i}`, property_id: `x${i}`, dia: v!.dia, created_at: agora(),
    }))
    banco({ classificados_eventos: recentes })
    h.params.codigo = 'CABCD23'
    h.headers['user-agent'] = 'Mozilla/5.0 (X11; Linux) Firefox/130.0'
    await expect((await contato())({})).rejects.toMatchObject({ statusCode: 429 })
    expect(h.redirect).toBeNull()
  })

  test('20 cliques antigos (fora dos 10 min) não bloqueiam', async () => {
    const v = await visitanteDoDia({} as any, m.db)
    const velhos = Array.from({ length: 20 }, (_, i) => ({
      tenant_id: T, tipo: 'clique_whatsapp', chave_ip: v!.chaveIp, visitante: `v${i}`, property_id: `x${i}`, dia: v!.dia,
      created_at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
    }))
    banco({ classificados_eventos: velhos })
    h.params.codigo = 'CABCD23'
    await (await contato())({})
    expect(h.redirect?.codigo).toBe(302)
  })

  /**
   * L4 da auditoria pedia um freio por anúncio, além do por IP. A primeira versão era um teto com 429 contado em
   * linhas de visitante, e virou arma (N1 da re-revisão / B-N1 da auditoria de 17/12): de 2 IPs, trocando o
   * user-agent, um concorrente enchia o teto do anúncio de outro e todo visitante legítimo levava 429, renovando a
   * rajada a cada 10 min. Decisão: o teto por anúncio não bloqueia ninguém. Ele conta IPs DISTINTOS e só avisa
   * (`classificados.contato.pico`, uma vez por janela, sem dado pessoal); quem freia é o limite por IP.
   */
  describe('pico de contatos num anúncio: alerta, nunca bloqueio', () => {
    let avisos: unknown[][]
    beforeEach(async () => {
      avisos = []
      vi.stubGlobal('logWarn', (...a: unknown[]) => { avisos.push(a) })
      const { esquecerPicos } = await import('~~/server/utils/classificados-pico')
      esquecerPicos()
    })
    const picos = () => avisos.filter((a) => a[0] === 'classificados.contato.pico')
    const deIpsDistintos = (n: number, dia: string, criadoEm = agora()) =>
      Array.from({ length: n }, (_, i) => ({
        tenant_id: T, tipo: 'clique_whatsapp', chave_ip: `ip${i}`, visitante: `outro${i}`, property_id: 'p1', dia, created_at: criadoEm,
      }))

    test('passou de 30 IPs distintos em 10 min: o visitante novo recebe o contato, o clique conta e sai um alerta só com código e contagem', async () => {
      const v = await visitanteDoDia({} as any, m.db)
      banco({ classificados_eventos: deIpsDistintos(30, v!.dia) })
      h.params.codigo = 'CABCD23'

      await (await contato())({})

      expect(h.redirect?.codigo).toBe(302)
      expect(eventos().filter((e) => e.tipo === 'clique_whatsapp' && e.visitante === v!.visitante)).toHaveLength(1)
      expect(picos()).toHaveLength(1)
      expect(picos()[0]![1]).toEqual({ tenant: 'classificados', codigo: 'CABCD23', ips: 31 })
      const json = JSON.stringify(picos())
      for (const pessoal of [IP, v!.chaveIp, v!.visitante, FONE]) expect(json).not.toContain(pessoal)
    })

    test('o alerta sai uma vez por janela, não a cada clique', async () => {
      const v = await visitanteDoDia({} as any, m.db)
      banco({ classificados_eventos: deIpsDistintos(30, v!.dia) })
      h.params.codigo = 'CABCD23'
      await (await contato())({})
      h.headers['x-forwarded-for'] = '198.51.100.9'
      h.ipHash = 'hash-outro-ip'
      await (await contato())({})

      expect(h.redirect?.codigo).toBe(302)
      expect(picos()).toHaveLength(1)
    })

    test('um IP trocando de user-agent pesa uma vez: 20 visitantes do mesmo IP + 10 outros não passam de 30', async () => {
      const v = await visitanteDoDia({} as any, m.db)
      const mesmoIp = Array.from({ length: 20 }, (_, i) => ({
        tenant_id: T, tipo: 'clique_whatsapp', chave_ip: 'ip-do-concorrente', visitante: `ua${i}`, property_id: 'p1', dia: v!.dia, created_at: agora(),
      }))
      banco({ classificados_eventos: [...mesmoIp, ...deIpsDistintos(10, v!.dia)] })
      h.params.codigo = 'CABCD23'

      await (await contato())({})

      expect(h.redirect?.codigo).toBe(302)
      expect(picos()).toHaveLength(0)
    })

    test('cliques fora da janela não contam para o pico', async () => {
      const v = await visitanteDoDia({} as any, m.db)
      banco({ classificados_eventos: deIpsDistintos(40, v!.dia, new Date(Date.now() - 11 * 60 * 1000).toISOString()) })
      h.params.codigo = 'CABCD23'
      await (await contato())({})
      expect(h.redirect?.codigo).toBe(302)
      expect(picos()).toHaveLength(0)
    })

    test('falha na contagem do pico não fecha o contato (o freio é o limite por IP, que continua falhando fechado)', async () => {
      const v = await visitanteDoDia({} as any, m.db)
      banco({ classificados_eventos: deIpsDistintos(30, v!.dia) })
      const from = m.db.from
      m.db.from = (t: string) => {
        const c = from(t)
        if (t === 'classificados_eventos') {
          const select = c.select
          // A contagem do pico é a única leitura que pede `chave_ip` como coluna.
          c.select = (cols?: string, o?: unknown) => {
            if (cols === 'chave_ip, visitante') c.then = (ok: (r: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'timeout' } }).then(ok)
            return select(cols, o)
          }
        }
        return c
      }
      h.params.codigo = 'CABCD23'
      await (await contato())({})
      expect(h.redirect?.codigo).toBe(302)
    })
  })

  /** 25 ads no ar, cada um com seu código: a rajada pede códigos diferentes, como o raspador. */
  function comVinteECincoAnuncios() {
    const codigos = Array.from({ length: 25 }, (_, i) => `CRAJ${String(i).padStart(3, '0')}`)
    banco({})
    m.tabelas.properties!.push(...codigos.map((code, i) => ({ id: `r${i}`, tenant_id: T, code, type: 'casa', purpose: 'venda', neighborhood: 'Centro', bedrooms: 2 })))
    m.tabelas.classificados_anuncios!.push(...codigos.map((_, i) => ({ property_id: `r${i}`, tenant_id: T, situacao: 'no_ar', whatsapp: FONE, publicado_em: '2026-12-01T00:00:00Z' })))
    return codigos
  }

  test('rajada de 25 pedidos simultâneos: no máximo 20 telefones entregues', async () => {
    const codigos = comVinteECincoAnuncios()
    const f = await contato()
    const locais: string[] = []
    vi.stubGlobal('sendRedirect', (_e: unknown, local: string) => { locais.push(local); return local })
    const r = await Promise.allSettled(codigos.map((codigo) => f({ params: { codigo } })))
    expect(locais.length).toBeLessThanOrEqual(20)
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(locais.length)
    for (const x of r) if (x.status === 'rejected') expect(x.reason).toMatchObject({ statusCode: 429 })
    // O clique que levou 429 não conta como clique: só ficam os que receberam o telefone.
    expect(eventos().filter((e) => e.tipo === 'clique_whatsapp')).toHaveLength(locais.length)
  })

  test('falha ao gravar o evento: falha fechada, sem telefone', async () => {
    h.params.codigo = 'CABCD23'
    const from = m.db.from
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_eventos') c.insert = () => Promise.resolve({ data: null, error: { code: '57P01', message: 'banco fora' } })
      return c
    }
    await expect((await contato())({})).rejects.toMatchObject({ statusCode: 503 })
    expect(h.redirect).toBeNull()
  })

  test('robô e prévia de link não recebem o número', async () => {
    h.headers['user-agent'] = 'WhatsApp/2.23 A'
    h.params.codigo = 'CABCD23'
    await expect((await contato())({})).rejects.toMatchObject({ statusCode: 404 })
    expect(h.redirect).toBeNull()
  })
})

describe('POST /api/classificados/denuncias', () => {
  const valida = { codigo: 'CABCD23', motivo: 'golpe', texto: '  pediu pix antes de mostrar  ' }

  test('grava só tenant, anúncio, motivo e texto aparado; 202; avisa a moderação', async () => {
    h.corpo = valida
    await (await denuncia())({})

    expect(h.status).toBe(202)
    const linhas = m.tabelas.classificados_denuncias ?? []
    expect(linhas).toHaveLength(1)
    const { id: _id, created_at: _c, updated_at: _u, quando: _q, ...gravado } = linhas[0]!
    expect(gravado).toEqual({ tenant_id: T, property_id: 'p1', motivo: 'golpe', texto: 'pediu pix antes de mostrar' })
    expect(JSON.stringify(linhas)).not.toContain(IP)
    expect(JSON.stringify(linhas)).not.toContain('hash-ip')
    expect(h.avisos).toEqual([[expect.objectContaining({ id: T }), 'denuncia', 'p1']])
  })

  test('texto é opcional', async () => {
    h.corpo = { codigo: 'CABCD23', motivo: 'outro' }
    await (await denuncia())({})
    expect(m.tabelas.classificados_denuncias![0]).toMatchObject({ texto: null })
  })

  test('motivo fora da lista: 400 e nada gravado', async () => {
    h.corpo = { ...valida, motivo: 'xyz' }
    await expect((await denuncia())({})).rejects.toMatchObject({ statusCode: 400 })
    expect(m.tabelas.classificados_denuncias ?? []).toHaveLength(0)
  })

  test('texto acima de 500 caracteres é recusado', async () => {
    h.corpo = { ...valida, texto: 'a'.repeat(501) }
    await expect((await denuncia())({})).rejects.toMatchObject({ statusCode: expect.any(Number) })
    expect(m.tabelas.classificados_denuncias ?? []).toHaveLength(0)
  })

  test('código desconhecido, em análise ou de outro tenant: mesmo 202, sem gravar nem avisar', async () => {
    const f = await denuncia()
    for (const codigo of ['CZZZZZZ', 'CEMANAL', 'COUTRO2']) {
      h.corpo = { ...valida, codigo }
      h.status = 0
      await f({})
      expect(h.status).toBe(202)
    }
    expect(m.tabelas.classificados_denuncias ?? []).toHaveLength(0)
    expect(h.avisos).toHaveLength(0)
  })

  test('4ª denúncia do mesmo IP em 10 min: 429; cada pedido válido grava uma tentativa', async () => {
    const f = await denuncia()
    h.corpo = valida
    for (let i = 0; i < 3; i++) await f({})
    const tentativas = m.tabelas.classificados_tentativas!
    expect(tentativas).toHaveLength(3)
    expect(tentativas[0]).toMatchObject({ tenant_id: T, acao: 'denuncia', ip_hash: 'hash-ip' })
    await expect(f({})).rejects.toMatchObject({ statusCode: 429 })
  })

  test('rajada de 5 denúncias simultâneas: no máximo 3 gravadas e avisadas', async () => {
    h.corpo = valida
    const f = await denuncia()
    const r = await Promise.allSettled(Array.from({ length: 5 }, () => f({})))
    // Na rajada todas gravam a tentativa antes de contar e todas veem 5: o certo é barrar demais, nunca de menos.
    expect((m.tabelas.classificados_denuncias ?? []).length).toBeLessThanOrEqual(3)
    expect(h.avisos.length).toBeLessThanOrEqual(3)
    expect(r.filter((x) => x.status === 'fulfilled').length).toBeLessThanOrEqual(3)
  })

  test('falha ao gravar a denúncia não vira 500: segue 202', async () => {
    h.corpo = valida
    const from = m.db.from
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_denuncias') c.insert = () => Promise.resolve({ data: null, error: { message: 'banco fora' } })
      return c
    }
    await (await denuncia())({})
    expect(h.status).toBe(202)
  })

  test('código desconhecido também conta no limite (senão serve de sonda sem freio)', async () => {
    h.corpo = { ...valida, codigo: 'CZZZZZZ' }
    await (await denuncia())({})
    expect(m.tabelas.classificados_tentativas).toHaveLength(1)
  })

  test('recurso desligado: 404', async () => {
    h.ativo = false
    h.corpo = valida
    await expect((await denuncia())({})).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('GET /api/properties/[code]/encerrado nos classificados', () => {
  /** O cache e o tenant são auto-imports do Nitro: aqui o cache só chama o carregador. */
  async function encerrado(linhaLateral: Record<string, unknown> | null, ativo = true) {
    // Script por tabela: o fake não filtra, e o que importa aqui é o que a lateral devolve para o imóvel.
    const { fakeSupabase } = await import('../helpers/fake-supabase')
    const linha = { id: 'p9', code: 'CENCER9', status: 'sold', purpose: 'venda', type: 'casa', bedrooms: 3, neighborhood: 'Centro', city: 'Três Lagoas', price: 100000 }
    h.db = fakeSupabase({
      properties: { data: [linha], error: null },
      classificados_anuncios: { data: linhaLateral ? [{ property_id: 'p9', ...linhaLateral }] : [], error: null },
    }).client
    h.ativo = ativo
    h.params.code = 'CENCER9'
    vi.stubGlobal('getRouterParam', (_e: unknown, n: string) => h.params[n])
    vi.stubGlobal('cached', async (_k: string, fn: () => unknown) => fn())
    vi.stubGlobal('tenantCacheKey', (t: string, k: string) => `${t}:${k}`)
    const f = (await import('~~/server/api/properties/[code]/encerrado.get')).default as (e: unknown) => Promise<any>
    return f({})
  }

  test('lateral sem publicado_em (nunca foi ao ar): 404', async () => {
    await expect(encerrado({ situacao: 'encerrado', publicado_em: null })).rejects.toMatchObject({ statusCode: 404 })
  })

  test('lateral encerrada que já foi publicada: 200 (a página manda 410)', async () => {
    const r = await encerrado({ situacao: 'encerrado', publicado_em: '2026-12-01T00:00:00Z', whatsapp: FONE })
    expect(r.imovel.status).toBe('sold')
    // O payload público é só isto: id interno, WhatsApp e situação da lateral não passam.
    expect(Object.keys(r).sort()).toEqual(['imovel', 'semelhantes'])
    const json = JSON.stringify(r)
    for (const proibido of ['propertyId', 'p9', FONE, 'whatsapp', 'situacao', 'anunciante']) expect(json).not.toContain(proibido)
  })

  test('fora do tenant de classificados nada muda: imóvel sem lateral segue 200', async () => {
    const r = await encerrado(null, false)
    expect(r.imovel.status).toBe('sold')
  })
})

describe('o telefone do anunciante só sai pelo redirect', () => {
  const raiz = resolve(__dirname, '..', '..')
  const fonte = (...p: string[]) => readFileSync(resolve(raiz, ...p), 'utf8')

  test('o repository público de imóveis não lê a lateral nem devolve whatsapp', async () => {
    const { fakeSupabase } = await import('../helpers/fake-supabase')
    const { getPropertyByCodeWithCaptador, listActivePropertyCards } = await import('~~/server/repositories/property.repository')
    const row = {
      id: 'p1', tenant_id: T, code: 'CABCD23', title: 'x', type: 'casa', purpose: 'venda', price: 1, neighborhood: 'Centro', city: 'Três Lagoas',
      state: 'MS', bedrooms: 1, suites: 0, bathrooms: 1, parking: 0, area: 1, high_standard: false, description: 'd', features: [], status: 'active',
      featured: false, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', whatsapp: FONE, anunciante_id: 'an1',
      situacao: 'no_ar', pendencia: { campos: {} }, email: 'a@b.c', property_images: [],
    }
    const { client } = fakeSupabase({ properties: { data: [row], error: null } })
    const json = JSON.stringify([await getPropertyByCodeWithCaptador(client, T, 'CABCD23'), await listActivePropertyCards(client, T)])
    for (const proibido of [FONE, 'wa.me', 'anunciante', 'pendencia', 'situacao', 'a@b.c']) expect(json).not.toContain(proibido)
  })

  test('os componentes públicos dos classificados recebem só o código', () => {
    for (const arq of ['SeloAnuncio.vue', 'DenunciarAnuncio.vue']) {
      const src = fonte('app', 'components', 'classificados', arq)
      expect(src).not.toMatch(/wa\.me|whatsapp/i)
    }
    const imovel = fonte('app', 'components', 'layout-portal', 'Imovel.vue')
    expect(imovel).toContain('/api/classificados/contato/')
    expect(imovel).toContain('nofollow')
  })

  test('robots.txt bloqueia o crawl do redirect e das denúncias', async () => {
    vi.stubGlobal('getRequestURL', () => new URL('https://classificados.exemplo'))
    vi.stubGlobal('getHostname', () => 'classificados.exemplo')
    vi.stubGlobal('setHeader', () => {})
    vi.stubGlobal('logWarn', () => {})
    vi.stubGlobal('errMessage', String)
    vi.doMock('~~/server/utils/tenant', () => ({
      getHostname: () => 'classificados.exemplo',
      isPlatformRootHost: () => false,
      resolveTenantForHost: async () => ({ id: T }),
    }))
    const f = (await import('~~/server/routes/robots.txt.get')).default as (e: unknown) => Promise<string>
    const txt = await f({ context: {} })
    expect(txt).toContain('Disallow: /api/classificados/')
    expect(txt).toContain('Allow: /')
    expect(txt).toContain('Sitemap: https://classificados.exemplo/sitemap.xml')
  })
})
