import sharp from 'sharp'
import { describe, expect, test } from 'vitest'
import { svgIconeGestao } from '~~/server/utils/gestao-icone'
import { GLIFOS } from '~~/server/utils/gestao-icone-glifos'

/**
 * O ícone é rasterizado pelo sharp na Vercel, onde não há fonte instalada. Um `<text>` no SVG passa em
 * qualquer máquina de desenvolvimento e sai em branco em produção, sem erro nenhum: a letra precisa ser
 * contorno. E o iPhone pinta de preto o que for transparente no `apple-touch-icon`.
 */
describe('ícone do app de vistoria', () => {
  test('a letra é contorno, nunca texto', () => {
    for (const forma of ['any', 'maskable', 'apple'] as const) {
      const svg = svgIconeGestao('E', forma)
      expect(svg).not.toContain('<text')
      expect(svg).toContain(GLIFOS.E)
    }
  })

  test('há contorno para A–Z e 0–9', () => {
    expect(Object.keys(GLIFOS).sort().join('')).toBe('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ')
  })

  test('sem letra, a prancheta leva um visto em vez de ficar vazia', () => {
    const svg = svgIconeGestao(null, 'apple')
    expect(svg).toContain('<path')
    expect(Object.values(GLIFOS).some((d) => svg.includes(d))).toBe(false)
  })

  test('o do iPhone e o maskable são opacos até o canto', async () => {
    for (const forma of ['apple', 'maskable'] as const) {
      const { data, info } = await sharp(Buffer.from(svgIconeGestao('E', forma)))
        .resize(180, 180)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      expect(info.width).toBe(180)
      // Alfa do pixel do canto superior esquerdo.
      expect(data[3]).toBe(255)
    }
  })

  test('o normal tem cantos arredondados e a letra aparece no centro', async () => {
    const { data, info } = await sharp(Buffer.from(svgIconeGestao('E', 'any')))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const px = (x: number, y: number) => data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)
    expect(px(0, 0)[3]).toBe(0)
    // Centro da prancheta, no traço vertical do «E»: escuro, não o amarelo do corpo.
    const [r, g] = px(222, 282)
    expect(r! + g!).toBeLessThan(120)
  })
})
