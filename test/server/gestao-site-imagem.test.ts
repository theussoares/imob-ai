import { describe, expect, it } from 'vitest'
import { caminhoImagemSite, lerImagemSite, tipoPelosBytes } from '../../server/utils/gestao-site-imagem'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const dataUrl = (b: Buffer, tipo = 'png') => `data:image/${tipo};base64,${b.toString('base64')}`

describe('lerImagemSite', () => {
  it('aceita PNG (logo com fundo transparente é o caso de uso)', () => {
    const r = lerImagemSite({ alvo: 'logo-escura', url: dataUrl(PNG) })
    expect(r).toMatchObject({ ok: true, alvo: 'logo-escura', tipo: 'image/png', ext: 'png' })
  })

  // A ameaça: o cabeçalho do data URL é texto do cliente; o que vai para o bucket público são os bytes.
  it('confere os bytes, não o cabeçalho: SVG/HTML com cabeçalho de PNG é recusado', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    expect(lerImagemSite({ alvo: 'logo', url: dataUrl(svg) })).toMatchObject({ ok: false })
  })

  it('recusa SVG declarado e outros tipos', () => {
    expect(lerImagemSite({ alvo: 'logo', url: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' })).toMatchObject({ ok: false })
    expect(lerImagemSite({ alvo: 'logo', url: 'data:text/html;base64,PGI+' })).toMatchObject({ ok: false })
  })

  it('o tipo vem dos bytes: JPEG declarado como PNG sai como JPEG', () => {
    expect(lerImagemSite({ alvo: 'hero', url: dataUrl(JPG, 'png') })).toMatchObject({ ok: true, tipo: 'image/jpeg', ext: 'jpg' })
  })

  it('recusa alvo desconhecido e corpo inválido', () => {
    expect(lerImagemSite({ alvo: 'avatar', url: dataUrl(PNG) })).toMatchObject({ ok: false })
    expect(lerImagemSite(null)).toMatchObject({ ok: false })
    expect(lerImagemSite({ alvo: 'logo' })).toMatchObject({ ok: false })
  })

  it('respeita o teto por alvo: a logo não passa do que o hero passa', () => {
    const grande = Buffer.concat([PNG, Buffer.alloc(400_000)])
    expect(lerImagemSite({ alvo: 'logo', url: dataUrl(grande) })).toMatchObject({ ok: false })
    expect(lerImagemSite({ alvo: 'hero', url: dataUrl(grande) })).toMatchObject({ ok: true })
  })
})

describe('tipoPelosBytes / caminho', () => {
  it('WebP exige RIFF....WEBP', () => {
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP')])
    expect(tipoPelosBytes(webp)).toBe('image/webp')
    expect(tipoPelosBytes(Buffer.from('RIFF0000WAVE'))).toBeNull()
  })

  it('a pasta é o slug da sessão e o nome é único por instante', () => {
    expect(caminhoImagemSite('olmi', 'logo-escura', 1700, 'png')).toBe('olmi/logo-escura-1700.png')
  })
})
