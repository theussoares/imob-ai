import type { ResumoVistoriaPortal } from '~~/shared/models/portal-vistoria'

/**
 * Lista de vistorias da locação e papel selecionados. É ela que decide se o item «Vistorias» aparece no menu e
 * para onde vai o atalho da Visão geral.
 *
 * O cliente não lê a flag `vistorias`: o servidor responde 404 com a flag desligada (o mesmo 404 de locação
 * sem vínculo) e lista vazia ao fiador. Por isso «vazia ou falhou» esconde o menu, e só uma lista com algo
 * publicado o mostra. Alternativa descartada: um campo `vistorias` no detalhe da locação. Ele exigiria mexer no
 * recorte de `LocacaoPortal` e no guardrail dele para dizer uma coisa que esta chamada já diz. O custo é uma
 * chamada a mais por troca de locação.
 *
 * A chave guarda locação e papel. Uma resposta que chega depois de a pessoa trocar de locação é descartada,
 * como no detalhe (`usePortalLocacao`).
 */
export function usePortalVistorias() {
  const { selecionada } = usePortalLocacao()
  const estado = useState<{ chave: string; itens: ResumoVistoriaPortal[] } | null>('portal-vistorias', () => null)

  const chaveAtual = () => (selecionada.value ? `${selecionada.value.id}:${selecionada.value.papel}` : '')
  const itens = computed(() => (estado.value && estado.value.chave === chaveAtual() ? estado.value.itens : []))

  async function carregar(): Promise<void> {
    const sel = selecionada.value
    if (!sel) return void (estado.value = null)
    const chave = `${sel.id}:${sel.papel}`
    try {
      const r = await portalFetch<ResumoVistoriaPortal[]>(`/api/portal/locacoes/${encodeURIComponent(sel.id)}/vistorias`, {
        query: { papel: sel.papel },
      })
      if (chave === chaveAtual()) estado.value = { chave, itens: r }
    } catch {
      // 404 é «módulo desligado ou sem vínculo»; outra falha também só esconde o item do menu. As telas de
      // vistoria buscam por conta própria e mostram o erro onde ele importa.
      if (chave === chaveAtual()) estado.value = { chave, itens: [] }
    }
  }

  /** Sair zera, para quem entrar depois no mesmo aparelho não herdar a lista (mesma regra do layout). */
  const limpar = () => void (estado.value = null)

  return { itens, carregar, limpar }
}
