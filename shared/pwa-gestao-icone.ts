/**
 * Endereços e cor do ícone do app de vistoria, lidos pelo manifest (servidor) e pelo `apple-touch-icon` que
 * `usePwaGestao` põe na página (cliente). O desenho mora em `server/utils/gestao-icone.ts`.
 *
 * Fora de `shared/utils/` pelo mesmo motivo de `pwa-workbox.ts`: lá tudo vira auto-import do app e do
 * servidor, e isto só interessa a poucos arquivos.
 */

/**
 * Preto do app (`--brand` de `gestao-tema.css`): fundo do ícone, `theme_color` do manifest e o
 * `<meta name="theme-color">` das páginas do /gestao (`app/app.vue`).
 */
export const COR_APP_GESTAO = '#17171a'

export type FormaIcone = 'any' | 'maskable' | 'apple'

/** Arquivos servidos por `server/routes/gestao/icone/[arquivo].get.ts`. */
export const ICONES_GESTAO_ARQUIVOS = {
  '192.png': { tamanho: 192, forma: 'any' },
  '512.png': { tamanho: 512, forma: 'any' },
  'maskable-512.png': { tamanho: 512, forma: 'maskable' },
  // 180 é o tamanho que o iPhone usa na tela de início; ele reduz para os outros lugares.
  'apple-180.png': { tamanho: 180, forma: 'apple' },
} as const satisfies Record<string, { tamanho: number; forma: FormaIcone }>

export type ArquivoIconeGestao = keyof typeof ICONES_GESTAO_ARQUIVOS

export const ehArquivoIconeGestao = (nome: string | undefined): nome is ArquivoIconeGestao =>
  !!nome && Object.hasOwn(ICONES_GESTAO_ARQUIVOS, nome)

/**
 * URL do ícone, com a letra na query.
 *
 * A rota não lê o `v`. Ele só serve para mudar a URL quando a letra muda, ou seja, quando a imobiliária
 * troca de nome: o navegador e a CDN guardam o ícone por URL, e o Android só atualiza o ícone instalado
 * quando a lista de ícones do manifest muda.
 */
export function urlIconeGestao(arquivo: ArquivoIconeGestao, letra: string | null): string {
  return `/gestao/icone/${arquivo}?v=${letra ?? '0'}`
}
