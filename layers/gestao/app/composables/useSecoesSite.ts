import { SITE_SECTIONS, type SiteSection, type SiteSections } from '~~/shared/models/site-sections'
import { paraFalha } from '../services/clienteGestao'

interface RespostaSecoes {
  secoes: SiteSections
  liberadas: SiteSections
}

/**
 * Interruptores das seções do site (fase 3) na tela de Configurações.
 *
 * Fora do `GestaoRepository` de propósito: aquilo é o contrato mock/http do
 * painel operacional, e o mock não tem site público para ligar seção nenhuma.
 * Sem backend `http` a tela simplesmente não mostra o bloco (`disponivel`).
 */
export function useSecoesSite() {
  const http = useGestaoHttp()
  const api = useGestaoApi()
  const secoes = ref<SiteSections | null>(null)
  const liberadas = ref<SiteSections | null>(null)
  const salvando = ref(false)
  const erro = ref('')

  /** Só as liberadas aparecem: interruptor de seção não liberada seria promessa que o site não cumpre. */
  const oferecidas = computed<SiteSection[]>(() => SITE_SECTIONS.filter((s) => liberadas.value?.[s]))

  function aplicar(r: RespostaSecoes) {
    secoes.value = { ...r.secoes }
    liberadas.value = { ...r.liberadas }
  }

  async function carregar(): Promise<void> {
    if (!http) return
    try {
      aplicar(await api.get<RespostaSecoes>('/api/gestao/secoes-site'))
    } catch (e) {
      erro.value = paraFalha(e).erro
    }
  }

  async function salvar(): Promise<boolean> {
    if (!secoes.value) return false
    salvando.value = true
    erro.value = ''
    try {
      aplicar(await api.put<RespostaSecoes>('/api/gestao/secoes-site', { secoes: secoes.value }))
      return true
    } catch (e) {
      erro.value = paraFalha(e).erro
      return false
    } finally {
      salvando.value = false
    }
  }

  return { disponivel: http, secoes, oferecidas, salvando, erro, carregar, salvar }
}
