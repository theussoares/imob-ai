import type { LocacaoPortal, PapelPortal, ResumoLocacaoPortal } from '~~/shared/models/portal-gestao'
import { chaveLocacao, detalheDaChave, escolherLocacao, respostaVale } from '~~/shared/utils/portal-selecao'
import { classificarFalha, MENSAGEM_DE_FALHA } from '~~/shared/utils/session-error'

function unico(v: unknown): string {
  return String(Array.isArray(v) ? v[0] : (v ?? '')).trim()
}

/**
 * Chamada de detalhe em andamento, para quem pedir a MESMA locação de novo (o `trocar` e o `watch` do
 * layout disparam os dois) receber a mesma promessa em vez de uma segunda ida ao servidor. Não é
 * `useState`: a promessa não serializa, e só existe no cliente (o portal fala com o servidor com o token
 * do navegador, nunca no SSR).
 */
let emVoo: { chave: string; promessa: Promise<void> } | null = null
let sequencia = 0
/**
 * Geração da LISTA, separada da `sequencia` do detalhe. `limpar()` («Sair») a incrementa, e uma resposta
 * da lista que chega depois disso não pode repovoar o estado com os contratos de quem saiu; as buscas
 * também a incrementam ao sair, para a resposta mais antiga não sobrescrever a mais nova. Alternativa
 * descartada: reaproveitar `sequencia`, que também invalida o detalhe e o deixaria sem resposta à toa.
 */
let geracaoLista = 0

/**
 * Lista de locações do cliente, a selecionada e o detalhe dela no recorte do papel.
 *
 * A seleção mora na URL (`?l=L-2026-0001&p=inquilino`), e não num estado à parte, para o link copiado, o
 * botão voltar e o recarregar da página caírem na mesma locação e no mesmo papel. Alternativa descartada:
 * guardar a escolha no `localStorage` — voltaria sozinha numa locação encerrada, e a URL não diria qual.
 *
 * O estado é `useState` e é compartilhado: o layout carrega, e as páginas só leem. A seleção vem SEMPRE da
 * lista que o servidor devolveu (id + papel de um vínculo do cliente): um `?l=` que não está nela é
 * ignorado, e a conferência de verdade continua no servidor, que responde 404 a locação sem vínculo.
 */
