/**
 * Menu lateral do /gestao recolhido (só ícones) ou aberto, no desktop. Fica no navegador (localStorage),
 * como o tema (`useGestaoTema`): é preferência deste aparelho, e o servidor não precisa dela.
 * Alternativa descartada: cookie — iria ao servidor a cada pedido sem uso nenhum lá, e a política de
 * privacidade (`app/pages/privacidade.vue`) diz que o painel só grava o cookie de sessão.
 *
 * Lido na criação, e não no `onMounted`: as rotas /gestao não renderizam no servidor, então ler logo
 * evita o menu abrir largo e encolher no primeiro quadro.
 */
const CHAVE = 'gestao_menu_recolhido'

export function useGestaoMenuRecolhido() {
  const recolhido = useState<boolean>('gestao-menu-recolhido', () => {
    if (!import.meta.client) return false
    try {
      return localStorage.getItem(CHAVE) === '1'
    } catch {
      return false
    }
  })

  function alternar() {
    recolhido.value = !recolhido.value
    try {
      if (recolhido.value) localStorage.setItem(CHAVE, '1')
      else localStorage.removeItem(CHAVE)
    } catch {
      // Armazenamento bloqueado: a escolha vale só até recarregar.
    }
  }

  return { recolhido, alternar }
}
