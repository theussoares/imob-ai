import { describe, expect, test } from 'vitest'
import { buildGestaoManifest, manifestDaPagina } from '~~/server/utils/pwa'
import { ICONES_GESTAO_ARQUIVOS, ehArquivoIconeGestao } from '~~/shared/pwa-gestao-icone'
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
    const m = buildGestaoManifest('Imobiliária Exemplo')
    expect(m.scope).toBe('/gestao/')
    expect(m.id).toBe('/gestao/')
    expect(m.start_url.startsWith(m.scope)).toBe(true)
    expect(m.display).toBe('standalone')
  })

  test('o rótulo é o nome curto da imobiliária, e cai no genérico sem tenant', () => {
    // O rótulo era «Gestão» em todo tenant: quem atende duas imobiliárias via dois apps iguais.
    const m = buildGestaoManifest('Imobiliária Exemplo')
    expect(m.short_name).toBe('Exemplo')
    expect(m.name).toBe('Imobiliária Exemplo · Vistorias')
    expect(buildGestaoManifest(null).short_name).toBe('Vistorias')
    expect(buildGestaoManifest('  ').name).toBe('Vistorias')
  })

  test('tem os ícones que a instalação exige, todos do gestão e não os do painel', () => {
    const icons = buildGestaoManifest('Imobiliária Exemplo').icons
    expect(icons.map((i) => `${i.sizes}:${i.purpose}`)).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']))
    // O «M» de public/pwa-*.png é o ícone do painel. Dividir o arquivo deixava os dois apps idênticos lado a lado.
    for (const i of icons) expect(i.src.startsWith('/gestao/icone/')).toBe(true)
  })

  test('a URL do ícone muda quando a letra muda, para o Android trocar o ícone instalado', () => {
    const exemplo = buildGestaoManifest('Imobiliária Exemplo').icons[0]!.src
    const modelo = buildGestaoManifest('Casa Modelo Imóveis').icons[0]!.src
    expect(exemplo).toContain('v=E')
    expect(modelo).toContain('v=C')
  })

  test('a barra de status é o preto do app, não a cor da imobiliária', () => {
    expect(buildGestaoManifest('Imobiliária Exemplo').theme_color).toBe('#17171a')
  })
})

describe('arquivos de ícone do gestão', () => {
  test('a rota só serve os nomes conhecidos', () => {
    expect(ehArquivoIconeGestao('192.png')).toBe(true)
    expect(ehArquivoIconeGestao('apple-180.png')).toBe(true)
    // `hasOwn`, e não `in`: «toString» casaria com o protótipo e a rota tentaria desenhar um ícone undefined.
    expect(ehArquivoIconeGestao('toString')).toBe(false)
    expect(ehArquivoIconeGestao('../pwa-512.png')).toBe(false)
    expect(ehArquivoIconeGestao(undefined)).toBe(false)
  })

  test('todo arquivo que o manifest cita existe na rota', () => {
    for (const i of buildGestaoManifest('Imobiliária Exemplo').icons) {
      const arquivo = i.src.replace('/gestao/icone/', '').split('?')[0]
      expect(ehArquivoIconeGestao(arquivo)).toBe(true)
      expect(`${ICONES_GESTAO_ARQUIVOS[arquivo as keyof typeof ICONES_GESTAO_ARQUIVOS].tamanho}`).toBe(i.sizes.split('x')[0])
    }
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
