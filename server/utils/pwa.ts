import { isAdminHost } from '~~/shared/utils/admin-host'
import { SHELL_GESTAO } from '~~/shared/pwa-workbox'
import { COR_APP_GESTAO, urlIconeGestao } from '~~/shared/pwa-gestao-icone'
import { letraDoIcone, nomeCurto } from '~~/shared/utils/nome-curto'

/**
 * Caminhos que o navegador busca na RAIZ da origem por conta do PWA.
 *
 * Eles não são páginas, mas também não caem em nenhum dos prefixos que o
 * middleware do painel já libera (`/admin`, `/api/`, `/_`...). Sem esta lista,
 * `admin-host.ts` responderia 302 para `/admin` no lugar deles: o navegador
 * pediria o manifest e receberia HTML, e o registro do service worker falharia
 * — as duas coisas em silêncio, porque nada na tela do painel quebra por isso.
 *
 * O service worker precisa estar na raiz para poder controlar a origem inteira:
 * um SW servido de `/algum/lugar/sw.js` só governa `/algum/lugar/`.
 */
const PWA_PATHS = new Set(['/manifest.webmanifest', '/sw.js', '/registerSW.js'])

/** Prefixo dos runtimes que o Workbox emite junto do service worker. */
const WORKBOX_PREFIX = '/workbox-'

export function isPwaPath(path: string): boolean {
  return PWA_PATHS.has(path) || path.startsWith(WORKBOX_PREFIX)
}

/**
 * Manifest que o HTML do SERVIDOR declara nesta página, ou null.
 *
 * Só o painel. O do /gestao (`/gestao/manifest.webmanifest`) não sai daqui, mesmo sendo o mesmo domínio:
 * quem o põe na página é o cliente, depois de ler a flag de vistorias autenticado
 * (`shared/pwa-workbox.ts`). No HTML ele faria o navegador oferecer «instalar» o /gestao de todo tenant
 * com o gestão, com ou sem o módulo.
 */
export function manifestDaPagina(hostname: string, _path: string): string | null {
  return isAdminHost(hostname) ? '/manifest.webmanifest' : null
}

const ICONES = [
  { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  // Separado do "any" de propósito: o Android recorta até 20% de cada borda
  // para aplicar a máscara dele, e um ícone desenhado para a borda sai com o
  // conteúdo cortado. Este tem a área segura respeitada.
  { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
]

/** O rótulo embaixo do ícone é curto na tela inicial; o resto é cortado mesmo. */
const SHORT_NAME_MAX = 12

/**
 * Monta o manifest do painel.
 *
 * `name` é null quando o tenant não pôde ser resolvido (banco fora). Isso é um
 * estado de verdade, não um nome — a primeira versão usava a string 'Painel'
 * como sentinela e gerava "Painel de gestão de Painel" na descrição, além de
 * tratar errado uma imobiliária que por acaso se chamasse Painel.
 */
export function buildPanelManifest(name: string | null, themeColor: string) {
  const nome = name?.trim() || null
  const curto = nome && nome.length > SHORT_NAME_MAX ? nome.slice(0, SHORT_NAME_MAX).trim() : nome

  return {
    // Explícito para não depender do default (que é o start_url): assim mudar o
    // start_url um dia não faz o navegador tratar como se fosse outro app.
    id: '/admin',
    name: nome ? `Painel · ${nome}` : 'Painel',
    short_name: curto || 'Painel',
    description: nome ? `Painel de gestão de ${nome}` : 'Painel de gestão',
    lang: 'pt-BR',
    dir: 'ltr',
    start_url: '/admin',
    // A origem inteira é o painel (admin-host.ts manda o resto para /admin),
    // então o escopo é a raiz — não `/admin/`.
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: themeColor,
    icons: ICONES,
  }
}

/**
 * Manifest do app do vistoriador: o /gestao instalado no domínio público da imobiliária.
 *
 * App separado do painel (outro `id`), porque mora em outra origem e governa só `/gestao/`: o escopo na raiz
 * faria o site público do cliente abrir dentro da janela do app. O `start_url` é a lista de vistorias, e não
 * `/gestao/`: o app existe para a vistoria, e o vistoriador (o perfil que o instala) só tem essa tela — o
 * middleware o mandaria para lá de qualquer jeito, depois de um salto a mais sem rede.
 *
 * O rótulo na tela de início (`short_name`) é o nome curto da imobiliária, e o ícone é a prancheta com a
 * letra dele (`server/utils/gestao-icone.ts`): o ícone diz o que o app é, o rótulo diz de quem. Até 12/2026
 * eram «Gestão» e o «M» do painel, iguais em todo tenant, e quem atende duas imobiliárias não tinha como
 * separar os dois apps.
 *
 * `theme_color` é o preto do app, e não a cor da imobiliária: ela pintava a barra de status por cima de uma
 * tela preta, branca e amarela, que é o tema do /gestao em todo tenant. Com o app aberto quem manda na barra
 * é o `<meta name="theme-color">` da página, por isso `app/app.vue` usa a mesma cor nas rotas do /gestao.
 */
export function buildGestaoManifest(name: string | null) {
  const nome = name?.trim() || null
  const letra = letraDoIcone(nome)
  return {
    id: '/gestao/',
    name: nome ? `${nome} · Vistorias` : 'Vistorias',
    short_name: nomeCurto(nome) ?? 'Vistorias',
    description: nome ? `Vistorias e contratos de ${nome}` : 'Vistorias e contratos',
    lang: 'pt-BR',
    dir: 'ltr',
    start_url: '/gestao/vistorias',
    scope: '/gestao/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: COR_APP_GESTAO,
    icons: [
      { src: urlIconeGestao('192.png', letra), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: urlIconeGestao('512.png', letra), sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: urlIconeGestao('maskable-512.png', letra), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}

/** O shell é pré-renderizado no build, sem host de cliente: não pode depender do tenant (nem do banco). */
export const ehShellGestao = (path: string) => path === SHELL_GESTAO
