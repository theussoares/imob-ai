/**
 * Estado da rede da Área do Cliente.
 *
 * Começa `true` e só lê `navigator.onLine` em `iniciar` (chamado no `onMounted`): no servidor não há
 * `navigator`, e ler antes da hidratação faria uma página aberta sem sinal renderizar diferente do HTML do
 * servidor. Alternativa descartada: inicializar com `navigator.onLine` no setup, que gera aviso de hidratação.
 * Nada é gravado no navegador.
 */
export function usePortalConexao() {
  const online = useState('portal-online', () => true)

  function iniciar(): () => void {
    const ligar = () => { online.value = true }
    const desligar = () => { online.value = false }
    online.value = navigator.onLine
    window.addEventListener('online', ligar)
    window.addEventListener('offline', desligar)
    return () => {
      window.removeEventListener('online', ligar)
      window.removeEventListener('offline', desligar)
    }
  }

  return { online, iniciar }
}
