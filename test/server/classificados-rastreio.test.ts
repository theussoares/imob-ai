import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoriaSupabase } from '../helpers/memoria-supabase'
import { limparCacheDoSal } from '~~/server/utils/classificados-visitante'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Ameaças cobertas:
 *  - o visitante do dia ser ligável entre dias (sal do dia UTC em vez do de Brasília) ou guardar IP;
 *  - contador inflável de fora: clique no WhatsApp vindo do navegador, código de anúncio de outro tenant ou fora
 *    do ar, robô e prévia de link contando como visita;
 *  - dado pessoal entrando por campo livre: referrer completo, query string no caminho, filtro desconhecido.
 */
const T = 't-classificados'
const OUTRO_T = 't-outra'
const tenant = { id: T, slug: 'classificados', name: 'Classificados' }
const IP = '203.0.113.77'
const UA = 'Mozilla/5.0 (Macintosh) Safari/605.1'

const h = vi.hoisted(() => ({
  db: null as unknown,
  corpo: null as unknown,
  headers: {} as Record<string, string>,
  ativo: true,
  status: 0,
  agora: null as Date | null,
}))

/* eslint-disable @typescript-eslint/no-explicit-any */
let m: ReturnType<typeof memoriaSupabase>
let chamadasRpc: { nome: string; args: any }[]

/** A memória não conhece o índice único parcial nem a rpc: simulados aqui, como o banco da 0077 faz. */
function banco(inicial: Record<string, any[]> = {}) {
  m = memoriaSupabase(inicial)
  chamadasRpc = []
  const from = m.db.from
  m.db.from = (t: string) => {
    const c = from(t)
    if (t === 'classificados_eventos') {
      const ins = c.insert
      c.insert = (v: any) => {
        const dedup = ['abertura', 'clique_whatsapp'].includes(v.tipo) && v.visitante != null
        const repetido = m.tabelas.classificados_eventos!.some(
          (r) => r.tenant_id === v.tenant_id && r.tipo === v.tipo && r.property_id === v.property_id && r.visitante === v.visitante && r.dia === v.dia,
        )
        if (dedup && repetido) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key' } })
        return ins(v)
      }
    }
    return c
  }
  m.db.rpc = async (nome: string, args: any) => {
    chamadasRpc.push({ nome, args })
    return { data: null, error: null }
  }
  h.db = m.db
}

beforeEach(() => {
  h.corpo = null
  h.headers = { 'user-agent': UA, 'x-forwarded-for': IP, host: 'classificados.exemplo' }
  h.ativo = true
  h.status = 0
  h.agora = null
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readRawBody', async () => (h.corpo === null ? undefined : typeof h.corpo === 'string' ? h.corpo : JSON.stringify(h.corpo)))
  vi.stubGlobal('getHeader', (_e: unknown, n: string) => h.headers[n.toLowerCase()])
  vi.stubGlobal('useTenantContext', () => ({ ...tenant, classificados: h.ativo }))
  vi.stubGlobal('serviceSupabase', () => h.db)
  vi.stubGlobal('setResponseStatus', (_e: unknown, s: number) => { h.status = s })
  limparCacheDoSal()
  banco()
})

const visitante = async (agora: Date) => {
  const { visitanteDoDia } = await import('~~/server/utils/classificados-visitante')
  return visitanteDoDia({} as any, m.db, agora)
}
const eventos = () => m.tabelas.classificados_eventos ?? []
const evento = async (corpo: unknown) => {
  h.corpo = corpo
  const fn = (await import('~~/server/api/classificados/eventos.post')).default as (e: unknown) => Promise<unknown>
  const r = await fn({})
  expect(h.status).toBe(204)
  expect(r).toBeUndefined()
}

const anuncio = (n: number, extra: { tenant?: string; situacao?: string } = {}) => ({
  prop: { id: `p${n}`, tenant_id: extra.tenant ?? T, code: `CAAA${String(n).padStart(3, '0')}` },
  an: { property_id: `p${n}`, tenant_id: extra.tenant ?? T, situacao: extra.situacao ?? 'no_ar' },
})
const comAnuncios = (...as: ReturnType<typeof anuncio>[]) =>
  banco({ properties: as.map((a) => a.prop), classificados_anuncios: as.map((a) => a.an) })

