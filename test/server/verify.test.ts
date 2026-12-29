import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { arquivosComAtalho } from '../../scripts/verify.mjs'

/**
 * O CI é o que segura um PR de agent. As ameaças: uma etapa sair da rodada sem
 * ninguém notar, e o fluxo passar a expor segredo num repositório público.
 */
describe('CI', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8')

  it('roda todas as etapas do verify', () => {
    const etapas = [...readFileSync('scripts/verify.mjs', 'utf8').matchAll(/^ {2}(\w+): \{ (?:docker|comandos)/gm)].map((m) => m[1])
    expect(etapas).toEqual(['typecheck', 'test', 'e2e', 'build'])
    expect(/etapa: \[(.*)\]/.exec(ci)?.[1]?.split(', ')).toEqual(etapas)
  })

  it('não usa segredo nem o gatilho que daria segredo a PR de fork', () => {
    expect(ci).not.toMatch(/secrets\.|pull_request_target/)
    expect(ci).toMatch(/permissions:\n {2}contents: read\n/)
  })

  it('prende as actions num commit', () => {
    const usos = [...ci.matchAll(/uses: (\S+)/g)].map((m) => m[1])
    expect(usos.length).toBeGreaterThan(0)
    expect(usos.filter((u) => !/@[0-9a-f]{40}$/.test(u!))).toEqual([])
  })
})

describe('conferência do build', () => {
  it('acha a dispensa do 2º fator em qualquer pasta do servidor', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'verify-'))
    mkdirSync(join(raiz, 'chunks/a'), { recursive: true })
    writeFileSync(join(raiz, 'index.mjs'), 'export {}')
    expect(arquivosComAtalho(raiz)).toEqual([])
    const ruim = join(raiz, 'chunks/a/login.mjs')
    writeFileSync(ruim, 'process.env.NUXT_GESTAO_SEM_SEGUNDO_FATOR')
    expect(arquivosComAtalho(raiz)).toEqual([ruim])
  })
})
