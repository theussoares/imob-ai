/**
 * Verdadeiro no celular (até 767 px, o mesmo corte de `PortalMenu`, que some abaixo dele).
 *
 * Falso até montar: no cliente `useMediaQuery` já vale true no render de hidratação, e isso divergiria do
 * HTML do servidor (sem viewport para medir, sai na versão larga), dando mismatch no `<Teleport :disabled>`
 * do `PortalBarraAcao`. `useMounted` segura o false até depois da hidratação. Alternativa descartada: adivinhar
 * pelo User-Agent no SSR, que acerta o primeiro quadro mas erra tablet e janela estreita de desktop.
 */
export function usePortalCelular() {
  const montado = useMounted()
  const estreita = useMediaQuery('(max-width: 767px)')
  return computed(() => montado.value && estreita.value)
}
