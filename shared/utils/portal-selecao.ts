import type { PapelPortal, ResumoLocacaoPortal } from '../models/portal-gestao'

/**
 * Regras de seleção da locação do portal, puras para serem testadas sem o Nuxt.
 *
 * A chave é `id:papel` e não só o id porque a mesma pessoa pode ser inquilina e fiadora da mesma locação,
 * com recortes diferentes: tratar só o id como identidade mostraria o recorte de um papel sob o rótulo do
 * outro.
 */
const PAPEIS: readonly PapelPortal[] = ['inquilino', 'proprietario', 'fiador']

export const chaveLocacao = (l: { id: string; papel: PapelPortal } | null | undefined): string =>
  l ? `${l.id}:${l.papel}` : ''

/**
 * A seleção sai SEMPRE da lista que o servidor devolveu: `l` ou `p` forjado na URL não abre papel que o
 * cliente não tem. Sem query válida, a primeira não encerrada; só encerradas (acesso de 90 dias depois do
 * fim do contrato), a primeira mesmo assim. `p` sem `l` restringe ao papel pedido.
 */
export function escolherLocacao(lista: readonly ResumoLocacaoPortal[], l: string, p: string): ResumoLocacaoPortal | null {
  if (!lista.length) return null
  const papel = PAPEIS.includes(p as PapelPortal) ? (p as PapelPortal) : null
  const pedida = papel ? lista.find((x) => x.id === l && x.papel === papel) : lista.find((x) => x.id === l)
  if (pedida) return pedida
  const doPapel = papel ? lista.filter((x) => x.papel === papel) : lista
  const base = doPapel.length ? doPapel : lista
  return base.find((x) => !x.encerrada) ?? base[0] ?? null
}

/**
 * O detalhe só vale para a chave que está selecionada. Trocar de papel ou de imóvel zera o que a tela lê
 * NA HORA, sem esperar a resposta: do contrário o menu já diz «Proprietário» enquanto o sino e as páginas
 * ainda mostram o recorte do inquilino, a mistura que o recorte por papel existe para impedir. Recarregar
 * a MESMA chave mantém o detalhe (a tela não pisca depois de enviar um comprovante).
 */
export function detalheDaChave<T extends { id: string; papel: PapelPortal }>(detalhe: T | null, chave: string): T | null {
  return detalhe && chave && chaveLocacao(detalhe) === chave ? detalhe : null
}

/** Resposta de uma chamada antiga, que chega depois de uma troca, é descartada. */
export const respostaVale = (pedida: string, atual: string): boolean => pedida !== '' && pedida === atual

/**
 * Papéis do cliente sem repetição, na ordem fixa inquilino → proprietário → fiador. A ordem da lista vem do
 * banco e mudaria a posição dos botões de perfil de uma visita para outra.
 */
export function papeisDaLista(lista: readonly ResumoLocacaoPortal[]): PapelPortal[] {
  return PAPEIS.filter((p) => lista.some((l) => l.papel === p))
}

/**
 * Para onde ir ao trocar de papel: a mesma locação, se ela existe no papel novo (inquilino que também é
 * fiador do mesmo contrato); senão a primeira não encerrada; senão a primeira. Compartilhada pelo seletor
 * do cabeçalho e pelos botões de perfil da Visão geral, para o mesmo clique levar ao mesmo lugar.
 */
export function alvoAoTrocarPapel(lista: readonly ResumoLocacaoPortal[], papel: PapelPortal, idAtual: string | undefined): ResumoLocacaoPortal | null {
  return (
    lista.find((l) => l.papel === papel && l.id === idAtual) ??
    lista.find((l) => l.papel === papel && !l.encerrada) ??
    lista.find((l) => l.papel === papel) ??
    null
  )
}
