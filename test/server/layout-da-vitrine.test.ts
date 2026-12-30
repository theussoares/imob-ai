import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { assertTenantSettingsInput } from '~~/server/utils/validate'
import { toTenantModel, toTenantUpdateRow, type TenantPublicRow } from '~~/server/mappers/tenant.mapper'
import {
  DEFAULT_SITE_LAYOUT,
  SITE_LAYOUTS,
  SITE_LAYOUT_PRONTO,
  layoutDaPrevia,
  layoutEfetivo,
  layoutValido,
} from '~~/shared/models/site-layout'

/**
 * Layout da vitrine (spec 2026-12-16-layouts-vitrine e a base de 2026-12-17).
 *
 * O valor vira atributo no <html> e escolhe a estrutura inteira do site de um
 * cliente. O que estes testes guardam: texto arbitrário do banco chegando ao
 * atributo; um layout ainda em construção aparecendo a cliente real porque
 * alguém gravou a coluna antes da hora (develop e produção dividem o banco);
 * o painel aceitando um layout que o site não desenha; e a lista do código
 * divergindo da constraint, o que faz o painel oferecer o que o Postgres recusa.
 */

describe('normalização', () => {
  test('valor fora da lista cai na Vitrine', () => {
    for (const lixo of ['', null, undefined, 'Editorial', 'classico', '"><script>', 1]) {
      expect(layoutValido(lixo)).toBe(DEFAULT_SITE_LAYOUT)
    }
    for (const l of SITE_LAYOUTS) expect(layoutValido(l)).toBe(l)
  })

  test('layout não pronto é desenhado como Vitrine', () => {
    for (const l of SITE_LAYOUTS) {
      expect(layoutEfetivo(l)).toBe(SITE_LAYOUT_PRONTO[l] ? l : DEFAULT_SITE_LAYOUT)
    }
  })

  test('a Vitrine está sempre pronta: é o chão de todo cliente', () => {
    expect(SITE_LAYOUT_PRONTO[DEFAULT_SITE_LAYOUT]).toBe(true)
  })

  test('o mapper normaliza o que vem do banco', () => {
    const row = { site_layout: 'inventado' } as unknown as TenantPublicRow
    expect(toTenantModel(row).siteLayout).toBe('vitrine')
  })
})

describe('escrita pelo painel', () => {
  test('aceita só layout pronto', () => {
    for (const l of SITE_LAYOUTS) {
      const chamada = () => assertTenantSettingsInput({ siteLayout: l })
      if (SITE_LAYOUT_PRONTO[l]) expect(chamada).not.toThrow()
      else expect(chamada).toThrow(/Layout do site inválido/)
    }
    expect(() => assertTenantSettingsInput({ siteLayout: 'neon' as never })).toThrow(/Layout do site inválido/)
  })

  test('salvar outra seção não reescreve o layout', () => {
    expect('site_layout' in toTenantUpdateRow({ siteTheme: 'moderno' })).toBe(false)
    expect(toTenantUpdateRow({ siteLayout: 'vitrine' }).site_layout).toBe('vitrine')
  })
})

describe('lista do código = constraint do banco', () => {
  const sql = readFileSync(join(process.cwd(), 'supabase/migrations/0075_layout_da_vitrine.sql'), 'utf8')
    .replace(/--.*$/gm, '')

  test('mesmos valores', () => {
    const m = sql.match(/check \(site_layout in \(([^)]*)\)\)/)
    expect(m).not.toBeNull()
    const valores = m![1]!.split(',').map((v) => v.trim().replace(/'/g, ''))
    expect(valores.sort()).toEqual([...SITE_LAYOUTS].sort())
  })

  test('o default da coluna é o site de antes dos layouts', () => {
    expect(sql).toMatch(/site_layout text not null default 'vitrine'/)
  })
})

/**
 * Prévia por `?layout=` (botão "Ver prévia" em Configurações, no gestão). Em
 * produção a URL é pública: um layout em obra ali mostraria tela inacabada no
 * domínio do cliente a quem descobrisse o parâmetro.
 */
describe('layoutDaPrevia', () => {
  test('em produção só aceita layout pronto', () => {
    for (const l of SITE_LAYOUTS) {
      expect(layoutDaPrevia(l, false)).toBe(SITE_LAYOUT_PRONTO[l] ? l : null)
    }
  })

  test('fora de produção aceita qualquer layout válido, pronto ou não', () => {
    for (const l of SITE_LAYOUTS) expect(layoutDaPrevia(l, true)).toBe(l)
  })

  test('valor fora da lista não troca o layout do site (null, não Vitrine)', () => {
    for (const q of ['neon', '', undefined, null, ['editorial'], 42]) {
      expect(layoutDaPrevia(q, false)).toBeNull()
      expect(layoutDaPrevia(q, true)).toBeNull()
    }
  })
})
