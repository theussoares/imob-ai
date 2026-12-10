/**
 * Fase da abertura da Área do Cliente (spec 2026-12-02, «Abertura animada»), dividida entre o layout, que
 * toca a abertura, e o Início, que solta a entrada encadeada quando a luz começa a abrir a tela.
 *
 * Em `useState`, e não em `sessionStorage`: vale uma vez por carga da página, e a política de privacidade
 * lista o que o site guarda no navegador — uma marca a mais lá, por um efeito visual, pedia revisão dela.
 *
 * `pendente` é também o estado do HTML do servidor: o palco já sai no SSR, cobrindo a tela, para o Início
 * não piscar inteira antes de a abertura começar.
 */
export type FaseAbertura = 'pendente' | 'tocando' | 'saindo' | 'feita'

export function usePortalAbertura() {
  const fase = useState<FaseAbertura>('portal-abertura', () => 'pendente')
  /** O Início já entrou nesta carga: voltar a ela pelo menu não repete a cadeia. */
  const entrou = useState('portal-abertura-entrou', () => false)

  /** Depois de «Sair», o próximo login volta a zerar a fase; a abertura só toca de novo com `?bemvindo=1`. */
  function reiniciar() {
    fase.value = 'pendente'
    entrou.value = false
  }

  return { fase, entrou, reiniciar }
}
