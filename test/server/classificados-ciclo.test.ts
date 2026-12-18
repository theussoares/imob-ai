import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoriaSupabase } from '../helpers/memoria-supabase'

const flag = vi.hoisted(() => ({ ligados: [] as string[], falha: false }))
vi.mock('~~/server/utils/entitlement', () => ({
  tenantIdsComClassificados: async () => {
    if (flag.falha) throw new Error('leitura de tenant_features caiu')
    return flag.ligados
  },
}))

const { rodarCicloClassificados, MAX_ANUNCIOS_POR_TENANT, DEPS_CICLO_REAIS } = await import('~~/server/utils/classificados-ciclo')
const { BUCKET_PENDENTES } = await import('~~/server/utils/classificados-fotos')
const { emailAnuncioSaiuDoAr, emailAnuncioApagado } = await import('~~/server/utils/email-templates')

/**
 * Ameaças cobertas:
 *  - anúncio expirado continuar público, ou sair do ar sem `saiuDoArEm` (o prazo de apagar nunca começaria);
 *  - edição pendente sobreviver à expiração e deixar foto solta no bucket privado, onde ninguém mais apaga;
 *  - o resumo anônimo de `classificados_encerrados` carregar dado pessoal (nome, e-mail, WhatsApp, código, endereço);
 *  - sal de dias passados sobrar: sem apagá-lo, "os dias não se ligam" deixa de ser verdade;
 *  - tentativas de cadastro/denúncia (hash de IP) sobrarem além de 24 h;
 *  - uma falha de e-mail, ou de um tenant, esconder o resto do ciclo;
 *  - rodar o cron duas vezes no mesmo dia duplicar e-mail ou linha de resumo.
 */
const T = 't-classif'
const OUTRO = 't-outro'
const SLUG = 'classificados'
const A = 'anunciante-a'
const AGORA = new Date('2026-12-17T15:00:00.000Z')
const DIA = 86_400_000
const dias = (n: number) => new Date(AGORA.getTime() + n * DIA).toISOString()
const tenant = { id: T, slug: SLUG, name: 'Classificados', email: 'equipe@exemplo.com' }
const EMAIL = 'dono.secreto@exemplo.com'
const NOME = 'Maria da Silva'
const ZAP = '5567999999999'

const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const P3 = '33333333-3333-4333-8333-333333333333'

function anuncio(id: string, extra: Record<string, unknown> = {}, tenantId = T) {
  return {
    anuncio: {
      property_id: id, tenant_id: tenantId, anunciante_id: A, situacao: 'no_ar', whatsapp: ZAP,
      pendencia: null, fotos_pendentes: [], motivo_recusa: null, numero_conferido: null, numero_conferido_em: null,
      publicado_em: dias(-30), expira_em: dias(-1), saiu_do_ar_em: null, recusado_em: null, encerramento: null, pelo_site: null, ...extra,
    },
    prop: {
      id, tenant_id: tenantId, code: `C${id.slice(0, 5)}`, type: 'casa', purpose: 'aluguel', price: 1500, status: 'active',
      neighborhood: 'Centro', bedrooms: 2, bathrooms: 1, parking: 0, area: 50, description: 'Casa de Maria da Silva',
    },
  }
}

function semear(itens: ReturnType<typeof anuncio>[], extra: Record<string, Record<string, unknown>[]> = {}) {
  return memoriaSupabase({
    classificados_anuncios: itens.map((i) => i.anuncio),
    properties: itens.map((i) => i.prop),
    classificados_anunciantes: [{ id: A, tenant_id: T, nome: NOME, email: EMAIL, whatsapp: ZAP }],
    ...extra,
  })
}

type Tenant = typeof tenant
type Envio = { para: string; corpo: { assunto: string; html: string; texto: string } }
function deps(envios: Envio[], opcoes: { falharEnvio?: boolean; tenants?: unknown[]; semRecurso?: boolean } = {}) {
  return {
    tenants: async () => ((opcoes.tenants ?? [tenant]) as Tenant[]).map((t) => ({ tenant: t, emailAtivo: !opcoes.semRecurso })),
    origem: async () => 'https://classificados.exemplo',
    remetente: async () => ({ nome: 'Classificados', endereco: 'oi@exemplo.com', replyTo: null }),
    enviar: async (para: string, corpo: Envio['corpo']) => {
      if (opcoes.falharEnvio) throw new Error(`provedor caiu para ${para}`)
      envios.push({ para, corpo })
      return { enviado: true }
    },
  }
}

