/**
 * Fase da abertura da Área do Cliente (spec 2026-12-02, «Abertura animada»), dividida entre o layout, que
 * toca a abertura, e a Visão geral, que solta a entrada encadeada quando a luz começa a abrir a tela.
 *
 * Em `useState`, e não em `sessionStorage`: vale uma vez por carga da página, e a política de privacidade
 * lista o que o site guarda no navegador — uma marca a mais lá, por um efeito visual, pedia revisão dela.
 *
 * `pendente` é também o estado do HTML do servidor: o palco já sai no SSR, cobrindo a tela, para a Visão
 * geral não piscar inteira antes de a abertura começar.
 */
export type FaseAbertura = 'pendente' | 'tocando' | 'saindo' | 'feita'

export function usePortalAbertura() {
  const fase = useState<FaseAbertura>('portal-abertura', () => 'pendente')
  /** A Visão geral já entrou nesta carga: voltar a ela pelo menu não repete a cadeia. */
  const entrou = useState('portal-abertura-entrou', () => false)

  /** Depois de «Sair», entrar de novo é uma nova chegada: a abertura volta a tocar. */
  function reiniciar() {
    fase.value = 'pendente'
    entrou.value = false
  }

  return { fase, entrou, reiniciar }
}
