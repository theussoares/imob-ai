/**
 * Verdadeiro no celular (até 767 px, o mesmo corte de `PortalMenu`, que vira gaveta abaixo dele).
 *
 * No servidor é falso: não há viewport para medir, então o primeiro HTML sai na versão larga e o cliente
 * corrige na hidratação. Alternativa descartada: adivinhar pelo User-Agent no SSR. Acerta o primeiro
 * quadro, mas erra tablet e janela estreita de desktop, e a barra do pé aparece onde não devia.
 */
export function usePortalCelular() {
  return useMediaQuery('(max-width: 767px)')
}