const sobe = (m: ReturnType<typeof memoriaSupabase>, bucket: string, caminho: string) =>
  m.db.storage.from(bucket).upload(caminho, Buffer.from([1, 2, 3]))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(AGORA)
})
afterEach(() => vi.useRealTimers())

describe('ciclo de 30/60 dias', () => {
  test('no_ar vencido vira fora_do_ar, imóvel draft, saiuDoArEm gravado e 1 e-mail com os dois botões', async () => {
    const m = semear([anuncio(P1)])
    const envios: Envio[] = []
    const r = await rodarCicloClassificados(m.db, AGORA, deps(envios))

    expect(r).toMatchObject({ tiradosDoAr: 1, apagados: 0 })
    expect(m.tabelas.classificados_anuncios![0]).toMatchObject({ situacao: 'fora_do_ar', saiu_do_ar_em: AGORA.toISOString() })
    expect(m.tabelas.properties![0]!.status).toBe('draft')
    expect(envios).toHaveLength(1)
    expect(envios[0]!.para).toBe(EMAIL)
    const { html } = envios[0]!.corpo
    expect(html).toContain(`https://classificados.exemplo/anunciar/${P1}?acao=renovar`)
    expect(html).toContain(`https://classificados.exemplo/anunciar/${P1}?acao=encerrar`)
  })

  test('no_ar ainda no prazo e em_analise ficam como estão', async () => {
    const m = semear([anuncio(P1, { expira_em: dias(2) }), anuncio(P2, { situacao: 'em_analise', expira_em: null, publicado_em: null })])
    const envios: Envio[] = []
    const r = await rodarCicloClassificados(m.db, AGORA, deps(envios))
    expect(r).toMatchObject({ tiradosDoAr: 0, apagados: 0 })
    expect(m.tabelas.classificados_anuncios!.map((a) => a.situacao)).toEqual(['no_ar', 'em_analise'])
    expect(envios).toHaveLength(0)
  })

  test('expirar descarta a edição pendente e as fotos pendentes (Review Focus 3)', async () => {
    const pend = { campos: { description: 'nova' }, fotos: [{ origem: 'pendente', path: `${SLUG}/${P1}/a.jpg`, pathSm: `${SLUG}/${P1}/a@sm.jpg` }], enviadaEm: dias(-1) }
    const m = semear([anuncio(P1, { pendencia: pend, fotos_pendentes: [`${SLUG}/${P1}/a.jpg`] })])
    await sobe(m, BUCKET_PENDENTES, `${SLUG}/${P1}/a.jpg`)
    await sobe(m, BUCKET_PENDENTES, `${SLUG}/${P1}/a@sm.jpg`)
    await sobe(m, BUCKET_PENDENTES, `${SLUG}/${P1}/solta.jpg`)
    await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(m.tabelas.classificados_anuncios![0]).toMatchObject({ pendencia: null, fotos_pendentes: [] })
    expect(m.noBucket(BUCKET_PENDENTES)).toEqual([])
  })

  test('fora_do_ar há 30 dias, com pendência e 2 fotos pendentes: apaga tudo e o resumo não leva dado pessoal (Review Focus 3)', async () => {
    const pend = { campos: {}, fotos: [{ origem: 'pendente', path: `${SLUG}/${P1}/a.jpg`, pathSm: `${SLUG}/${P1}/b.jpg` }], enviadaEm: dias(-40) }
    const m = semear(
      [anuncio(P1, { situacao: 'fora_do_ar', expira_em: dias(-31), saiu_do_ar_em: dias(-30), pendencia: pend, fotos_pendentes: [`${SLUG}/${P1}/a.jpg`] })],
      {
        property_images: [{ id: 'f1', property_id: P1, url: `https://storage.exemplo/property-images/${SLUG}/f1.jpg`, url_sm: null, alt: null, position: 0, is_cover: true }],
        classificados_aparicoes: [{ tenant_id: T, property_id: P1, dia: '2026-12-01', total: 40 }, { tenant_id: T, property_id: P1, dia: '2026-12-02', total: 2 }],
        classificados_eventos: [
          { tenant_id: T, tipo: 'abertura', dia: '2026-12-01', property_id: P1 },
          { tenant_id: T, tipo: 'abertura', dia: '2026-12-02', property_id: P1 },
          { tenant_id: T, tipo: 'clique_whatsapp', dia: '2026-12-02', property_id: P1 },
          { tenant_id: T, tipo: 'abertura', dia: '2026-12-02', property_id: P2 },
        ],
      },
    )
    await sobe(m, BUCKET_PENDENTES, `${SLUG}/${P1}/a.jpg`)
    await sobe(m, BUCKET_PENDENTES, `${SLUG}/${P1}/b.jpg`)
    await sobe(m, 'property-images', `${SLUG}/f1.jpg`)
    const envios: Envio[] = []

    const r = await rodarCicloClassificados(m.db, AGORA, deps(envios))

    expect(r).toMatchObject({ tiradosDoAr: 0, apagados: 1 })
    expect(m.tabelas.properties).toHaveLength(0)
    expect(m.noBucket(BUCKET_PENDENTES)).toEqual([])
    expect(m.noBucket('property-images')).toEqual([])
    expect(envios).toHaveLength(1)

    const resumo = m.tabelas.classificados_encerrados!
    expect(resumo).toHaveLength(1)
    // Chaves exatas: coluna nova no resumo tem de passar por esta lista, de olho aberto.
    expect(Object.keys(resumo[0]!).filter((k) => !['created_at', 'updated_at', 'quando'].includes(k)).sort()).toEqual(
      ['aberturas', 'aparicoes', 'bairro', 'cliques', 'dias_no_ar', 'encerrado_em', 'encerramento', 'faixa_preco', 'finalidade', 'id', 'pelo_site', 'tenant_id', 'tipo'],
    )
    expect(resumo[0]).toMatchObject({
      tenant_id: T, tipo: 'casa', finalidade: 'aluguel', bairro: 'Centro', faixa_preco: '1.000–2.000',
      dias_no_ar: 0, encerramento: 'expirou', aparicoes: 42, aberturas: 2, cliques: 1,
    })
    expect(resumo[0]!.id).not.toBe(P1)
    const texto = JSON.stringify(resumo)
    for (const proibido of [NOME, EMAIL, ZAP, P1, 'Casa de Maria']) expect(texto).not.toContain(proibido)
  })

  test('encerrado por alugado/vendido há 30 dias também é apagado, com o encerramento e "pelo site" no resumo', async () => {
    const m = semear([anuncio(P1, { situacao: 'encerrado', encerramento: 'alugado', pelo_site: true, expira_em: dias(-50), saiu_do_ar_em: dias(-31) })])
    const r = await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(r.apagados).toBe(1)
    expect(m.tabelas.classificados_encerrados![0]).toMatchObject({ encerramento: 'alugado', pelo_site: true })
  })

  test('recusado há 30 dias é apagado sem entrar no resumo (nunca foi ao ar)', async () => {
    const m = semear([anuncio(P1, { situacao: 'recusado', publicado_em: null, expira_em: null, recusado_em: dias(-30) })])
    const r = await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(r.apagados).toBe(1)
    expect(m.tabelas.properties).toHaveLength(0)
    expect(m.tabelas.classificados_encerrados ?? []).toHaveLength(0)
  })

  test('fora_do_ar sem saiuDoArEm não fica preso para sempre: ganha a data agora e é apagado 30 dias depois', async () => {
    const m = semear([anuncio(P1, { situacao: 'fora_do_ar', saiu_do_ar_em: null })])
    const envios: Envio[] = []
    const r1 = await rodarCicloClassificados(m.db, AGORA, deps(envios))
    expect(r1).toMatchObject({ tiradosDoAr: 0, apagados: 0 })
    expect(m.tabelas.classificados_anuncios![0]!.saiu_do_ar_em).toBe(AGORA.toISOString())

    const r2 = await rodarCicloClassificados(m.db, new Date(AGORA.getTime() + 30 * DIA), deps(envios))
    expect(r2.apagados).toBe(1)
  })

  test('encerrado sem saiuDoArEm recebe a mesma data de segurança', async () => {
    const m = semear([anuncio(P1, { situacao: 'encerrado', encerramento: 'vendido', saiu_do_ar_em: null })])
    await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(m.tabelas.classificados_anuncios![0]!.saiu_do_ar_em).toBe(AGORA.toISOString())
  })

  test('segunda execução no mesmo dia não repete e-mail nem linha de resumo', async () => {
    const m = semear([
      anuncio(P1),
      anuncio(P2, { situacao: 'fora_do_ar', expira_em: dias(-40), saiu_do_ar_em: dias(-31) }),
    ])
    const envios: Envio[] = []
    await rodarCicloClassificados(m.db, AGORA, deps(envios))
    const r2 = await rodarCicloClassificados(m.db, AGORA, deps(envios))
    expect(r2).toMatchObject({ tiradosDoAr: 0, apagados: 0 })
    expect(envios).toHaveLength(2)
    expect(m.tabelas.classificados_encerrados).toHaveLength(1)
  })

  test('falha no e-mail grita no log sem o endereço e não impede o resto do ciclo', async () => {
    const erros: unknown[][] = []
    const g = globalThis as { logError: unknown }
    const original = g.logError
    g.logError = (...a: unknown[]) => { erros.push(a) }
    const m = semear([
      anuncio(P1),
      anuncio(P2, { situacao: 'fora_do_ar', expira_em: dias(-40), saiu_do_ar_em: dias(-31) }),
    ], { classificados_sal: [{ dia: '2026-12-16', sal: 'x' }] })
    let r: Awaited<ReturnType<typeof rodarCicloClassificados>>
    try {
      r = await rodarCicloClassificados(m.db, AGORA, deps([], { falharEnvio: true }))
    } finally {
      g.logError = original
    }

    expect(r).toMatchObject({ tiradosDoAr: 1, apagados: 1, salApagado: 1 })
    // A lateral sai em cascata no banco (FK da 0076), o que o fake não simula: o imóvel apagado é o sinal.
    expect(m.tabelas.properties!.map((p) => p.id)).toEqual([P1])
    expect(erros.length).toBeGreaterThanOrEqual(2)
    expect(JSON.stringify(erros)).not.toContain(EMAIL)
  })

  test('o ciclo de um tenant que falha não esconde o do outro', async () => {
    const m = semear([anuncio(P1), anuncio(P3, {}, OUTRO)])
    m.tabelas.classificados_anunciantes!.push({ id: A, tenant_id: OUTRO, email: 'outro@exemplo.com' })
    const original = m.db.from
    let falhou = false
    m.db.from = (t: string) => {
      const c = original(t)
      if (t === 'classificados_anuncios' && !falhou) {
        falhou = true
        throw new Error('banco caiu')
      }
      return c
    }
    const envios: Envio[] = []
    const r = await rodarCicloClassificados(m.db, AGORA, deps(envios, { tenants: [tenant, { ...tenant, id: OUTRO, slug: 'outro' }] }))
    expect(r.tiradosDoAr).toBe(1)
    expect(envios).toHaveLength(1)
  })

  test('toda query de anúncio, resumo e evento leva o tenant_id', async () => {
    const m = semear([anuncio(P1), anuncio(P2, { situacao: 'fora_do_ar', expira_em: dias(-40), saiu_do_ar_em: dias(-31) })], {
      classificados_eventos: [{ tenant_id: T, tipo: 'abertura', dia: '2026-12-01', property_id: P2 }],
    })
    await rodarCicloClassificados(m.db, AGORA, deps([]))
    const semTenant = m.consultas.filter(
      // `insert` leva o tenant no corpo, não no where; `property_images` não tem a coluna (ids já saíram de leitura escopada).
      (c) => c.op !== 'insert' && c.table !== 'classificados_sal' && c.table !== 'property_images' && c.eq.tenant_id === undefined,
    )
    expect(semTenant).toEqual([])
  })

  test('limita o lote por tenant: o excedente fica para o dia seguinte', async () => {
    const itens = Array.from({ length: MAX_ANUNCIOS_POR_TENANT + 5 }, (_, i) =>
      anuncio(`aaaaaaaa-0000-4000-8000-${String(i).padStart(12, '0')}`),
    )
    const m = semear(itens)
    const r = await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(r.tiradosDoAr).toBe(MAX_ANUNCIOS_POR_TENANT)
    expect(m.tabelas.classificados_anuncios!.filter((a) => a.situacao === 'no_ar')).toHaveLength(5)
  })
})

