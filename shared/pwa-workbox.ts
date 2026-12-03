import { isAdminHost } from './utils/admin-host'

/**
 * Service worker do painel e do app do vistoriador (/gestao). Ver
 * docs/superpowers/specs/2026-09-09-pwa-painel-design.md e a Task 12 do plano de vistorias (spike offline).
 *
 * Mora fora do `nuxt.config.ts` para ser lido pelo teste em Node puro (`test/server/pwa-gestao.test.ts`):
 * as regras de navegação são o que impede o SW de servir o shell no lugar do `/api/` ou do `/admin`, e no
 * config elas só seriam conferidas num build de produção, que ninguém roda a cada mudança.
 *
 * Fora de `shared/utils/` de propósito: lá tudo vira auto-import do app e do servidor.
 */

/** Escopo do SW no domínio público: tudo o que o app instalado governa. Nada do site do cliente cai aqui. */
export const ESCOPO_GESTAO = '/gestao/'

/**
 * HTML do /gestao (SPA, `ssr: false`) pré-renderizado no build e guardado no precache: é o que abre o app
 * sem rede, em QUALQUER URL do /gestao, pelo `navigateFallback`. Pré-renderizar a própria tela de vistoria
 * (forma «a» do spike) foi descartado: o precache casa URL exata, e a vistoria tem id na URL — reabrir o
 * app direto nela, como o Android faz ao restaurar a última tela, dava erro de rede.
 */
export const SHELL_GESTAO = '/gestao/shell-offline'

export const noGestao = (path: string) => path === '/gestao' || path.startsWith(ESCOPO_GESTAO)

/**
 * Liga o PWA do gestão neste aparelho? Só no domínio público (no host do painel o /gestao não mora), só no
 * caminho /gestao e só com o módulo de vistorias ligado para a imobiliária. A flag é lida autenticada, no
 * cliente: no HTML do servidor o manifest e o SW valeriam para todo tenant com o gestão, e a flag diz o que a
 * imobiliária contratou, que não se lê de fora.
 */
export function deveLigarPwaGestao(hostname: string, path: string, vistoriasLigadas: boolean): boolean {
  return vistoriasLigadas && !isAdminHost(hostname) && noGestao(path)
}

export const workboxPwa = {
  // Sem isto o precache sai com 3 entradas (dois JSON de metadata e o
  // manifest) e NENHUM dos 89 arquivos de `_nuxt/` — o shell inteiro fica
  // de fora e o service worker não acelera nada. O default do módulo não
  // cobre js/css; foi preciso medir o build para descobrir.
  //
  // O HTML entra arquivo a arquivo, nunca `**/*.html`: só o shell do gestão, nenhuma página do site
  // público (que é SSR por tenant e não tem o que fazer num precache). O módulo troca o caminho do arquivo
  // pela chave sem `index.html`, que é a que o `navigateFallback` usa.
  globPatterns: ['**/*.{js,css,svg,png,ico,woff2}', `${SHELL_GESTAO.slice(1)}/index.html`],
  /**
   * Nenhuma resposta de API entra em cache, em nenhuma estratégia.
   *
   * O painel é dado autenticado e multi-tenant: uma resposta guardada volta
   * para outra sessão ou mostra um lead que já mudou de etapa. E `/api/`
   * ficaria coberto por qualquer regra de navegação que se adicione depois,
   * então o denylist é explícito em vez de implícito.
   */
  navigateFallbackDenylist: [/^\/api\//],
  /**
   * Toda navegação do /gestao responde com o shell do precache, COM ou sem rede (o Workbox não tenta a
   * rede antes). Hoje não se perde nada: o HTML do /gestao não tem dado do host, o tenant e o tema chegam
   * por `/api/tenant`. O custo aceito é o `runtimeConfig.public` congelado no build: trocar
   * `NUXT_PUBLIC_GESTAO_*` na Vercel passa a exigir redeploy para quem tem o app instalado.
   *
   * A alternativa sem esse custo (baixar o shell do servidor na instalação, forma «b2» do spike) foi
   * descartada enquanto o sw.js for um só: no host do painel o download de `/gestao/...` vira redirect para
   * `/admin`, e o painel guardaria a tela de login como shell do gestão.
   */
  navigateFallback: SHELL_GESTAO,
  // Obrigatória enquanto o painel registra este MESMO sw.js com escopo `/`: sem ela, o `/admin` abriria o
  // shell do gestão.
  navigateFallbackAllowlist: [/^\/gestao(\/|$)/],
  // Sem runtimeCaching: o Supabase (dados e Storage) é sempre rede. O
  // ganho do SW aqui é o shell, que é imutável por hash — dado de CRM não.
  // As fotos da vistoria esperando envio ficam no IndexedDB da fila, não em cache do SW.
  runtimeCaching: [],
  /**
   * `prompt` só vale se o SW novo esperar: com skipWaiting ele assume na
   * hora e a pessoa recebe código novo numa aba que ainda roda o antigo.
   * Quem decide a troca é o aviso na tela.
   */
  skipWaiting: false,
  clientsClaim: false,
  // Limpa precache de versões antigas — sem isso o Cache Storage cresce a
  // cada deploy.
  cleanupOutdatedCaches: true,
}