describe('visitanteDoDia', () => {
  test('mesmo IP e user-agent no mesmo dia de Brasília: mesmo visitante', async () => {
    const a = await visitante(new Date('2026-12-17T12:00:00Z'))
    const b = await visitante(new Date('2026-12-17T20:00:00Z'))
    expect(a?.visitante).toMatch(/^[0-9a-f]{64}$/)
    expect(a).toEqual(b)
    expect(a?.dia).toBe('2026-12-17')
  })

  test('virada do dia de Brasília (02:59 e 03:01 UTC): visitantes diferentes, sal do dia de Brasília', async () => {
    const antes = await visitante(new Date('2026-12-18T02:59:00Z'))
    const depois = await visitante(new Date('2026-12-18T03:01:00Z'))
    expect(antes?.dia).toBe('2026-12-17')
    expect(depois?.dia).toBe('2026-12-18')
    expect(antes?.visitante).not.toBe(depois?.visitante)
    expect(m.tabelas.classificados_sal!.map((r) => r.dia).sort()).toEqual(['2026-12-17', '2026-12-18'])
  })

  test('o sal do dia nasce uma vez e é reaproveitado', async () => {
    await visitante(new Date('2026-12-17T12:00:00Z'))
    await visitante(new Date('2026-12-17T13:00:00Z'))
    expect(m.tabelas.classificados_sal).toHaveLength(1)
    expect(m.tabelas.classificados_sal![0]!.sal).toMatch(/^[0-9a-f]{64}$/)
  })

  test('IP ou user-agent diferentes: visitante diferente', async () => {
    const a = await visitante(new Date('2026-12-17T12:00:00Z'))
    h.headers['x-forwarded-for'] = '198.51.100.9'
    const b = await visitante(new Date('2026-12-17T12:00:00Z'))
    h.headers['user-agent'] = 'Mozilla/5.0 (X11) Firefox/130'
    const c = await visitante(new Date('2026-12-17T12:00:00Z'))
    expect(new Set([a?.visitante, b?.visitante, c?.visitante]).size).toBe(3)
  })

  test('robô (Googlebot, prévia do WhatsApp, sem user-agent): null', async () => {
    for (const ua of ['Googlebot/2.1', 'WhatsApp/2.23', undefined]) {
      if (ua) h.headers['user-agent'] = ua
      else delete h.headers['user-agent']
      expect(await visitante(new Date('2026-12-17T12:00:00Z'))).toBeNull()
    }
  })

  test('nenhuma tabela recebe o IP nem o user-agent', async () => {
    await visitante(new Date('2026-12-17T12:00:00Z'))
    await evento({ tipo: 'visita', caminho: '/' })
    const tudo = JSON.stringify(m.tabelas)
    expect(tudo).not.toContain(IP)
    expect(tudo).not.toContain('Safari')
    expect(tudo).not.toContain('Macintosh')
  })
})

