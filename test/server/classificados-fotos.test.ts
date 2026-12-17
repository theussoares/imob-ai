import { describe, expect, test, vi } from 'vitest'
import { memoriaSupabase } from '../helpers/memoria-supabase'

vi.mock('~~/server/repositories/property.repository', async () => {
  // insertPropertyImages de verdade (é o que grava `property_images`); o resto do módulo não entra no teste.
  const real = await vi.importActual<typeof import('~~/server/repositories/property.repository')>('~~/server/repositories/property.repository')
  return {
    createProperty: vi.fn(),
    deleteProperty: vi.fn(),
    insertPropertyImages: real.insertPropertyImages,
    updatePropertyImageOrder: vi.fn(real.updatePropertyImageOrder),
    deletePropertyImage: vi.fn(real.deletePropertyImage),
  }
})

const repoImoveis = await import('~~/server/repositories/property.repository')
const { BUCKET_PENDENTES, guardarPendentes, urlsAssinadas, promoverFotos, apagarPendentes, adicionarFotosAnuncio } =
  await import('~~/server/utils/classificados-fotos')

/**
 * Ameaças: (1) foto de anúncio em análise ficar acessível por URL pública antes da
 * moderação; (2) anunciante A gravar no anúncio de B; (3) passar de 15 fotos por
 * envios sucessivos; (4) a promoção perder foto se falhar no meio.
 */
const T = 't1'
const SLUG = 'classif'
const P = '11111111-1111-4111-8111-111111111111'
const A = 'anunciante-a'

const jpeg = (n = 0) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, n, 1, 2, 3]).toString('base64')}`
const entrada = (n = 0) => ({ url: jpeg(n), urlSm: jpeg(n + 100) })

function anuncio(id: string, anunciante: string, extra: Record<string, unknown> = {}) {
  return {
    anuncio: {
      property_id: id, tenant_id: T, anunciante_id: anunciante, situacao: 'no_ar', whatsapp: '5567999999999',
      pendencia: null, fotos_pendentes: [], motivo_recusa: null, numero_conferido: null, numero_conferido_em: null,
      publicado_em: null, expira_em: null, saiu_do_ar_em: null, recusado_em: null, encerramento: null, pelo_site: null, ...extra,
    },
    prop: {
      id, tenant_id: T, code: `C${id.slice(0, 4)}`, type: 'casa', purpose: 'venda', price: 100,
      neighborhood: 'Centro', bedrooms: 1, bathrooms: 1, parking: 0, area: 50, description: 'x',
    },
  }
}

const imagem = (propertyId: string, id: string, pos: number) => ({
  id, property_id: propertyId, url: `https://storage.exemplo/property-images/${SLUG}/${id}.jpg`, url_sm: null,
  alt: null, position: pos, is_cover: pos === 0,
})

function cenario(imagens: ReturnType<typeof imagem>[] = [], extra: Record<string, unknown> = {}) {
  const a = anuncio(P, A, extra)
  const b = anuncio('22222222-2222-4222-8222-222222222222', 'anunciante-b')
  return memoriaSupabase({ classificados_anuncios: [a.anuncio, b.anuncio], properties: [a.prop, b.prop], property_images: imagens })
}

const ctx = (m: ReturnType<typeof cenario>) => ({ db: m.db, tenant: { id: T, slug: SLUG }, anuncianteId: A })

describe('guardarPendentes', () => {
  test('grava no bucket privado em <slug>/<id>/ e nada no público', async () => {
    const m = cenario()
    const r = await adicionarFotosAnuncio(m.db, { id: T, slug: SLUG }, A, P, { fotos: [entrada(1), entrada(2)] })
    expect(r.fotos).toHaveLength(2)
    const privados = m.noBucket(BUCKET_PENDENTES)
    expect(privados).toHaveLength(4)
    for (const c of privados) expect(c.startsWith(`${SLUG}/${P}/`)).toBe(true)
    expect(m.noBucket('property-images')).toEqual([])
    // A resposta traz URL assinada, nunca a pública.
    for (const f of r.fotos) {
      expect(f.url).toContain('?sig')
      expect(f.url).toContain(BUCKET_PENDENTES)
      expect(privados).toContain(f.path)
      expect(privados).toContain(f.pathSm)
    }
  })

  test('sem versão pequena, pathSm aponta para o mesmo arquivo', async () => {
    const m = cenario()
    const r = await guardarPendentes(m.db, SLUG, P, [{ lg: { bytes: Buffer.from([0xff, 0xd8, 0xff, 1]), tipo: 'image/jpeg' }, sm: null, alt: null }])
    expect(r[0]!.pathSm).toBe(r[0]!.path)
    expect(m.noBucket(BUCKET_PENDENTES)).toHaveLength(1)
  })

  test('arquivo que não é imagem de verdade é recusado antes de subir', async () => {
    const m = cenario()
    const svg = `data:image/jpeg;base64,${Buffer.from('<svg onload=alert(1)>').toString('base64')}`
    await expect(adicionarFotosAnuncio(m.db, { id: T, slug: SLUG }, A, P, { fotos: [{ url: svg, urlSm: null }] })).rejects.toMatchObject({ statusCode: 400 })
    expect(m.noBucket(BUCKET_PENDENTES)).toEqual([])
  })
})

