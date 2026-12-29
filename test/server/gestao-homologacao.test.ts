import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { podeDispensarSegundoFator } from '~~/server/utils/gestao-homologacao'

/**
 * A ameaça: o /gestao de um cliente abrir só com a senha. O atalho existe para a
 * homologação, que não envia e-mail; cada condição sozinha tem de barrar o resto.
 */
const HMG = { dev: true, variavel: 'true', supabaseUrl: 'http://127.0.0.1:54321' }

describe('dispensa do 2º fator', () => {
  test('vale na homologação em Docker', () => {
    expect(podeDispensarSegundoFator(HMG)).toBe(true)
  })

  test.each([
    ['build (produção e preview), mesmo com o resto igual', { dev: false }],
    ['sem a variável', { variavel: undefined }],
    ['variável com outro valor', { variavel: '1' }],
    ['dev ligado no banco dos clientes', { supabaseUrl: 'https://exemplo.supabase.co' }],
    ['sem URL', { supabaseUrl: undefined }],
  ])('não vale: %s', (_nome, troca) => {
    expect(podeDispensarSegundoFator({ ...HMG, ...troca })).toBe(false)
  })

  test('no login, o bloco inteiro some do build', () => {
    const login = readFileSync('server/api/gestao/auth/login.post.ts', 'utf8')
    const antes = login.slice(0, login.indexOf('podeDispensarSegundoFator({'))
    expect(antes.trimEnd().endsWith('const dispensa =')).toBe(true)
    expect(antes).toContain('if (import.meta.dev) {')
  })
})
