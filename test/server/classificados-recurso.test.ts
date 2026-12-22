import { afterEach, describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fakeSupabase } from '../helpers/fake-supabase'
import { stripComments } from '../helpers/strip-comments'
import { classificadosAtivo, exigirClassificados } from '~~/server/utils/entitlement'
import { comLinksEfetivos } from '~~/server/utils/tenant'
import type { Tenant } from '~~/shared/models/tenant'

/**
 * `classificados` é flag por imobiliária, como `vistorias`. A ameaça é dupla: o
 * recurso aparecer num tenant que não o contratou (a flag vale no servidor, não
 * só no menu), e o Vercel Analytics/Speed Insights continuarem carregando no
 * tenant dos classificados — a decisão de privacidade do spec é não ter
 * terceiro ali.
 */

const raiz = resolve(__dirname, '..', '..')
const fonte = (...p: string[]) => readFileSync(resolve(raiz, ...p), 'utf8')

function comBanco(linhas: unknown[]) {
  Object.assign(globalThis, {
    serviceSupabase: () => fakeSupabase({ tenant_features: { data: linhas, error: null } }).client,
  })
}
afterEach(() => Reflect.deleteProperty(globalThis, 'serviceSupabase'))

const ligado = { feature: 'classificados', enabled: true, grace_until: null }

describe('exigirClassificados', () => {
  test('recurso desligado responde 404, como a rota que não existe', async () => {
    comBanco([])
    expect(await classificadosAtivo('t1')).toBe(false)
    await expect(exigirClassificados('t1')).rejects.toMatchObject({ statusCode: 404 })
  })

  test('enabled=false também é desligado', async () => {
    comBanco([{ ...ligado, enabled: false }])
    await expect(exigirClassificados('t1')).rejects.toMatchObject({ statusCode: 404 })
  })

  test('recurso ligado resolve', async () => {
    comBanco([ligado])
    expect(await classificadosAtivo('t1')).toBe(true)
    await expect(exigirClassificados('t1')).resolves.toBeUndefined()
  })
})

describe('classificados no payload público do tenant', () => {
  const base = { id: 't1', portalEnabled: false, aboutEnabled: false } as unknown as Tenant

  test('só vem true com o recurso ligado', async () => {
    comBanco([ligado])
    expect((await comLinksEfetivos(base))?.classificados).toBe(true)
    comBanco([])
    expect((await comLinksEfetivos(base))?.classificados).toBe(false)
  })

  // Custo: a flag lida à parte era mais uma ida ao Postgres em toda resolução de tenant com cache frio, inclusive
  // nos tenants que nunca vão ter classificados.
  test('seções do site e classificados saem da MESMA leitura de tenant_features', async () => {
    let leituras = 0
    Object.assign(globalThis, {
      serviceSupabase: () => {
        const c = fakeSupabase({ tenant_features: { data: [ligado, { feature: 'tour_fotos', enabled: true, grace_until: null }], error: null } }).client
        const from = c.from.bind(c)
        return { ...c, from: (t: string) => { if (t === 'tenant_features') leituras++; return from(t) } }
      },
    })
    const t = await comLinksEfetivos(base)
    expect(leituras).toBe(1)
    expect(t?.classificados).toBe(true)
    expect(t?.siteSections).toEqual({ editorialFeatured: false, hoverTour: true })
  })

  test('falha de leitura fecha: false, não quebra a resolução', async () => {
    Object.assign(globalThis, {
      serviceSupabase: () => fakeSupabase({ tenant_features: { data: null, error: { message: 'x' } } }).client,
    })
    expect((await comLinksEfetivos(base))?.classificados).toBe(false)
  })

  test('o mapper nasce false: o valor efetivo é preenchido na resolução', () => {
    expect(fonte('server', 'mappers', 'tenant.mapper.ts')).toMatch(/classificados: false/)
  })
})

describe('observabilidade no tenant dos classificados', () => {
  // Sem comentários: a palavra "classificados" aparece na prosa do plugin, e a prosa não pode satisfazer o teste.
  const plugin = stripComments(fonte('app', 'plugins', 'observabilidade.client.ts'))

  test('sai antes de injetar Analytics e Speed Insights', () => {
    const saida = plugin.indexOf('if (useTenant().value?.classificados) return')
    expect(saida, 'a linha que sai do plugin sumiu').toBeGreaterThan(-1)
    expect(saida).toBeLessThan(plugin.indexOf('injectAnalytics({'))
    expect(saida).toBeLessThan(plugin.indexOf('injectSpeedInsights({'))
    expect(saida).toBeLessThan(plugin.indexOf('addEventListener('))
  })
})
