import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { motivoParaNaoPublicar } from '../../scripts/release.mjs'

/**
 * A ameaça: publicar para os clientes algo que ninguém decidiu publicar, por uma
 * tag criada na branch errada ou por um fluxo que deixou de esperar os testes.
 */
describe('tag de release', () => {
  it('aceita a versão do package.json que está na main', () => {
    expect(motivoParaNaoPublicar({ tag: 'v1.2.0', versao: '1.2.0', naMain: true })).toBeNull()
  })

  it('recusa commit fora da main, a não ser que a tag diga que é urgente', () => {
    expect(motivoParaNaoPublicar({ tag: 'v1.2.0', versao: '1.2.0', naMain: false })).toContain('não está na main')
    expect(motivoParaNaoPublicar({ tag: 'v1.2.0-urgente', versao: '1.2.0', naMain: false })).toBeNull()
  })

  it.each(['v1.2.0', 'v1.2.0-urgente'])('recusa %s com outra versão no package.json', (tag) => {
    expect(motivoParaNaoPublicar({ tag, versao: '1.1.0', naMain: true })).toContain('package.json')
  })

  it.each(['1.2.0', 'v1.2', 'v1.2.0-beta', 'vteste', '', undefined])('recusa o nome "%s"', (tag) => {
    expect(motivoParaNaoPublicar({ tag, versao: '1.2.0', naMain: true })).toContain('fora do padrão')
  })
})

describe('release.yml', () => {
  const yml = readFileSync('.github/workflows/release.yml', 'utf8')

  it('só dispara por tag', () => {
    expect(/\non:\n([\s\S]*?)\n\S/.exec(yml)?.[1]?.trim()).toBe("push:\n    tags: ['v*']")
  })

  it('publica só depois da conferência e do CI', () => {
    const publicar = yml.slice(yml.indexOf('\n  publicar:'))
    expect(publicar).toContain('needs: [conferir, ci]')
    expect(publicar).toContain("needs.conferir.result == 'success'")
    expect(publicar).toContain("needs.ci.result == 'success'")
    expect(yml.indexOf('contents: write')).toBeGreaterThan(yml.indexOf('\n  publicar:'))
  })

  it('não guarda segredo e prende as actions num commit', () => {
    expect(yml).not.toMatch(/secrets\./)
    const usos = [...yml.matchAll(/uses: (\S+)/g)].map((m) => m[1]!).filter((u) => !u.startsWith('./'))
    expect(usos.length).toBeGreaterThan(0)
    expect(usos.filter((u) => !/@[0-9a-f]{40}$/.test(u))).toEqual([])
  })
})