describe('POST /api/classificados/eventos', () => {
  test('robô: 204 sem gravar nada', async () => {
    h.headers['user-agent'] = 'Googlebot/2.1'
    await evento({ tipo: 'visita', caminho: '/' })
    expect(eventos()).toHaveLength(0)
    expect(m.tabelas.classificados_sal ?? []).toHaveLength(0)
  })

  test('recurso desligado: 204 sem gravar', async () => {
    h.ativo = false
    await evento({ tipo: 'visita', caminho: '/' })
    expect(eventos()).toHaveLength(0)
  })

  test('tipo desconhecido e corpo inválido: 204 sem gravar', async () => {
    await evento({ tipo: 'denuncia' })
    await evento({ tipo: 'qualquer-coisa' })
    await evento('texto')
    await evento(null)
    expect(eventos()).toHaveLength(0)
  })

  test('corpo gigante, mesmo sem content-length (chunked): 204 sem gravar', async () => {
    await evento({ tipo: 'visita', caminho: '/', origem: 'x'.repeat(5000) })
    h.headers['content-length'] = '999999'
    await evento({ tipo: 'visita', caminho: '/' })
    expect(eventos()).toHaveLength(0)
  })

  describe('limite por IP', () => {
    const semear = async (n: number, extra: Record<string, unknown> = {}) => {
      const v = await visitante(new Date())
      m.tabelas.classificados_eventos = Array.from({ length: n }, () => ({
        tenant_id: T, tipo: 'visita', chave_ip: v!.chaveIp, created_at: new Date().toISOString(), ...extra,
      }))
    }

    test('com 119 na janela o 120º entra; com 120 o 121º não é gravado', async () => {
      await semear(119)
      await evento({ tipo: 'visita', caminho: '/a' })
      expect(eventos()).toHaveLength(120)
      await semear(120)
      await evento({ tipo: 'visita', caminho: '/b' })
      expect(eventos()).toHaveLength(120)
    })

    test('trocar o user-agent não escapa do limite', async () => {
      await semear(120)
      h.headers['user-agent'] = 'Mozilla/5.0 (X11; Linux) Firefox/130 outro'
      await evento({ tipo: 'visita', caminho: '/a' })
      expect(eventos()).toHaveLength(120)
    })

    test('evento antigo (fora da janela) não conta; outro IP não é afetado', async () => {
      await semear(120, { created_at: new Date(Date.now() - 11 * 60 * 1000).toISOString() })
      await evento({ tipo: 'visita', caminho: '/a' })
      expect(eventos()).toHaveLength(121)
      await semear(120)
      h.headers['x-forwarded-for'] = '198.51.100.9'
      await evento({ tipo: 'visita', caminho: '/a' })
      expect(eventos()).toHaveLength(121)
    })

    test('a chave_ip gravada não é nem contém o IP, e muda com o sal do dia', async () => {
      await evento({ tipo: 'visita', caminho: '/' })
      const chave = eventos()[0]!.chave_ip as string
      expect(chave).toMatch(/^[0-9a-f]{64}$/)
      expect(chave).not.toContain(IP)
      expect(chave).not.toBe(eventos()[0]!.visitante)
    })

    test('aparicao grava uma linha por requisição, para o limite contar', async () => {
      comAnuncios(anuncio(1), anuncio(2))
      await evento({ tipo: 'aparicao', codigos: ['CAAA001', 'CAAA002'] })
      expect(eventos().filter((e) => e.tipo === 'aparicao')).toHaveLength(1)
    })

    test('sem IP identificável o limite não roda e o evento é gravado', async () => {
      delete h.headers['x-forwarded-for']
      await evento({ tipo: 'visita', caminho: '/' })
      expect(eventos()[0]).toMatchObject({ chave_ip: null })
    })
  })

  test('JSON inválido: 204 silencioso, sem log com pedaço do corpo', async () => {
    const avisos: unknown[][] = []
    vi.stubGlobal('logWarn', (...a: unknown[]) => avisos.push(a))
    vi.stubGlobal('logError', (...a: unknown[]) => avisos.push(a))
    await evento('{"tipo":"visita","caminho":"/nome-da-maria-67999999999"')
    expect(eventos()).toHaveLength(0)
    expect(JSON.stringify(avisos)).not.toMatch(/maria|67999/i)
    expect(avisos).toHaveLength(0)
  })

  test('a flag vem do tenant em contexto, sem ler tenant_features', async () => {
    await evento({ tipo: 'visita', caminho: '/' })
    expect(m.consultas.some((c) => c.table === 'tenant_features')).toBe(false)
  })

  test('visita grava tenant do contexto, dia, origem válida e só o host da referência', async () => {
    await evento({ tipo: 'visita', caminho: '/imoveis?nome=Maria&tel=67999999999#x', origem: 'grupo-centro', referencia: 'https://www.facebook.com/groups/123?fbclid=abc', tenantId: OUTRO_T })
    expect(eventos()).toHaveLength(1)
    const e = eventos()[0]!
    expect(e).toMatchObject({ tenant_id: T, tipo: 'visita', origem: 'grupo-centro', referencia: 'www.facebook.com', caminho: '/imoveis' })
    expect(e.visitante).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(e)).not.toMatch(/Maria|fbclid|groups/)
  })

  test('origem inválida é ignorada; referência do próprio site também', async () => {
    await evento({ tipo: 'visita', caminho: '/', origem: 'Texto Livre <script>', referencia: 'https://classificados.exemplo/anuncio' })
    expect(eventos()[0]).toMatchObject({ origem: null, referencia: null })
  })

  test('/anunciar* e /gestao* não geram visita', async () => {
    await evento({ tipo: 'visita', caminho: '/anunciar/novo' })
    await evento({ tipo: 'visita', caminho: '/gestao/painel' })
    expect(eventos()).toHaveLength(0)
  })

  test('busca com filtros fechados; resultados 0 vira busca_sem_resultado', async () => {
    await evento({ tipo: 'busca', filtros: { purpose: 'venda', neighborhood: 'Centro', cpf: '123.456.789-00' }, resultados: 4 })
    await evento({ tipo: 'busca', filtros: { purpose: 'aluguel' }, resultados: 0 })
    expect(eventos().map((e) => e.tipo)).toEqual(['busca', 'busca_sem_resultado'])
    expect(eventos()[0]!.filtros).toEqual({ purpose: 'venda', neighborhood: 'Centro' })
    expect(JSON.stringify(eventos())).not.toContain('123.456')
  })

  test('cadastro_* gravam o funil', async () => {
    for (const tipo of ['cadastro_inicio', 'cadastro_fotos', 'cadastro_concluido']) await evento({ tipo })
    expect(eventos().map((e) => e.tipo)).toEqual(['cadastro_inicio', 'cadastro_fotos', 'cadastro_concluido'])
  })

  test('clique_whatsapp NÃO é aceito do navegador (só o redirect do servidor o grava)', async () => {
    comAnuncios(anuncio(1))
    await evento({ tipo: 'clique_whatsapp', codigo: 'CAAA001' })
    expect(eventos()).toHaveLength(0)
  })

  test('duas aberturas do mesmo visitante e anúncio no dia: uma linha', async () => {
    comAnuncios(anuncio(1))
    await evento({ tipo: 'abertura', codigo: 'CAAA001' })
    await evento({ tipo: 'abertura', codigo: 'CAAA001' })
    expect(eventos().filter((e) => e.tipo === 'abertura')).toHaveLength(1)
    expect(eventos()[0]).toMatchObject({ tenant_id: T, property_id: 'p1' })
  })

  test('abertura de anúncio de outro tenant, fora do ar ou inexistente: descartada', async () => {
    comAnuncios(anuncio(1, { tenant: OUTRO_T }), anuncio(2, { situacao: 'em_analise' }), anuncio(3, { situacao: 'fora_do_ar' }))
    for (const codigo of ['CAAA001', 'CAAA002', 'CAAA003', 'CZZZZZZ', 42]) await evento({ tipo: 'abertura', codigo })
    expect(eventos()).toHaveLength(0)
  })

  test('aparicao com 70 códigos: rpc com 60 ids', async () => {
    comAnuncios(...Array.from({ length: 70 }, (_, i) => anuncio(i)))
    await evento({ tipo: 'aparicao', codigos: Array.from({ length: 70 }, (_, i) => `CAAA${String(i).padStart(3, '0')}`) })
    expect(chamadasRpc).toHaveLength(1)
    expect(chamadasRpc[0]!.nome).toBe('classificados_somar_aparicoes')
    expect(chamadasRpc[0]!.args.p_ids).toHaveLength(60)
    expect(chamadasRpc[0]!.args.p_tenant).toBe(T)
  })

  test('aparicao só conta anúncio do tenant que está no ar', async () => {
    comAnuncios(anuncio(1), anuncio(2, { tenant: OUTRO_T }), anuncio(3, { situacao: 'em_analise' }))
    await evento({ tipo: 'aparicao', codigos: ['CAAA001', 'CAAA002', 'CAAA003'] })
    expect(chamadasRpc[0]!.args.p_ids).toEqual(['p1'])
  })

  test('aparicao sem anúncio válido: nenhuma rpc', async () => {
    await evento({ tipo: 'aparicao', codigos: ['CZZZZZZ'] })
    await evento({ tipo: 'aparicao', codigos: 'x' })
    expect(chamadasRpc).toHaveLength(0)
  })

  test('falha do banco não vira erro para o navegador', async () => {
    m.db.from = () => { throw new Error('banco fora') }
    await evento({ tipo: 'visita', caminho: '/' })
  })
})

