/**
 * Sinaliza que a sessão do PORTAL caiu.
 *
 * Estado separado do `useSessionExpired` do painel de propósito: as duas
 * sessões coexistem no mesmo navegador, e um estado compartilhado faria o aviso
 * do painel aparecer para o cliente (e vice-versa) — anunciando a existência de
 * uma tela que não é dele.
 *
 * Como no painel, o aviso NÃO leva ao login sozinho: quem estava lendo um
 * documento perderia o lugar, e a sessão já está morta de qualquer jeito.
 * Ao entrar de novo, o login leva de volta à tela de onde a pessoa saiu (`?volta=`).
 */
export function usePortalSessionExpired() {
  const expired = useState('portal-session-expired', () => false)

  return {
    expired,
    flag: () => {
      expired.value = true
    },
    /**
     * O caminho entra por parâmetro, e não por `useRoute()` aqui dentro, porque `flag()` é chamado fora de
     * `setup` (pelo `portalFetch`), onde `useRoute` não vale. Quem chama (o layout) já tem a rota.
     */
    async reconnect(caminhoAtual: string) {
      const { signOut } = usePortalAuth()
      await signOut()
      expired.value = false
      await navigateTo(loginDaSessaoExpirada(caminhoAtual))
    },
  }
}
