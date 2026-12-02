import { describe, expect, test } from 'vitest'
import { resolveSeoText, sanitizeSeoPages } from '~~/shared/utils/seo-pages'

describe('sanitizeSeoPages', () => {
  test('entrada que não é objeto vira {}', () => {
    expect(sanitizeSeoPages(null)).toEqual({})
    expect(sanitizeSeoPages([])).toEqual({})
    expect(sanitizeSeoPages('x')).toEqual({})
  })

  test('aceita as chaves home, slug e bairro:slug', () => {
    const t = { title: 'T' }
    const out = sanitizeSeoPages({ home: t, 'a-venda': t, 'bairro:jardim-dos-ipes': t })
    expect(Object.keys(out)).toEqual(['home', 'a-venda', 'bairro:jardim-dos-ipes'])
  })

  test('descarta chave fora do formato', () => {
    const t = { title: 'T' }
    expect(sanitizeSeoPages({ '../x': t, Home: t, 'bairro:': t })).toEqual({})
  })

  test('descarta campo não string, vazio ou só espaço; aplica trim', () => {
    const out = sanitizeSeoPages({
      home: { title: '  Oi  ', description: '   ', h1: 5, intro: '' }
    })
    expect(out).toEqual({ home: { title: 'Oi' } })
  })

  test('entrada que fica vazia é descartada', () => {
    expect(sanitizeSeoPages({ home: { title: ' ' }, 'a-venda': {} })).toEqual({})
  })

  test('corta nos limites e descarta campo desconhecido', () => {
    const out = sanitizeSeoPages({
      home: {
        title: 'a'.repeat(200),
        description: 'a'.repeat(400),
        h1: 'a'.repeat(200),
        intro: 'a'.repeat(4000),
        html: '<b>x</b>'
      }
    })
    expect(out.home!.title).toHaveLength(120)
    expect(out.home!.description).toHaveLength(300)
    expect(out.home!.h1).toHaveLength(120)
    expect(out.home!.intro).toHaveLength(3000)
    expect(out.home).not.toHaveProperty('html')
  })
})

describe('resolveSeoText', () => {
  const padrao = { title: 'T', description: 'D', h1: 'H' }

  test('sem texto próprio devolve o padrão', () => {
    expect(resolveSeoText(undefined, padrao, 5)).toEqual({
      title: 'T',
      description: 'D',
      h1: 'H',
      intro: [],
      titleProprio: false
    })
  })

  test('fallback é campo a campo', () => {
    const r = resolveSeoText({ title: 'Próprio' }, padrao, 5)
    expect(r.title).toBe('Próprio')
    expect(r.titleProprio).toBe(true)
    expect(r.description).toBe('D')
  })

  test('troca {total} em todas as ocorrências, inclusive com 0', () => {
    const r = resolveSeoText({ description: '{total} imóveis, {total} opções' }, padrao, 0)
    expect(r.description).toBe('0 imóveis, 0 opções')
  })

  test('intro vira parágrafos e troca {total}', () => {
    expect(resolveSeoText({ intro: 'A\n\nB\n\n\nC' }, padrao, 1).intro).toEqual(['A', 'B', 'C'])
    expect(resolveSeoText({ intro: 'São {total}' }, padrao, 7).intro).toEqual(['São 7'])
  })
})
