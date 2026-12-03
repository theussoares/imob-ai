import { ESCOPO_GESTAO, deveLigarPwaGestao } from '~~/shared/pwa-workbox'
import { isAdminHost } from '~~/shared/utils/admin-host'

const MANIFEST_GESTAO = '/gestao/manifest.webmanifest'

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
export async function sincronizarPwaGestao(vistorias: boolean | null): Promise<void> {
  if (!import.meta.client || !('serviceWorker' in navigator)) return
  const { hostname, pathname, origin } = window.location

  if (deveLigarPwaGestao(hostname, pathname, vistorias === true)) {
    if (!document.querySelector(`link[rel="manifest"][href="${MANIFEST_GESTAO}"]`)) {
      const link = document.createElement('link')
      link.rel = 'manifest'
      link.href = MANIFEST_GESTAO
      document.head.appendChild(link)
    }
    try {
      await navigator.serviceWorker.register('/sw.js', { scope: ESCOPO_GESTAO })
    } catch (e) {
      // Em `pnpm dev` não há sw.js (o módulo só o gera no build): erro esperado, que não pode virar toast.
      console.warn('[pwa-gestao] SW não registrado', e)
    }
    return
  }

  if (vistorias !== false || isAdminHost(hostname)) return
  document.querySelector(`link[rel="manifest"][href="${MANIFEST_GESTAO}"]`)?.remove()
  // Só o registro do /gestao/: o do painel (escopo `/`) mora em outro host, mas a conferência pelo escopo
  // exato é o que garante não tocar em outro SW desta origem.
  const reg = await navigator.serviceWorker.getRegistration(ESCOPO_GESTAO).catch(() => undefined)
  if (reg?.scope === `${origin}${ESCOPO_GESTAO}`) await reg.unregister()
}