describe('registrarEvento', () => {
  const base = { dia: '2026-12-17', visitante: 'v1' }

  test('clique_whatsapp sem origem herda a da última visita do mesmo visitante no dia', async () => {
    const { registrarEvento } = await import('~~/server/repositories/classificados-rastreio.repository')
    await registrarEvento(m.db, T, { ...base, tipo: 'visita', origem: 'grupo-centro', caminho: '/' })
    await registrarEvento(m.db, T, { ...base, tipo: 'clique_whatsapp', propertyId: 'p1' })
    expect(eventos().find((e) => e.tipo === 'clique_whatsapp')).toMatchObject({ origem: 'grupo-centro', property_id: 'p1' })
  })

  test('a origem herdada não vem de outro visitante nem de outro dia', async () => {
    const { registrarEvento } = await import('~~/server/repositories/classificados-rastreio.repository')
    await registrarEvento(m.db, T, { ...base, visitante: 'outro', tipo: 'visita', origem: 'a' })
    await registrarEvento(m.db, T, { ...base, dia: '2026-12-16', tipo: 'visita', origem: 'b' })
    await registrarEvento(m.db, T, { ...base, tipo: 'clique_whatsapp', propertyId: 'p1' })
    expect(eventos().find((e) => e.tipo === 'clique_whatsapp')!.origem).toBeNull()
  })

  test('abertura e clique sem visitante não são gravados (NULL escaparia do índice único)', async () => {
    const { registrarEvento } = await import('~~/server/repositories/classificados-rastreio.repository')
    await registrarEvento(m.db, T, { dia: base.dia, visitante: null, tipo: 'abertura', propertyId: 'p1' })
    await registrarEvento(m.db, T, { dia: base.dia, visitante: null, tipo: 'clique_whatsapp', propertyId: 'p1' })
    expect(eventos()).toHaveLength(0)
  })

  test('conflito do índice único (23505) é "já contado"; outro erro sobe', async () => {
    const { registrarEvento } = await import('~~/server/repositories/classificados-rastreio.repository')
    await registrarEvento(m.db, T, { ...base, tipo: 'clique_whatsapp', propertyId: 'p1' })
    await registrarEvento(m.db, T, { ...base, tipo: 'clique_whatsapp', propertyId: 'p1' })
    expect(eventos()).toHaveLength(1)
    const from = m.db.from
    m.db.from = (t: string) => {
      const c = from(t)
      c.insert = () => Promise.resolve({ data: null, error: { code: '42501', message: 'negado' } })
      return c
    }
    await expect(registrarEvento(m.db, T, { ...base, tipo: 'busca' })).rejects.toBeTruthy()
  })

  test('nunca usa upsert/onConflict: o índice único é parcial e o Postgres não o infere', () => {
    const src = readFileSync(resolve(__dirname, '../../server/repositories/classificados-rastreio.repository.ts'), 'utf8')
    const semComentarios = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    const ini = semComentarios.indexOf('export async function registrarEvento')
    const corpo = semComentarios.slice(ini, semComentarios.indexOf('\n}\n', ini))
    expect(corpo).not.toMatch(/upsert|onConflict|ignoreDuplicates/)
  })
})
