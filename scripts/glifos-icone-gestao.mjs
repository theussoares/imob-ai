/**
 * Gera `server/utils/gestao-icone-glifos.ts`: o contorno de A–Z e 0–9 na Schibsted Grotesk peso 800, já
 * posicionado dentro da prancheta do ícone do app de vistoria.
 *
 * Contorno pronto, e não `<text>` no SVG, porque quem rasteriza o ícone é o sharp na Vercel, e lá não há
 * fonte instalada: o `<text>` sai em branco (o mesmo motivo de `server/utils/og-render.ts` não ter texto).
 * Levar o arquivo da fonte para o servidor e desenhar a letra a cada pedido também funcionaria, mas o
 * resultado são 36 letras que nunca mudam: gerar uma vez custa um script, e a rota fica sem dependência de
 * fonte nenhuma.
 *
 * A Schibsted Grotesk é a fonte de título da Moradi (landing e telas de acesso), licença SIL OFL 1.1, que
 * permite embutir os contornos. O `fontkitten` vem pelo @nuxt/fonts (via fontaine e @capsizecss/unpack),
 * por isso é resolvido por essa cadeia e não importado direto: não vale virar dependência do projeto por
 * um script que roda uma vez.
 *
 * Uso: node scripts/glifos-icone-gestao.mjs <arquivo .ttf ou .woff2 da Schibsted Grotesk variável>
 * O `pnpm dev` deixa uma cópia em node_modules/.cache/nuxt/fonts/meta/data/fonts/.
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [, , arquivo] = process.argv
if (!arquivo) {
  console.error('Uso: node scripts/glifos-icone-gestao.mjs <fonte>')
  process.exit(1)
}

// Pela pasta, subindo como o Node faz, e não por `require.resolve`: esses pacotes não exportam
// `package.json` e são só ESM. No pnpm a dependência de um pacote mora ao lado dele, não dentro.
function acha(de, pacote) {
  for (let d = de; d !== dirname(d); d = dirname(d)) {
    const c = join(d, 'node_modules', pacote)
    if (existsSync(c)) return realpathSync(c)
  }
  throw new Error(`${pacote} não encontrado a partir de ${de}`)
}
let pasta = realpathSync(new URL('..', import.meta.url))
for (const pacote of ['@nuxt/fonts', 'fontaine', '@capsizecss/unpack', 'fontkitten']) pasta = acha(pasta, pacote)
const pkg = JSON.parse(readFileSync(join(pasta, 'package.json'), 'utf8'))
const entrada = pkg.exports?.['.']?.import ?? pkg.exports?.['.']?.default ?? pkg.exports?.['.'] ?? pkg.module ?? pkg.main
const { create } = await import(pathToFileURL(join(pasta, typeof entrada === 'string' ? entrada : entrada.default)).href)

const bytes = readFileSync(arquivo)
const fonte = create(bytes)
if (fonte.familyName !== 'Schibsted Grotesk') throw new Error(`Fonte errada: ${fonte.familyName}`)
const PESO = 800

/**
 * Contorno da letra no peso 800.
 *
 * O `getVariation` do fontkitten não funciona em WOFF2 (monta a cópia sobre o arquivo ainda comprimido, e
 * a glyf transformada do WOFF2 nem passa pela variação). Então a variação é aplicada aqui, à mão: os pontos
 * saem da glyf já decodificada, a tabela gvar de uma instância com o peso desejado os desloca, e o próprio
 * fontkitten desenha o caminho com os pontos deslocados. Baixar a fonte estática em TTF evitaria isto, ao
 * custo de mais um arquivo de fonte a buscar fora; a do cache do @nuxt/fonts é a mesma que o site usa.
 */
function contorno(codePoint) {
  const f = create(bytes)
  const id = f.glyphForCodePoint(codePoint).id
  f.getGlyph(0).path // decodifica a glyf inteira, ainda sem variação
  const glifo = f._transformedGlyphs[id]
  if (!glifo || glifo.numberOfContours < 0) throw new Error(`Glifo composto ou ausente: ${String.fromCodePoint(codePoint)}`)

  const pontos = glifo.points.map((p) => p.copy())
  // A gvar traz deltas também para os 4 pontos fantasmas (métricas), depois dos do contorno. Cada um
  // fecha um «contorno» próprio para a interpolação não atravessar para fora da lista.
  const fantasmas = [0, 1, 2, 3].map(() => Object.assign(pontos[0].copy(), { x: 0, y: 0, onCurve: false, endContour: true }))
  const instancia = new f.constructor(new f.stream.constructor(bytes), [PESO])
  instancia._variationProcessor.transformPoints(id, [...pontos, ...fantasmas])
  glifo.points = pontos
  return f.getGlyph(id).path
}

// Mesmos números de `server/utils/gestao-icone.ts` (corpo da prancheta: x 150–362, y 124–392).
const ALTURA = 128
const CENTRO_X = 256
const BASE_Y = 346

const escala = ALTURA / fonte.capHeight
const arredonda = (d) => d.replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n) * 10) / 10))

const glifos = {}
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') {
  const caminho = contorno(c.codePointAt(0)).scale(escala, -escala)
  const { minX, maxX } = caminho.bbox
  glifos[c] = arredonda(caminho.translate(CENTRO_X - (minX + maxX) / 2, BASE_Y).toSVG())
}

const saida = new URL('../server/utils/gestao-icone-glifos.ts', import.meta.url)
writeFileSync(
  saida,
  `// Gerado por scripts/glifos-icone-gestao.mjs, não edite à mão. Schibsted Grotesk 800 (SIL OFL 1.1).
// Contornos já no espaço 512×512 do ícone, centrados na prancheta.
export const GLIFOS: Readonly<Record<string, string>> = ${JSON.stringify(glifos, null, 2)}
`,
)
console.log(`${Object.keys(glifos).length} glifos em ${saida.pathname}`)