describe('retenção de dados de rastreio', () => {
  test('sal de ontem e anteriores saem; o de hoje (Brasília) fica', async () => {
    const m = semear([], { classificados_sal: [{ dia: '2026-12-15', sal: 'a' }, { dia: '2026-12-16', sal: 'b' }, { dia: '2026-12-17', sal: 'c' }] })
    const r = await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(r.salApagado).toBe(2)
    expect(m.tabelas.classificados_sal!.map((s) => s.dia)).toEqual(['2026-12-17'])
  })

  test('às 02:30 UTC ainda é "ontem" em Brasília: o sal do dia anterior de lá ainda vale', async () => {
    const m = semear([], { classificados_sal: [{ dia: '2026-12-16', sal: 'b' }, { dia: '2026-12-15', sal: 'a' }] })
    const r = await rodarCicloClassificados(m.db, new Date('2026-12-17T02:30:00Z'), deps([]))
    expect(r.salApagado).toBe(1)
    expect(m.tabelas.classificados_sal!.map((s) => s.dia)).toEqual(['2026-12-16'])
  })

  test('eventos além de 180 dias saem; os de dentro do prazo ficam', async () => {
    const m = semear([], {
      classificados_eventos: [
        { tenant_id: T, tipo: 'visita', dia: '2026-06-01' },
        { tenant_id: T, tipo: 'visita', dia: '2026-12-01' },
        { tenant_id: OUTRO, tipo: 'visita', dia: '2026-06-01' },
      ],
    })
    const r = await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(r.eventosApagados).toBe(1)
    expect(m.tabelas.classificados_eventos!.map((e) => `${e.tenant_id}:${e.dia}`).sort()).toEqual([`${T}:2026-12-01`, `${OUTRO}:2026-06-01`])
  })

  test('tentativas com mais de 24 h saem (hash de IP não fica além do necessário)', async () => {
    const m = semear([], {
      classificados_tentativas: [
        { tenant_id: T, acao: 'cadastro', ip_hash: 'h1', created_at: new Date(AGORA.getTime() - 25 * 3_600_000).toISOString() },
        { tenant_id: T, acao: 'cadastro', ip_hash: 'h2', created_at: new Date(AGORA.getTime() - 3_600_000).toISOString() },
      ],
    })
    await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(m.tabelas.classificados_tentativas!.map((t) => t.ip_hash)).toEqual(['h2'])
  })
})

