import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { motivoParaNaoPublicar } from '../../scripts/release.mjs'

/**
 * A ameaça: publicar para os clientes algo que ninguém decidiu publicar, por uma
 * tag criada na branch errada ou por um fluxo que deixou de esperar os testes.
 */
describe('tag de release', () => {
  const base = { conteudo: 'nova', noAr: { versao: '1.0.9', conteudo: 'atual' } }

  it('aceita a versão do package.json que está na main', () => {
    expect(motivoParaNaoPublicar({ ...base, tag: 'v1.2.0', versao: '1.2.0', naMain: true })).toBeNull()
  })

  it('recusa commit fora da main, a não ser que a tag diga que é urgente', () => {
    expect(motivoParaNaoPublicar({ ...base, tag: 'v1.2.0', versao: '1.2.0', naMain: false })).toContain('não está na main')
    expect(motivoParaNaoPublicar({ ...base, tag: 'v1.2.0+urgente', versao: '1.2.0', naMain: false })).toBeNull()
  })

  it.each(['v1.2.0', 'v1.2.0+urgente'])('recusa %s com outra versão no package.json', (tag) => {
    expect(motivoParaNaoPublicar({ ...base, tag, versao: '1.1.0', naMain: true })).toContain('package.json')
  })

  it.each([
    ['v1.2.0', '1.3.0'],
    ['v1.2.0+urgente', '1.3.0'],
    ['v1.9.0', '1.10.0'],
    ['v1.2.0', '1.2.0'],
  ])('recusa %s com a %s no ar', (tag, versaoNoAr) => {
    const versao = /[\d.]+/.exec(tag)![0]
    expect(motivoParaNaoPublicar({ tag, versao, naMain: true, conteudo: 'nova', noAr: { versao: versaoNoAr, conteudo: 'atual' } })).toContain('já está em produção')
  })

  it('deixa repetir a publicação do mesmo conteúdo', () => {
    expect(motivoParaNaoPublicar({ tag: 'v1.2.0', versao: '1.2.0', naMain: true, conteudo: 'igual', noAr: { versao: '1.2.0', conteudo: 'igual' } })).toBeNull()
  })

  it.each(['1.2.0', 'v1.2', 'v1.2.0-beta', 'v1.2.0-urgente', 'vteste', '', undefined])('recusa o nome "%s"', (tag) => {
    expect(motivoParaNaoPublicar({ ...base, tag, versao: '1.2.0', naMain: true })).toContain('fora do padrão')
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
    // A segunda conferência é a que segura a corrida entre duas tags.
    expect(publicar.indexOf('scripts/release.mjs')).toBeLessThan(publicar.indexOf('refs/heads/producao'))
    expect(publicar.indexOf('scripts/release.mjs')).toBeGreaterThan(0)
    expect(yml.indexOf('contents: write')).toBeGreaterThan(yml.indexOf('\n  publicar:'))
  })

  // A Vercel ignora commit que já montou, e o da tag já saiu como preview da main:
  // apontar a producao direto para ele deixava tudo verde e nada no ar.
  it('publica um commit novo, sem atropelar a producao', () => {
    expect(yml).toContain('/git/commits"')
    expect(yml).not.toContain('sha="$GITHUB_SHA"')
    expect(yml).not.toMatch(/force=true/)
  })

  it('não guarda segredo e prende as actions num commit', () => {
    expect(yml).not.toMatch(/secrets\./)
    const usos = [...yml.matchAll(/uses: (\S+)/g)].map((m) => m[1]!).filter((u) => !u.startsWith('./'))
    expect(usos.length).toBeGreaterThan(0)
    expect(usos.filter((u) => !/@[0-9a-f]{40}$/.test(u))).toEqual([])
  })
})