export function usePortalLocacao() {
  const route = useRoute()
  const router = useRouter()

  const lista = useState<ResumoLocacaoPortal[]>('portal-locacoes', () => [])
  const detalheBruto = useState<LocacaoPortal | null>('portal-locacao-detalhe', () => null)
  const pendente = useState('portal-locacao-pendente', () => false)
  /** A lista já respondeu ao menos uma vez: separa «ainda carregando» de «nenhum contrato disponível». */
  const carregada = useState('portal-locacoes-carregada', () => false)
  /**
   * A última busca da lista falhou. `carregada` vira true mesmo na falha (a lista «respondeu»), e sem isto a
   * tela não separava «a lista veio vazia» (sem a flag `gestao`: nenhum contrato) de «a lista não veio» (rede).
   */
  const falhaLista = useState('portal-locacoes-falha', () => false)
  /** O servidor respondeu 404 ao detalhe: o vínculo caiu ou a locação saiu do alcance do cliente. */
  const indisponivel = useState('portal-locacao-indisponivel', () => false)
  const erro = useState('portal-locacao-erro', () => '')

  const selecionada = computed<ResumoLocacaoPortal | null>(() =>
    escolherLocacao(lista.value, unico(route.query.l), unico(route.query.p)),
  )
  // O que a tela lê é só o detalhe da chave selecionada (ver `detalheDaChave`); o bruto fica interno.
  const detalhe = computed(() => detalheDaChave(detalheBruto.value, chaveLocacao(selecionada.value)))

  async function carregarDetalhe(): Promise<void> {
    const sel = selecionada.value
    if (!sel) {
      detalheBruto.value = null
      indisponivel.value = false
      pendente.value = false
      return
    }
    const chave = `${sel.id}:${sel.papel}`
    if (emVoo?.chave === chave) return emVoo.promessa

    const minha = ++sequencia
    pendente.value = true
    indisponivel.value = false
    erro.value = ''
    const promessa = (async () => {
      try {
        const d = await portalFetch<LocacaoPortal>(`/api/portal/locacoes/${encodeURIComponent(sel.id)}`, {
          query: { papel: sel.papel },
        })
        // Troca de locação no meio da chamada: a resposta velha não pode sobrescrever a nova.
        if (minha === sequencia && respostaVale(chave, chaveLocacao(selecionada.value))) detalheBruto.value = d
      } catch (e) {
        if (minha !== sequencia || !respostaVale(chave, chaveLocacao(selecionada.value))) return
        detalheBruto.value = null
        const tipo = classificarFalha(e)
        if (tipo === 'nao_encontrado') indisponivel.value = true
        // Sessão caída já tem o aviso do layout (`usePortalSessionExpired`); repetir aqui seria ruído.
        else if (tipo !== 'sessao') erro.value = MENSAGEM_DE_FALHA[tipo]
      } finally {
        if (minha === sequencia) {
          pendente.value = false
          emVoo = null
        }
      }
    })()
    emVoo = { chave, promessa }
    return promessa
  }

  /** Busca a lista de novo e, em seguida, o detalhe da selecionada. */
  async function recarregar(): Promise<void> {
    pendente.value = true
    erro.value = ''
    const geracao = ++geracaoLista
    try {
      const nova = await portalFetch<ResumoLocacaoPortal[]>('/api/portal/locacoes')
      if (geracao === geracaoLista) lista.value = nova
      falhaLista.value = false
    } catch (e) {
      falhaLista.value = true
      const tipo = classificarFalha(e)
      if (tipo !== 'sessao') erro.value = MENSAGEM_DE_FALHA[tipo]
      pendente.value = false
      return
    } finally {
      carregada.value = true
    }
    // Recarregar é pedir dado novo (depois de enviar um comprovante, por exemplo): não aproveita uma
    // chamada que já estava no ar com o dado de antes.
    emVoo = null
    await carregarDetalhe()
  }

  /**
   * Refaz só a lista, em silêncio, para a marca de pendência de cada contrato acompanhar o que a pessoa acabou
   * de fazer (enviar comprovante, aceitar ou contestar vistoria). Não é `recarregar()`: ele liga `pendente`
   * (a tela pisca), refaz o detalhe e, se a rede falhar, marca erro e esconderia uma lista boa. Aqui a falha
   * é engolida e a lista antiga fica: marca velha por um instante custa menos que sumir com os contratos.
   */
  async function recarregarLista(): Promise<void> {
    const geracao = ++geracaoLista
    try {
      const nova = await portalFetch<ResumoLocacaoPortal[]>('/api/portal/locacoes')
      if (geracao === geracaoLista) lista.value = nova
    } catch {
      // Mantém a lista que já estava na tela.
    }
  }

  /**
   * Põe no lugar o detalhe que uma ação devolveu (o `confirmar` do comprovante devolve a locação já no recorte
   * do inquilino), sem outra ida ao servidor. Só se for da chave selecionada: a pessoa pode ter trocado de papel
   * enquanto o envio subia, e o recorte do inquilino não pode aparecer sob o rótulo de outro papel.
   */
  function substituirDetalhe(d: LocacaoPortal) {
    if (respostaVale(chaveLocacao(d), chaveLocacao(selecionada.value))) detalheBruto.value = d
  }

  /** Troca de locação e de papel pela URL e carrega o detalhe. */
  async function trocar(id: string, papel: PapelPortal): Promise<void> {
    await router.replace({ query: { ...route.query, l: id, p: papel } })
    await carregarDetalhe()
  }

  /**
   * Zera tudo. O estado é `useState` e sobrevive à navegação: sem isto, quem sai e deixa outra pessoa
   * entrar no mesmo aparelho (sem recarregar a página) veria, por um instante, as locações da anterior.
   */
  function limpar() {
    sequencia++
    geracaoLista++
    emVoo = null
    lista.value = []
    detalheBruto.value = null
    pendente.value = false
    carregada.value = false
    falhaLista.value = false
    indisponivel.value = false
    erro.value = ''
  }

  return { lista, selecionada, detalhe, trocar, recarregar, recarregarLista, carregarDetalhe, substituirDetalhe, limpar, pendente, carregada, falhaLista, indisponivel, erro }
}
