import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SITE_LAYOUT_PRONTO, SITE_LAYOUTS } from '~~/shared/models/site-layout'

/**
 * A landing monta o caminho do print a partir da chave do layout. Virar um
 * layout novo para `true` em SITE_LAYOUT_PRONTO o põe no seletor da landing
 * sozinho, e sem o arquivo a página de venda mostraria imagem quebrada: o
 * TypeScript cobra o `alt`, mas não o .webp.
 */
describe('prints dos layouts na landing', () => {
  for (const l of SITE_LAYOUTS.filter((l) => SITE_LAYOUT_PRONTO[l])) {
    it.each(['pc', 'celular'])(`${l} tem o print de %s (SO=layouts node scripts/prints-landing.mjs)`, (tela) => {
      const arquivo = new URL(`../../public/moradi/layout-${l}-${tela}.webp`, import.meta.url)
      expect(existsSync(arquivo)).toBe(true)
    })
  }
})