describe('retenção não depende do recurso comercial (LGPD)', () => {
  test('tenant com o recurso desligado: vencido sai do ar, sem e-mail', async () => {
    const m = semear([anuncio(P1)])
    const envios: Envio[] = []
    const r = await rodarCicloClassificados(m.db, AGORA, deps(envios, { semRecurso: true }))
    expect(r.tiradosDoAr).toBe(1)
    expect(m.tabelas.classificados_anuncios![0]!.situacao).toBe('fora_do_ar')
    expect(m.tabelas.properties![0]!.status).toBe('draft')
    expect(envios).toHaveLength(0)
  })

  test('tenant com o recurso desligado: fora do ar há 30 dias é apagado com as fotos, sem e-mail', async () => {
    const m = semear(
      [anuncio(P1, { situacao: 'fora_do_ar', expira_em: dias(-40), saiu_do_ar_em: dias(-31) })],
      { property_images: [{ id: 'f1', property_id: P1, url: `https://storage.exemplo/property-images/${SLUG}/f1.jpg`, url_sm: null, alt: null, position: 0, is_cover: true }] },
    )
    await sobe(m, 'property-images', `${SLUG}/f1.jpg`)
    const envios: Envio[] = []
    const r = await rodarCicloClassificados(m.db, AGORA, deps(envios, { semRecurso: true }))
    expect(r.apagados).toBe(1)
    expect(m.tabelas.properties).toHaveLength(0)
    expect(m.noBucket('property-images')).toEqual([])
    expect(envios).toHaveLength(0)
  })

  test('tenant com o recurso desligado: eventos de 180 dias e tentativas de 24 h saem', async () => {
    const m = semear([], {
      classificados_eventos: [{ tenant_id: T, tipo: 'visita', dia: '2026-06-01' }, { tenant_id: T, tipo: 'visita', dia: '2026-12-01' }],
      classificados_tentativas: [{ tenant_id: T, acao: 'cadastro', ip_hash: 'h1', created_at: new Date(AGORA.getTime() - 25 * 3_600_000).toISOString() }],
    })
    const r = await rodarCicloClassificados(m.db, AGORA, deps([], { semRecurso: true }))
    expect(r.eventosApagados).toBe(1)
    expect(m.tabelas.classificados_tentativas).toHaveLength(0)
  })

  test('os tenants a varrer incluem quem tem dados mesmo sem o recurso (leitura real)', async () => {
    const { tenantsParaOCiclo } = await import('~~/server/utils/classificados-ciclo')
    const m = semear([anuncio(P1, {}, OUTRO)], {
      classificados_eventos: [{ tenant_id: 't-eventos', tipo: 'visita', dia: '2026-01-01' }],
      classificados_tentativas: [{ tenant_id: 't-tent', acao: 'cadastro', ip_hash: 'h', created_at: dias(-3) }],
    })
    const ids = await tenantsParaOCiclo(m.db, AGORA)
    expect(ids.sort()).toEqual([OUTRO, 't-eventos', 't-tent'].sort())
  })
})