describe('limite de 15 fotos por anúncio', () => {
  const doze = Array.from({ length: 12 }, (_, i) => imagem(P, `img-${i}`, i))

  test('12 no ar + 3 novas cabem; a 16ª não', async () => {
    const m = cenario(doze)
    await expect(adicionarFotosAnuncio(m.db, { id: T, slug: SLUG }, A, P, { fotos: [entrada(1), entrada(2), entrada(3)] })).resolves.toBeDefined()
    await expect(adicionarFotosAnuncio(m.db, { id: T, slug: SLUG }, A, P, { fotos: [entrada(4)] })).rejects.toMatchObject({
      statusCode: 400, statusMessage: expect.stringContaining('15'),
    })
    expect(m.noBucket(BUCKET_PENDENTES)).toHaveLength(6)
  })

  test('envio que estoura o teto não sobe nenhuma das fotos', async () => {
    const m = cenario(doze)
    await expect(adicionarFotosAnuncio(m.db, { id: T, slug: SLUG }, A, P, { fotos: [entrada(1), entrada(2), entrada(3), entrada(4)] })).rejects.toMatchObject({ statusCode: 400 })
    expect(m.noBucket(BUCKET_PENDENTES)).toEqual([])
  })

  test('foto que o plano da pendência já tirou não conta contra o teto', async () => {
    const plano = Array.from({ length: 5 }, (_, i) => ({ origem: 'atual', id: `img-${i}` }))
    const m = cenario(doze, { pendencia: { campos: {}, fotos: plano, enviadaEm: '2026-12-01T00:00:00Z' } })
    await expect(adicionarFotosAnuncio(m.db, { id: T, slug: SLUG }, A, P, { fotos: [entrada(1), entrada(2), entrada(3), entrada(4)] })).resolves.toBeDefined()
  })

  test('pendentes já enviadas e ainda fora do plano contam', async () => {
    const m = cenario(doze)
    await adicionarFotosAnuncio(m.db, { id: T, slug: SLUG }, A, P, { fotos: [entrada(1), entrada(2), entrada(3)] })
    await expect(adicionarFotosAnuncio(m.db, { id: T, slug: SLUG }, A, P, { fotos: [entrada(9)] })).rejects.toMatchObject({ statusCode: 400 })
  })
})

describe('isolamento', () => {
  test('anunciante A enviando foto para o anúncio de B recebe 404 e nada sobe', async () => {
    const m = cenario()
    await expect(
      adicionarFotosAnuncio(m.db, { id: T, slug: SLUG }, A, '22222222-2222-4222-8222-222222222222', { fotos: [entrada(1)] }),
    ).rejects.toMatchObject({ statusCode: 404 })
    expect(m.objetos.size).toBe(0)
  })

  test('anúncio de outro tenant também dá 404', async () => {
    const m = cenario()
    await expect(adicionarFotosAnuncio(m.db, { id: 'outro-tenant', slug: SLUG }, A, P, { fotos: [entrada(1)] })).rejects.toMatchObject({ statusCode: 404 })
    expect(m.objetos.size).toBe(0)
  })
})

describe('urlsAssinadas', () => {
  test('assina no bucket privado com validade curta (300 s por padrão)', async () => {
    const m = cenario()
    const r = await urlsAssinadas(m.db, ['a/b.jpg', 'a/c.jpg'])
    expect(Object.keys(r)).toEqual(['a/b.jpg', 'a/c.jpg'])
    const ev = m.eventosStorage.filter((e) => e.op === 'signed-url')
    expect(ev.map((e) => (e.extra as { segundos: number }).segundos)).toEqual([300, 300])
    expect(r['a/b.jpg']).toContain(BUCKET_PENDENTES)
  })
})

