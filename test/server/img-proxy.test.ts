import { describe, expect, test } from 'vitest'
import { imgProxyEnabledFor, isHotlink, parseImgPath, rewriteStorageUrls } from '~~/server/utils/img-proxy'

describe('parseImgPath', () => {
  test('aceita bucket público de imagem', () => {
    expect(parseImgPath('property-images/t/a@sm.webp')).toEqual({ bucket: 'property-images', objectPath: 't/a@sm.webp' })
  })
  test('recusa bucket interno e traversal', () => {
    expect(parseImgPath('gestao-docs/x.pdf')).toBeNull()
    expect(parseImgPath('property-images/../gestao-docs/x')).toBeNull()
    expect(parseImgPath('property-images')).toBeNull()
  })
})

describe('isHotlink', () => {
  test('referer de outro site é hotlink; do próprio host não', () => {
    expect(isHotlink({ referer: 'https://copia.com/x' }, 'demo.site.com')).toBe(true)
    expect(isHotlink({ referer: 'https://demo.site.com/x' }, 'demo.site.com')).toBe(false)
    expect(isHotlink({ referer: 'https://www.demo.com/' }, 'demo.site.com', ['www.demo.com'])).toBe(false)
  })
  test('sem referer só recusa cross-site de <img>; curl e prévia de link passam', () => {
    expect(isHotlink({}, 'a.com')).toBe(false)
    expect(isHotlink({ secFetchSite: 'cross-site', secFetchDest: 'image' }, 'a.com')).toBe(true)
    expect(isHotlink({ secFetchSite: 'none', secFetchDest: 'document' }, 'a.com')).toBe(false)
  })
})

describe('rewriteStorageUrls / imgProxyEnabledFor', () => {
  test('troca só o prefixo público do nosso Storage', () => {
    const t = '{"u":"https://x.supabase.co/storage/v1/object/public/property-images/a.webp","o":"https://outro.com/b.jpg"}'
    expect(rewriteStorageUrls(t, 'https://x.supabase.co')).toBe('{"u":"/img/property-images/a.webp","o":"https://outro.com/b.jpg"}')
  })
  test('lista vazia desliga', () => {
    expect(imgProxyEnabledFor('demo', '')).toBe(false)
    expect(imgProxyEnabledFor('demo', 'a, demo')).toBe(true)
  })
})