describe('descoberta de tenants (dependência real)', () => {
  const linhaTenant = (id: string) => ({ id, slug: id, name: id, email: `${id}@exemplo.com` })
  beforeEach(() => { flag.ligados = []; flag.falha = false })

  test('milhares de anúncios que não agem hoje não escondem o tenant com anúncio vencido', async () => {
    // Mais linhas "não acionáveis" (no ar no prazo, em análise) do que o limite da leitura, todas do tenant A.
    const quietos = Array.from({ length: 1100 }, (_, i) => anuncio(`bbbbbbbb-0000-4000-8000-${String(i).padStart(12, '0')}`, { expira_em: dias(20) }, 't-a').anuncio)
    const m = semear([anuncio(P1, {}, 't-b')])
    m.tabelas.classificados_anuncios!.unshift(...quietos)
    m.tabelas.tenants = [linhaTenant('t-a'), linhaTenant('t-b')]
    const r = await DEPS_CICLO_REAIS.tenants(m.db, AGORA)
    expect(r.map((x) => x.tenant.id)).toEqual(['t-b'])
  })

  test('descobre também fora_do_ar vencido, o sem data de saída e o recusado sem data', async () => {
    const m = semear([
      anuncio(P1, { situacao: 'fora_do_ar', saiu_do_ar_em: dias(-31) }, 't-a'),
      anuncio(P2, { situacao: 'encerrado', saiu_do_ar_em: null }, 't-b'),
      anuncio(P3, { situacao: 'recusado', recusado_em: null }, 't-c'),
      anuncio('44444444-4444-4444-8444-444444444444', { situacao: 'fora_do_ar', saiu_do_ar_em: dias(-5) }, 't-d'),
    ])
    m.tabelas.tenants = ['t-a', 't-b', 't-c', 't-d'].map(linhaTenant)
    const r = await DEPS_CICLO_REAIS.tenants(m.db, AGORA)
    expect(r.map((x) => x.tenant.id).sort()).toEqual(['t-a', 't-b', 't-c'])
  })

  test('recurso ligado entra com e-mail; tenant só com dado entra sem e-mail', async () => {
    flag.ligados = ['t-on']
    const m = semear([anuncio(P1, {}, 't-off')])
    m.tabelas.tenants = [linhaTenant('t-on'), linhaTenant('t-off')]
    const r = await DEPS_CICLO_REAIS.tenants(m.db, AGORA)
    expect(Object.fromEntries(r.map((x) => [x.tenant.id, x.emailAtivo]))).toEqual({ 't-on': true, 't-off': false })
  })

  test('leitura da flag falha: quem tem dado ainda é varrido (retenção), mas sem e-mail', async () => {
    flag.falha = true
    const m = semear([anuncio(P1, {}, 't-off')])
    m.tabelas.tenants = [linhaTenant('t-off')]
    const r = await DEPS_CICLO_REAIS.tenants(m.db, AGORA)
    expect(r).toHaveLength(1)
    expect(r[0]!.emailAtivo).toBe(false)
  })
})