describe('promoverFotos', () => {
  async function comPendente() {
    const m = cenario([imagem(P, 'I1', 0), imagem(P, 'I2', 1)])
    // Os arquivos públicos atuais existem no storage.
    for (const id of ['I1', 'I2']) m.objetos.set(`${SLUG}/${id}.jpg`, new Blob(['x']))
    const [p1] = await guardarPendentes(m.db, SLUG, P, [{ lg: { bytes: Buffer.from([0xff, 0xd8, 0xff, 9]), tipo: 'image/jpeg' }, sm: { bytes: Buffer.from([0xff, 0xd8, 0xff, 8]), tipo: 'image/jpeg' }, alt: null }])
    return { m, p1: p1! }
  }
  const imagens = (m: ReturnType<typeof cenario>) =>
    (m.tabelas.property_images as Record<string, unknown>[]).map((r) => ({ id: r.id, url: r.url as string, position: r.position, cover: r.is_cover }))

  test('plano [P1, I2]: P1 vira capa, I1 sai do público, P1 sai do privado', async () => {
    const { m, p1 } = await comPendente()
    await promoverFotos(m.db, T, SLUG, P, [{ origem: 'pendente', path: p1.path, pathSm: p1.pathSm }, { origem: 'atual', id: 'I2' }])

    const ordem = imagens(m).sort((a, b) => (a.position as number) - (b.position as number))
    expect(ordem).toHaveLength(2)
    expect(ordem[0]!.cover).toBe(true)
    expect(ordem[0]!.url).toContain(`/property-images/${SLUG}/`)
    expect(ordem[0]!.url).not.toContain(P)
    expect(ordem[1]).toMatchObject({ id: 'I2', position: 1, cover: false })
    expect(imagens(m).some((i) => i.id === 'I1')).toBe(false)

    const publicos = m.noBucket('property-images')
    expect(publicos).toHaveLength(2) // lg + sm da promovida
    for (const c of publicos) expect(c.startsWith(`${SLUG}/`)).toBe(true)
    expect(m.objetos.has(`${SLUG}/I1.jpg`)).toBe(false)
    expect(m.objetos.has(`${SLUG}/I2.jpg`)).toBe(true)
    expect(m.noBucket(BUCKET_PENDENTES)).toEqual([])
  })

  test('falha no upload público não apaga nada: fotos atuais e privados intactos', async () => {
    const { m, p1 } = await comPendente()
    const original = m.db.storage.from
    m.db.storage.from = (b: string) => ({ ...original(b), upload: async () => ({ data: null, error: { message: 'falhou' } }) })
    await expect(promoverFotos(m.db, T, SLUG, P, [{ origem: 'pendente', path: p1.path, pathSm: p1.pathSm }, { origem: 'atual', id: 'I2' }])).rejects.toBeDefined()
    m.db.storage.from = original
    expect(imagens(m).map((i) => i.id).sort()).toEqual(['I1', 'I2'])
    expect(m.objetos.has(`${SLUG}/I1.jpg`)).toBe(true)
    expect(m.noBucket(BUCKET_PENDENTES)).toHaveLength(2)
  })

  test('falha ao apagar o original privado só é registrada: a promoção vale', async () => {
    const { m, p1 } = await comPendente()
    const original = m.db.storage.from
    m.db.storage.from = (b: string) => ({ ...original(b), remove: async (c: string[]) => (b === BUCKET_PENDENTES ? { data: null, error: { message: 'x' } } : original(b).remove(c)) })
    await expect(promoverFotos(m.db, T, SLUG, P, [{ origem: 'pendente', path: p1.path, pathSm: p1.pathSm }, { origem: 'atual', id: 'I2' }])).resolves.toBeUndefined()
    expect(imagens(m)).toHaveLength(2)
  })

  test('reordenar falha depois do insert: o imóvel fica exatamente como antes e a nova tentativa não duplica', async () => {
    const { m, p1 } = await comPendente()
    const plano = [{ origem: 'pendente' as const, path: p1.path, pathSm: p1.pathSm }, { origem: 'atual' as const, id: 'I2' }]
    const antes = JSON.stringify(imagens(m))
    vi.mocked(repoImoveis.updatePropertyImageOrder).mockRejectedValueOnce(new Error('reordenar falhou'))
    await expect(promoverFotos(m.db, T, SLUG, P, plano)).rejects.toThrow('reordenar falhou')
    expect(JSON.stringify(imagens(m))).toBe(antes)
    expect(m.noBucket('property-images')).toEqual([])
    expect(m.noBucket(BUCKET_PENDENTES)).toHaveLength(2)
    await promoverFotos(m.db, T, SLUG, P, plano)
    expect(imagens(m)).toHaveLength(2)
    expect(m.noBucket('property-images')).toHaveLength(2)
  })

  test('apagar linha removida falha: linhas voltam ao que eram e os arquivos novos saem do público', async () => {
    const { m, p1 } = await comPendente()
    const antes = JSON.stringify(imagens(m))
    vi.mocked(repoImoveis.deletePropertyImage).mockRejectedValueOnce(new Error('apagar falhou'))
    await expect(promoverFotos(m.db, T, SLUG, P, [{ origem: 'pendente', path: p1.path, pathSm: p1.pathSm }, { origem: 'atual', id: 'I2' }])).rejects.toThrow('apagar falhou')
    expect(JSON.stringify(imagens(m))).toBe(antes)
    expect(m.noBucket('property-images')).toEqual([])
    expect(m.objetos.has(`${SLUG}/I1.jpg`)).toBe(true)
  })

  test('limpeza que falha também é registrada, e o erro original é o que sobe', async () => {
    const { m, p1 } = await comPendente()
    const avisos: unknown[][] = []
    const antigo = (globalThis as Record<string, unknown>).logWarn
    ;(globalThis as Record<string, unknown>).logWarn = (...a: unknown[]) => avisos.push(a)
    const original = m.db.storage.from
    m.db.storage.from = (b: string) => ({ ...original(b), remove: async () => ({ data: null, error: { message: 'x' } }) })
    vi.mocked(repoImoveis.updatePropertyImageOrder).mockRejectedValueOnce(new Error('reordenar falhou'))
    await expect(promoverFotos(m.db, T, SLUG, P, [{ origem: 'pendente', path: p1.path, pathSm: p1.pathSm }, { origem: 'atual', id: 'I2' }])).rejects.toThrow('reordenar falhou')
    ;(globalThis as Record<string, unknown>).logWarn = antigo
    expect(avisos.some((a) => a[0] === 'classificados.fotos.compensacao')).toBe(true)
  })

  test('caminho pendente de outro anúncio é recusado e nada muda', async () => {
    const { m } = await comPendente()
    const alheio = `${SLUG}/22222222-2222-4222-8222-222222222222/x.jpg`
    m.objetos.set(alheio, new Blob([Buffer.from([0xff, 0xd8, 0xff, 1])]))
    await expect(promoverFotos(m.db, T, SLUG, P, [{ origem: 'pendente', path: alheio, pathSm: alheio }])).rejects.toMatchObject({ statusCode: 400 })
    expect(imagens(m)).toHaveLength(2)
    expect(m.objetos.has(alheio)).toBe(true)
  })

  test('plano que cita foto atual de outro anúncio é recusado', async () => {
    const { m } = await comPendente()
    await expect(promoverFotos(m.db, T, SLUG, P, [{ origem: 'atual', id: 'nao-e-deste-anuncio' }])).rejects.toMatchObject({ statusCode: 400 })
  })

  test('plano com mais de 15 fotos é recusado', async () => {
    const { m } = await comPendente()
    const plano = Array.from({ length: 16 }, () => ({ origem: 'atual' as const, id: 'I1' }))
    await expect(promoverFotos(m.db, T, SLUG, P, plano)).rejects.toMatchObject({ statusCode: 400 })
  })

  test('imóvel de outro tenant: 404', async () => {
    const { m } = await comPendente()
    await expect(promoverFotos(m.db, 'outro', SLUG, P, [{ origem: 'atual', id: 'I1' }])).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('apagarPendentes', () => {
  test('remove os caminhos do bucket privado', async () => {
    const m = cenario()
    const [f] = await guardarPendentes(m.db, SLUG, P, [{ lg: { bytes: Buffer.from([0xff, 0xd8, 0xff, 1]), tipo: 'image/jpeg' }, sm: null, alt: null }])
    await apagarPendentes(m.db, [f!.path])
    expect(m.noBucket(BUCKET_PENDENTES)).toEqual([])
  })
})
