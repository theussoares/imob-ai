import { motivoDoBloqueio, type AcaoComRede } from '~~/shared/utils/portal-estados'

/**
 * Motivo pelo qual a ação está bloqueada agora, ou `null`. O botão usa `aria-disabled` e o texto em
 * `aria-describedby` (nunca `disabled`, que tira o botão do foco e deixa o motivo mudo), e o handler confere
 * este valor antes de agir, porque o navegador ainda entrega o clique.
 */
export function usePortalBloqueio(acao: AcaoComRede) {
  const { online } = usePortalConexao()
  const { expired } = usePortalSessionExpired()
  return computed(() => motivoDoBloqueio({ online: online.value, expirada: expired.value }, acao))
}

/** Bloqueio sem o motivo, para o que só precisa saber se esconde a barra de ação do pé. */
export function usePortalBloqueada() {
  const { online } = usePortalConexao()
  const { expired } = usePortalSessionExpired()
  return computed(() => !online.value || expired.value)
}
