import type { LocacaoPortal, PapelPortal, ResumoLocacaoPortal } from '~~/shared/models/portal-gestao'
import { classificarFalha, MENSAGEM_DE_FALHA } from '~~/shared/utils/session-error'

const PAPEIS: readonly PapelPortal[] = ['inquilino', 'proprietario', 'fiador']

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
  const detalhe = useState<LocacaoPortal | null>('portal-locacao-detalhe', () => null)
  const pendente = useState('portal-locacao-pendente', () => false)
  /** A lista já respondeu ao menos uma vez: separa «ainda carregando» de «nenhum contrato disponível». */
  const carregada = useState('portal-locacoes-carregada', () => false)
  /** O servidor respondeu 404 ao detalhe: o vínculo caiu ou a locação saiu do alcance do cliente. */
  const indisponivel = useState('portal-locacao-indisponivel', () => false)
  const erro = useState('portal-locacao-erro', () => '')

  const selecionada = computed<ResumoLocacaoPortal | null>(() => {
    if (!lista.value.length) return null
    const id = unico(route.query.l)
    const papel = unico(route.query.p)
    const pedida = PAPEIS.includes(papel as PapelPortal)
      ? lista.value.find((l) => l.id === id && l.papel === papel)
      : lista.value.find((l) => l.id === id)
    // Sem query válida: a primeira não encerrada. Só há encerradas (cliente de contrato que acabou, dentro
    // dos 90 dias de acesso): abre a primeira mesmo assim, que é o que ele veio consultar.
    return pedida ?? lista.value.find((l) => !l.encerrada) ?? lista.value[0] ?? null
  })

  async function carregarDetalhe(): Promise<void> {
    const sel = selecionada.value
    if (!sel) {
      detalhe.value = null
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
        if (minha === sequencia) detalhe.value = d
      } catch (e) {
        if (minha !== sequencia) return
        detalhe.value = null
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
    try {
      lista.value = await portalFetch<ResumoLocacaoPortal[]>('/api/portal/locacoes')
    } catch (e) {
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
    emVoo = null
    lista.value = []
    detalhe.value = null
    pendente.value = false
    carregada.value = false
    indisponivel.value = false
    erro.value = ''
  }

  return { lista, selecionada, detalhe, trocar, recarregar, carregarDetalhe, limpar, pendente, carregada, indisponivel, erro }
}
