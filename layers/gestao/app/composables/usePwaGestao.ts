import { urlIconeGestao } from '~~/shared/pwa-gestao-icone'
import { ESCOPO_GESTAO, deveLigarPwaGestao } from '~~/shared/pwa-workbox'
import { isAdminHost } from '~~/shared/utils/admin-host'
import { letraDoIcone, nomeCurto } from '~~/shared/utils/nome-curto'

const MANIFEST_GESTAO = '/gestao/manifest.webmanifest'
/** Marca o que este arquivo pôs no `<head>`, para tirar só isso ao desligar. */
const MARCA = 'data-pwa-gestao'

/**
 * Ícone e rótulo do iPhone, que não vêm do manifest de forma confiável: conforme a versão, o iOS usa o
 * manifest, o título da página ou um print dela, e pinta de preto o que for transparente. Com estas duas
 * tags ele usa o mesmo ícone (opaco) e o mesmo nome curto do Android.
 *
 * Entram e saem junto com o manifest, atrás da flag, e não no head fixo do /gestao: o «Adicionar à Tela de
 * Início» funciona em qualquer site, e sem a flag o atalho que ele cria deve continuar sendo o genérico.
 */
function porNoHead(nomeImobiliaria: string | null) {
  const tags: [string, Record<string, string>][] = [
    ['link', { rel: 'manifest', href: MANIFEST_GESTAO }],
    ['link', { rel: 'apple-touch-icon', href: urlIconeGestao('apple-180.png', letraDoIcone(nomeImobiliaria)) }],
    ['meta', { name: 'apple-mobile-web-app-title', content: nomeCurto(nomeImobiliaria) ?? 'Vistorias' }],
  ]
  for (const [tag, atributos] of tags) {
    const seletor = `${tag}[${MARCA}]${tag === 'link' ? `[rel="${atributos.rel}"]` : `[name="${atributos.name}"]`}`
    const el = document.head.querySelector(seletor) ?? document.head.appendChild(document.createElement(tag))
    el.setAttribute(MARCA, '')
    for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, v)
  }
}

/**
 * Liga ou desliga o app instalável do /gestao NESTE aparelho, conforme a flag de vistorias.
 *
 * `vistorias`: `true` liga; `false` (resposta do servidor) desliga; `null` (não se sabe, por exemplo sem rede)
 * não mexe em nada — desregistrar o SW por uma queda de rede apagaria o app offline justamente quando ele é
 * necessário.
 *
 * Feito aqui, depois da consulta autenticada, e não no HTML do servidor nem num plugin que roda em toda
 * página: a flag diz o que a imobiliária contratou e não pode ser lida de fora, e o manifest e o SW no HTML
 * valeriam para todo tenant que tem o gestão, com ou sem o módulo. O `<link rel="manifest">` entra no DOM
 * depois do carregamento; o Chrome e o «Adicionar à Tela de Início» do iOS leem o link na hora de instalar.
 *
 * Registro direto (`navigator.serviceWorker.register`) e não o `registerSW` do módulo: o do módulo usa o
 * escopo do config, que é o do painel (`/`). Um SW na raiz só pode governar um escopo MENOR que o próprio
 * caminho, e `/gestao/` é menor; o contrário não valeria.
 */
export async function sincronizarPwaGestao(
  vistorias: boolean | null,
  nomeImobiliaria: string | null = null,
  atualizacao?: AvisoDeVersao,
): Promise<void> {
  if (!import.meta.client || !('serviceWorker' in navigator)) return
  const { hostname, pathname, origin } = window.location

  if (deveLigarPwaGestao(hostname, pathname, vistorias === true)) {
    porNoHead(nomeImobiliaria)
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: ESCOPO_GESTAO })
      if (atualizacao) vigiarVersaoNova(reg, atualizacao)
    } catch (e) {
      // Em `pnpm dev` não há sw.js (o módulo só o gera no build): erro esperado, que não pode virar toast.
      console.warn('[pwa-gestao] SW não registrado', e)
    }
    return
  }

  if (vistorias !== false || isAdminHost(hostname)) return
  for (const el of document.head.querySelectorAll(`[${MARCA}]`)) el.remove()
  // Só o registro do /gestao/: o do painel (escopo `/`) mora em outro host, mas a conferência pelo escopo
  // exato é o que garante não tocar em outro SW desta origem.
  const reg = await navigator.serviceWorker.getRegistration(ESCOPO_GESTAO).catch(() => undefined)
  if (reg?.scope === `${origin}${ESCOPO_GESTAO}`) await reg.unregister()
}

// `usePwaUpdate` lido por quem chama, no setup: aqui já se passou por `await` e o contexto do Nuxt (useState) se perdeu.
type AvisoDeVersao = ReturnType<typeof usePwaUpdate>

let vigiado: ServiceWorkerRegistration | null = null

/**
 * Avisa quando há versão nova do app instalado e troca quando a pessoa pede.
 *
 * O SW serve o shell do /gestao do cache (`navigateFallback`) e não assume sozinho (`skipWaiting: false`,
 * `shared/pwa-workbox.ts`): sem isto, o deploy só chegava a quem fechasse o app de vez, duas vezes — uma para
 * baixar o SW novo, outra para ele assumir. No iPhone quase ninguém fecha o app; uma correção subiu e o
 * aparelho seguiu na versão anterior sem dar sinal. O painel tem o mesmo aviso por `registerSW`
 * (`app/plugins/pwa.client.ts`), que aqui não serve pelo escopo (ver acima); o estado é o mesmo
 * `usePwaUpdate`, então o aviso da tela é um só.
 */
function vigiarVersaoNova(reg: ServiceWorkerRegistration, estado: AvisoDeVersao) {
  if (vigiado === reg) return
  vigiado = reg
  // Só há o que trocar se esta página já roda sob um SW: na primeira instalação o «installed» não é versão nova.
  const avisar = () => {
    if (reg.waiting && navigator.serviceWorker.controller) estado.temAtualizacao.value = true
  }
  avisar()
  reg.addEventListener('updatefound', () => {
    const novo = reg.installing
    novo?.addEventListener('statechange', () => novo.state === 'installed' && avisar())
  })
  // Voltar ao app é quando alguém que deixou o app aberto desde ontem pode ter perdido o deploy.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => {})
  })
  estado.aplicarAtualizacao = async () => {
    estado.temAtualizacao.value = false
    const esperando = reg.waiting
    if (!esperando) return window.location.reload()
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
    // O sw.js gerado pelo workbox com `skipWaiting: false` escuta exatamente esta mensagem.
    esperando.postMessage({ type: 'SKIP_WAITING' })
  }
}