describe('endurecimento do apagamento', () => {
  test('falha ao ler o e-mail do anunciante não impede apagar; e-mail pulado e log sem dado pessoal', async () => {
    const erros: unknown[][] = []
    const g = globalThis as { logError: unknown }
    const original = g.logError
    g.logError = (...a: unknown[]) => { erros.push(a) }
    const m = semear([anuncio(P1, { situacao: 'fora_do_ar', expira_em: dias(-40), saiu_do_ar_em: dias(-31) })])
    const orig = m.db.from
    m.db.from = (t: string) => {
      if (t === 'classificados_anunciantes') throw new Error(`falha lendo ${EMAIL}`)
      return orig(t)
    }
    const envios: Envio[] = []
    try {
      const r = await rodarCicloClassificados(m.db, AGORA, deps(envios))
      expect(r.apagados).toBe(1)
    } finally {
      g.logError = original
    }
    expect(m.tabelas.properties).toHaveLength(0)
    expect(envios).toHaveLength(0)
    expect(erros.length).toBeGreaterThan(0)
  })

  test('encerrado_em é gravado só com o dia (00:00 de Brasília), sem a hora do apagamento', async () => {
    const m = semear([anuncio(P1, { situacao: 'fora_do_ar', expira_em: dias(-40), saiu_do_ar_em: dias(-31) })])
    await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(m.tabelas.classificados_encerrados![0]!.encerrado_em).toBe('2026-12-17T03:00:00.000Z')
  })

  test('caminho estranho no plano da pendência não é apagado (só a pasta do próprio anúncio)', async () => {
    const alheio = `${SLUG}/${P2}/dele.jpg`
    const pend = { campos: {}, fotos: [{ origem: 'pendente', path: alheio, pathSm: `${SLUG}/${P1}/../${P2}/dele.jpg` }, { origem: 'pendente', path: `${SLUG}/${P1}/meu.jpg`, pathSm: `${SLUG}/${P1}/meu.jpg` }], enviadaEm: dias(-1) }
    const m = semear([anuncio(P1, { pendencia: pend })])
    await sobe(m, BUCKET_PENDENTES, alheio)
    await sobe(m, BUCKET_PENDENTES, `${SLUG}/${P1}/meu.jpg`)
    await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(m.noBucket(BUCKET_PENDENTES)).toEqual([alheio])
  })
})

