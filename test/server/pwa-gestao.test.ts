import { describe, expect, test } from 'vitest'
import { buildGestaoManifest, manifestDaPagina } from '~~/server/utils/pwa'
import { ESCOPO_GESTAO, SHELL_GESTAO, deveLigarPwaGestao, noGestao, workboxPwa } from '~~/shared/pwa-workbox'

/**
 * O app do vistoriador é o /gestao instalado no domínio PÚBLICO da imobiliária — o mesmo domínio do site
 * que o visitante e o Googlebot leem. As ameaças aqui são de vazamento de escopo: um service worker
 * controlando o site do cliente (serviria cache velho ao visitante), um manifest oferecendo «instalar» o
 * site público, e o fallback de navegação engolindo `/api/` (resposta de API trocada pelo HTML do shell) ou
 * o `/admin` do painel, que divide o mesmo sw.js.
 */
describe('manifest do gestão', () => {
  test('escopo e id em /gestao/: o app instalado não governa o site público', () => {
    const m = buildGestaoManifest('Olmi Imóveis', '#123456')
    expect(m.scope).toBe('/gestao/')
    expect(m.id).toBe('/gestao/')
    expect(m.start_url.startsWith(m.scope)).toBe(true)
    expect(m.display).toBe('standalone')
  })

  test('leva o nome da imobiliária e cai no genérico sem tenant', () => {
    expect(buildGestaoManifest('Olmi Imóveis', '#123456').name).toBe('Gestão · Olmi Imóveis')
    expect(buildGestaoManifest(null, '#0f3d38').name).toBe('Gestão')
    expect(buildGestaoManifest('  ', '#0f3d38').name).toBe('Gestão')
  })

  test('tem os ícones que a instalação exige', () => {
    const sizes = buildGestaoManifest('X', '#0f3d38').icons.map((i) => `${i.sizes}:${i.purpose}`)
    expect(sizes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']))
  })
})

describe('qual manifest a página declara no HTML do servidor', () => {
  test('site público não declara manifest, nem na home nem no /gestao', () => {
    // O do gestão entra pelo cliente, depois da flag: no HTML ele valeria para todo tenant com o gestão.
    expect(manifestDaPagina('imobiliaria.com.br', '/')).toBeNull()
    expect(manifestDaPagina('imobiliaria.com.br', '/imoveis/casa-1')).toBeNull()
    expect(manifestDaPagina('imobiliaria.com.br', '/gestao/vistorias')).toBeNull()
  })

  test('host de painel continua com o manifest do painel', () => {
    expect(manifestDaPagina('painel.imobiliaria.com.br', '/admin')).toBe('/manifest.webmanifest')
  })
})

describe('quando o /gestao liga o PWA no aparelho', () => {
  test('só com a flag de vistorias, só no caminho /gestao, nunca no host do painel', () => {
    expect(deveLigarPwaGestao('imobiliaria.com.br', '/gestao/vistorias', true)).toBe(true)
    expect(deveLigarPwaGestao('imobiliaria.com.br', '/gestao', true)).toBe(true)
    expect(deveLigarPwaGestao('imobiliaria.com.br', '/gestao/vistorias', false)).toBe(false)
    expect(deveLigarPwaGestao('imobiliaria.com.br', '/', true)).toBe(false)
    expect(deveLigarPwaGestao('imobiliaria.com.br', '/gestaox', true)).toBe(false)
    expect(deveLigarPwaGestao('painel.imobiliaria.com.br', '/gestao/vistorias', true)).toBe(false)
  })

  test('o caminho do gestão não casa prefixo solto', () => {
    expect(noGestao('/gestao')).toBe(true)
    expect(noGestao('/gestao/')).toBe(true)
    expect(noGestao('/gestaoteste')).toBe(false)
    expect(noGestao('/')).toBe(false)
  })
})

describe('regras de navegação do service worker', () => {
  const casa = (lista: RegExp[] | undefined, p: string) => (lista ?? []).some((r) => r.test(p))

  test('/api/ continua fora de qualquer fallback', () => {
    expect(casa(workboxPwa.navigateFallbackDenylist, '/api/gestao/vistorias')).toBe(true)
  })

  test('o shell do gestão só responde por navegação do /gestao', () => {
    expect(workboxPwa.navigateFallback).toBe(SHELL_GESTAO)
    expect(casa(workboxPwa.navigateFallbackAllowlist, '/gestao')).toBe(true)
    expect(casa(workboxPwa.navigateFallbackAllowlist, '/gestao/vistorias/v-1/campo')).toBe(true)
    // O painel registra o MESMO sw.js com escopo `/`: sem a allowlist, o /admin abriria o shell do gestão.
    expect(casa(workboxPwa.navigateFallbackAllowlist, '/admin')).toBe(false)
    expect(casa(workboxPwa.navigateFallbackAllowlist, '/')).toBe(false)
    expect(casa(workboxPwa.navigateFallbackAllowlist, '/gestaox')).toBe(false)
  })

  test('o shell está no escopo e vai para o precache pela chave sem index.html', () => {
    // O módulo grava `gestao/shell-offline/index.html` com a chave `gestao/shell-offline`; apontar o fallback
    // para o index.html derruba o SW na partida (`non-precached-url`), em silêncio.
    expect(SHELL_GESTAO.startsWith(ESCOPO_GESTAO)).toBe(true)
    expect(SHELL_GESTAO.endsWith('index.html')).toBe(false)
    expect(workboxPwa.globPatterns).toContain(`${SHELL_GESTAO.slice(1)}/index.html`)
    // HTML genérico fora do precache: só o shell, nenhuma página do site público.
    expect(workboxPwa.globPatterns.some((g) => g.includes('*') && g.includes('html'))).toBe(false)
  })

  test('nenhuma resposta de rede em cache e o SW novo espera o aviso', () => {
    expect(workboxPwa.runtimeCaching).toEqual([])
    expect(workboxPwa.skipWaiting).toBe(false)
    expect(workboxPwa.clientsClaim).toBe(false)
  })
})
