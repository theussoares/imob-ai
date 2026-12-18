import type { FiltrosBusca } from '~~/shared/utils/classificados-rastreio'

const ENDPOINT = '/api/classificados/eventos'
/** Espera de `busca` e `aparicoes`: quem digita ou rola dispara dezenas de vezes por segundo. */
const DEBOUNCE_MS = 1500

/**
 * Rastreamento próprio dos classificados: um beacon por evento para
 * `/api/classificados/eventos`, sem cookie, sem `localStorage`, sem
 * `sessionStorage`, sem script de terceiro. A política de privacidade promete que
 * nada fica no aparelho; quem identifica o visitante é o servidor, com um hash
 * que muda todo dia.
 *
 * `sendBeacon` e não `fetch`: sobrevive ao descarregar a página (a abertura de
 * um anúncio que abre o WhatsApp em seguida) e não segura a navegação. Falha
 * é engolida: rastrear nunca pode quebrar a página.
 *
 * Só age no tenant dos classificados e no navegador. As aparições já enviadas
 * ficam em memória da página (um `Set`), e não em storage, para não contar de
 * novo o mesmo cartão a cada re-render; recarregar a página conta de novo, que
 * é o comportamento certo para "vezes que apareceu".
 */
const jaAparecidos = new Set<string>()

export function useClassificadosRastreio() {
  const tenant = useTenant()
  const ativo = () => import.meta.client && tenant.value?.classificados === true

  function enviar(corpo: Record<string, unknown>) {
    if (!ativo()) return
    try {
      navigator.sendBeacon?.(ENDPOINT, new Blob([JSON.stringify(corpo)], { type: 'application/json' }))
    } catch {
      /* rastreio é opcional */
    }
  }

  const debounced = (() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>()
    return (chave: string, fn: () => void) => {
      clearTimeout(timers.get(chave))
      timers.set(chave, setTimeout(fn, DEBOUNCE_MS))
    }
  })()

  return {
    /** Visita da rota. `origem` e `referencia` só valem na primeira (o servidor reduz ao slug e ao host). */
    visita(caminho: string, extra: { origem?: string; referencia?: string } = {}) {
      enviar({ tipo: 'visita', caminho, ...extra })
    },
    busca(filtros: FiltrosBusca | Record<string, unknown>, resultados: number) {
      debounced('busca', () => enviar({ tipo: 'busca', filtros, resultados }))
    },
    aparicoes(codigos: string[]) {
      const novos = codigos.filter((c) => !jaAparecidos.has(c))
      if (!novos.length) return
      debounced('aparicoes', () => {
        const lote = novos.filter((c) => !jaAparecidos.has(c))
        lote.forEach((c) => jaAparecidos.add(c))
        if (lote.length) enviar({ tipo: 'aparicao', codigos: lote.slice(0, 60) })
      })
    },
    abertura(codigo: string) {
      enviar({ tipo: 'abertura', codigo })
    },
    cadastro(etapa: 'inicio' | 'fotos' | 'concluido') {
      enviar({ tipo: `cadastro_${etapa}` })
    },
  }
}