/**
 * I2 da revisão + decisão do controller: a política promete que o dado do anunciante não fica para sempre, mas o
 * ciclo apagava só o anúncio, e a conta (nome, e-mail, WhatsApp, login) de quem não anuncia mais ficava indefinidamente.
 * Agora, quando o ciclo apaga o ÚLTIMO anúncio da conta, apaga a conta também: o usuário do Auth se ele não tem outro
 * papel na plataforma (senão só a linha de anunciante). Conta recém-criada sem anúncio nenhum não é tocada: o gatilho
 * é o apagamento de um anúncio, não a falta deles.
 */
describe('conta do anunciante some com o último anúncio', () => {
  const USER = 'user-a'
  const vencido = (id: string, extra: Record<string, unknown> = {}) => anuncio(id, { situacao: 'fora_do_ar', expira_em: dias(-40), saiu_do_ar_em: dias(-31), ...extra })

  /** O banco apaga a lateral em cascata com o imóvel (FK da 0076) e o anunciante com o usuário; o fake não. */
  function comAuthECascata(m: ReturnType<typeof memoriaSupabase>, deleteErro: unknown = null) {
    const deleteUser = vi.fn(async (id: string) => {
      if (deleteErro) return { error: deleteErro }
      m.tabelas.classificados_anunciantes = m.tabelas.classificados_anunciantes!.filter((x) => x.user_id !== id)
      return { error: null }
    })
    m.db.auth = { admin: { deleteUser } }
    const from = m.db.from
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'properties') {
        const del = c.delete
        c.delete = (...a: unknown[]) => {
          const r = del(...a)
          const then = r.then.bind(r)
          r.then = (ok: any, err: any) =>
            then((v: any) => {
              const vivos = new Set(m.tabelas.properties!.map((p) => p.id))
              m.tabelas.classificados_anuncios = m.tabelas.classificados_anuncios!.filter((x) => vivos.has(x.property_id as string))
              return v
            }).then(ok, err)
          return r
        }
      }
      return c
    }
    return deleteUser
  }

  const linhaDoAnunciante = (extra: Record<string, unknown> = {}) => ({ id: A, tenant_id: T, user_id: USER, nome: NOME, email: EMAIL, whatsapp: ZAP, ...extra })

  test('último anúncio e nenhum outro papel: apaga o usuário do Auth; o e-mail diz que a conta foi apagada', async () => {
    const m = semear([vencido(P1)], {
      classificados_anunciantes: [linhaDoAnunciante(), { id: 'b', tenant_id: T, user_id: 'user-b', nome: 'Novo', email: 'b@exemplo.com', whatsapp: ZAP }],
      tenant_members: [], gestao_members: [], portal_users: [],
    })
    const deleteUser = comAuthECascata(m)
    const envios: Envio[] = []
    const r = await rodarCicloClassificados(m.db, AGORA, deps(envios))
    expect(r.apagados).toBe(1)
    expect(deleteUser).toHaveBeenCalledWith(USER)
    expect(deleteUser).toHaveBeenCalledTimes(1)
    // A conta nova, sem anúncio, fica: o gatilho é apagar o último anúncio, não "não ter anúncio".
    expect(m.tabelas.classificados_anunciantes!.map((x) => x.id)).toEqual(['b'])
    expect(envios).toHaveLength(1)
    expect(envios[0]!.para).toBe(EMAIL)
    expect(envios[0]!.corpo.texto).toContain('conta')
    expect(envios[0]!.corpo.texto).toContain('https://classificados.exemplo/anunciar/cadastro')
  })

  test('com outro papel na plataforma: o Auth fica, só a linha de anunciante sai', async () => {
    const m = semear([vencido(P1)], {
      classificados_anunciantes: [linhaDoAnunciante()],
      tenant_members: [], gestao_members: [{ user_id: USER, tenant_id: OUTRO }], portal_users: [],
    })
    const deleteUser = comAuthECascata(m)
    await rodarCicloClassificados(m.db, AGORA, deps([]))
    expect(deleteUser).not.toHaveBeenCalled()
    expect(m.tabelas.classificados_anunciantes).toHaveLength(0)
  })

  test('outro anúncio da conta continua (em qualquer situação): nada acontece com a conta', async () => {
    const m = semear([vencido(P1), anuncio(P2, { situacao: 'em_analise', publicado_em: null, expira_em: null })], {
      classificados_anunciantes: [linhaDoAnunciante()],
      tenant_members: [], gestao_members: [], portal_users: [],
    })
    const deleteUser = comAuthECascata(m)
    const envios: Envio[] = []
    await rodarCicloClassificados(m.db, AGORA, deps(envios))
    expect(deleteUser).not.toHaveBeenCalled()
    expect(m.tabelas.classificados_anunciantes).toHaveLength(1)
    expect(envios[0]!.corpo.texto).not.toContain('/anunciar/cadastro')
  })

  test('deleteUser que falha: o ciclo segue, a linha fica (o login continua valendo) e o log não leva o e-mail', async () => {
    const erros: unknown[][] = []
    const g = globalThis as { logError: unknown }
    const original = g.logError
    g.logError = (...a: unknown[]) => { erros.push(a) }
    const m = semear([vencido(P1), vencido(P3)], {
      classificados_anunciantes: [linhaDoAnunciante()],
      tenant_members: [], gestao_members: [], portal_users: [],
    })
    m.tabelas.classificados_anuncios![1]!.anunciante_id = 'outro-anunciante'
    comAuthECascata(m, { message: `auth fora para ${EMAIL}` })
    const envios: Envio[] = []
    try {
      const r = await rodarCicloClassificados(m.db, AGORA, deps(envios))
      expect(r.apagados).toBe(2)
    } finally {
      g.logError = original
    }
    expect(m.tabelas.classificados_anunciantes).toHaveLength(1)
    expect(erros.some((e) => String(e[0]).includes('classificados.ciclo.conta_falhou'))).toBe(true)
    expect(JSON.stringify(erros)).not.toContain(EMAIL)
    // A conta não foi apagada, então o e-mail não pode dizer que foi.
    expect(envios.find((e) => e.para === EMAIL)!.corpo.texto).not.toContain('/anunciar/cadastro')
  })
})

describe('e-mails', () => {
  test('saiu do ar: dois botões, sem nome nem endereço do anunciante e com o escape de HTML', () => {
    const c = emailAnuncioSaiuDoAr({ nomeSite: 'Site <b>x</b>', codigo: 'CABC123', linkRenovar: 'https://s.exemplo/anunciar/1?acao=renovar', linkEncerrar: 'https://s.exemplo/anunciar/1?acao=encerrar' })
    expect(c.html).toContain('Ainda está disponível')
    expect(c.html).toContain('Já aluguei ou vendi')
    expect(c.html).not.toContain('<b>x</b>')
    expect(c.texto).toContain('?acao=renovar')
    expect(c.texto).toContain('?acao=encerrar')
  })

  test('apagado: avisa e leva a um novo anúncio', () => {
    const c = emailAnuncioApagado({ nomeSite: 'Classificados', codigo: 'CABC123', link: 'https://s.exemplo/anunciar' })
    expect(c.assunto).toContain('apagado')
    expect(c.html).toContain('https://s.exemplo/anunciar')
  })
})
