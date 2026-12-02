import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { sanitizeSeoPages } from '~~/shared/utils/seo-pages'

const RUNBOOK = resolve(__dirname, '../../docs/runbooks/seo-olmi.md')

/**
 * O SQL do runbook é a única porta de entrada dos textos da Olmi (não há tela).
 * `sanitizeSeoPages` descarta em silêncio o que passa do teto e o que tem chave
 * ruim; sem este teste, um texto longo demais iria para o banco e só se
 * descobriria no site, com a página sem o texto. Por isso o JSON do runbook
 * precisa sobreviver ao parser sem perder nada.
 */
function extraiJson(): unknown {
  const md = readFileSync(RUNBOOK, 'utf8')
  const m = md.match(/^-- seo_pages:inicio\r?\n([\s\S]*?)^-- seo_pages:fim/m)
  if (!m) throw new Error('marcadores -- seo_pages:inicio / -- seo_pages:fim não encontrados')
  // O trecho é o literal SQL inteiro: tira as aspas externas e desfaz o `''`
  // (aspa simples escapada), que é o que o Postgres faz ao ler a string.
  const literal = m[1]!.trim()
  if (!literal.startsWith("'") || !literal.endsWith("'")) throw new Error('trecho não é um literal SQL')
  return JSON.parse(literal.slice(1, -1).replaceAll("''", "'"))
}

describe('runbook seo-olmi', () => {
  test('o JSON sobrevive ao sanitizeSeoPages sem perder nada', () => {
    const bruto = extraiJson()
    expect(sanitizeSeoPages(bruto)).toEqual(bruto)
  })

  test('tem exatamente as seis chaves combinadas', () => {
    expect(Object.keys(extraiJson() as object).sort()).toEqual(
      ['a-venda', 'casas-a-venda', 'casas-para-alugar', 'home', 'para-alugar', 'terrenos-a-venda'].sort(),
    )
  })

  test('a contagem de a-venda vem do {total}, não de número fixo', () => {
    const pages = extraiJson() as Record<string, { description: string }>
    expect(pages['a-venda']!.description).toContain('{total}')
  })
})
