import { afterEach, describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fakeSupabase } from '../helpers/fake-supabase'
import { secoesDoSiteLiberadas } from '~~/server/utils/entitlement'
import { SITE_SECTIONS, SITE_SECTION_FEATURE } from '~~/shared/models/site-sections'
import { SITE_SECTIONS_OFF } from '~~/shared/utils/site-sections'

const raiz = resolve(__dirname, '..', '..')
const fonte = (...p: string[]) => readFileSync(resolve(raiz, ...p), 'utf8')

function comBanco(res: { data: unknown; error: unknown } | (() => never)) {
  Object.assign(globalThis, {
    serviceSupabase: typeof res === 'function' ? res : () => fakeSupabase({ tenant_features: res }).client,
  })
}
afterEach(() => Reflect.deleteProperty(globalThis, 'serviceSupabase'))

const ligado = (feature: string) => ({ feature, enabled: true, grace_until: null })

describe('seções do site liberadas por cliente', () => {
  test('sem linha em tenant_features, nada está ligado: o site de antes', async () => {
    comBanco({ data: [], error: null })
    expect(await secoesDoSiteLiberadas('t1')).toEqual(SITE_SECTIONS_OFF)
  })

  test('cada seção liga pela própria linha, sem arrastar a outra', async () => {
    comBanco({ data: [ligado('tour_fotos')], error: null })
    expect(await secoesDoSiteLiberadas('t1')).toEqual({ editorialFeatured: false, hoverTour: true })
  })

  test('recurso desligado (enabled=false) não vale', async () => {
    comBanco({ data: [{ feature: 'destaques_editoriais', enabled: false, grace_until: null }], error: null })
    expect((await secoesDoSiteLiberadas('t1')).editorialFeatured).toBe(false)
  })

  test('falha de leitura FECHA: o site fica como era, não meio desenhado', async () => {
    comBanco({ data: null, error: { message: 'permission denied' } })
    expect(await secoesDoSiteLiberadas('t1')).toEqual(SITE_SECTIONS_OFF)
  })

  test('chave de serviço ausente (serviceSupabase lança) não derruba a resolução de tenant', async () => {
    comBanco(() => {
      throw new Error('sem chave')
    })
    expect(await secoesDoSiteLiberadas('t1')).toEqual(SITE_SECTIONS_OFF)
  })
})

describe('a migration 0072 acompanha o código', () => {
  const sql = fonte('supabase', 'migrations', '0072_site_secoes_destaques.sql')

  test('a constraint aceita a chave de cada seção', () => {
    for (const s of SITE_SECTIONS) expect(sql).toContain(`'${SITE_SECTION_FEATURE[s]}'`)
  })

  test('e mantém TODOS os recursos que já existiam, senão desliga quem paga', () => {
    for (const f of ['portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias']) {
      expect(sql, `recurso "${f}" sumiu da constraint`).toContain(`'${f}'`)
    }
  })
})

describe('o tour vale só nos destaques', () => {
  test('o card da grade e o carrossel do catálogo não têm tour', () => {
    // O tour do card (branch premium) rodava em toda a grade. Aqui ele mora só
    // nos destaques: reintroduzi-lo no card faria dezenas de cards por tela
    // competirem com o carrossel de fotos que o card já tem.
    for (const arq of ['PropertyCard.vue', 'PropertyCardCarousel.vue']) {
      const f = fonte('app', 'components', arq)
      expect(f, `${arq} voltou a ter tour`).not.toMatch(/tour/i)
    }
  })

  test('os destaques só rodam o tour com mouse de verdade e sem movimento reduzido', () => {
    const f = fonte('app', 'components', 'HomeDestaques.vue')
    expect(f).toContain('(hover: hover) and (pointer: fine)')
    expect(f).toContain('prefers-reduced-motion: reduce')
    // O timer não pode sobreviver ao componente.
    expect(f).toContain('onBeforeUnmount(pararTour)')
  })

  test('a grade editorial só vale com cinco destaques ou mais', () => {
    // O cartão grande ocupa duas linhas: com 2 a 4 destaques a grade 2fr 1fr 1fr
    // deixava células vazias ao lado dele. Abaixo de cinco, volta o carrossel.
    const f = fonte('app', 'components', 'HomeDestaques.vue')
    expect(f).toContain('destaquesDaFinalidade.value.length >= LIMITE_EDITORIAL')
  })
})
