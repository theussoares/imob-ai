import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { stripComments } from '../helpers/strip-comments'

/**
 * B12: `/anunciar/*` em tenant sem classificados mostrava "Página não encontrada" com HTTP 200. O buscador indexava a
 * tela vazia em toda imobiliária e o monitor de status dava a rota como viva. Tem de ser 404 de verdade, como o
 * `/termos`.
 *
 * Trava de fonte (não há teste de componente no repositório, ver vitest.config.ts). O 404 sai da moldura comum a
 * todas as telas; uma página nova que não a use nasce aberta em toda imobiliária, e é isso que o segundo teste pega.
 * Não serve um middleware de rota: o tenant só é carregado no `app.vue`, depois dele, e o 404 valeria também no
 * tenant de classificados (foi o que aconteceu ao tentar).
 */
const raiz = process.cwd()
const ler = (...p: string[]) => readFileSync(join(raiz, ...p), 'utf8')
const moldura = stripComments(ler('app', 'components', 'classificados', 'AnuncianteMoldura.vue'))

describe('/anunciar fora do tenant de classificados', () => {
  test('a moldura lança 404 fatal (vira o status do SSR) quando o tenant não é o de classificados', () => {
    expect(moldura).toMatch(
      /if \(tenant\.value\?\.classificados !== true\) \{\s*throw createError\(\{ statusCode: 404, statusMessage: 'Página não encontrada\.', fatal: true \}\)/,
    )
    // O texto de reserva com HTTP 200 era o defeito: não pode voltar.
    expect(moldura).not.toMatch(/Esta página não existe neste site/)
  })

  test.each(readdirSync(join(raiz, 'app', 'pages', 'anunciar')).filter((f) => f.endsWith('.vue')))('pages/anunciar/%s usa a moldura', (f) => {
    expect(ler('app', 'pages', 'anunciar', f)).toMatch(/<ClassificadosAnuncianteMoldura\b/)
  })
})
