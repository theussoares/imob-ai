/**
 * Fila do aparelho do vistoriador: o que foi feito sem rede espera aqui até o servidor aceitar. Regras puras;
 * quem guarda (IndexedDB) e quem envia (rede) ficam em `app/services/filaVistoriaIdb.ts` e
 * `app/composables/useFilaVistoria.ts`.
 *
 * A regra que molda tudo: **recusa definitiva não apaga nada**. Uma foto recusada porque a vistoria foi
 * publicada ou reatribuída no meio é prova que só existe neste aparelho; ela sai da fila ativa (insistir não
 * muda a resposta) e vai para `retidos`, de onde só sai por escolha explícita do vistoriador. A alternativa
 * de descartar na recusa era mais simples e perdia, em silêncio, a foto que poderia resolver uma disputa.
 *
 * O laudo é sincronizado inteiro, com a versão que o aparelho leu (sem mescla por item, decisão da spec):
 * o servidor responde 409 se alguém gravou antes, e o conflito fica retido até o vistoriador escolher entre
 * a cópia dele e a do servidor. Escolher sozinho por «a mais nova» sobrescreveria a revisão da gestão.
 */

/** Recusas que o servidor marca em `data.motivo` (ver `server/utils/gestao-vistoria-midias.ts`). */
export type MotivoRecusa = 'sem_direito' | 'publicada' | 'locacao_encerrada' | 'id_em_uso' | 'formato'
/** O que retém um item: uma recusa definitiva, ou o 409 de versão do laudo. */
export type MotivoRetencao = MotivoRecusa | 'conflito'

const MOTIVOS_DEFINITIVOS: readonly string[] = ['sem_direito', 'publicada', 'locacao_encerrada', 'id_em_uso', 'formato'] satisfies MotivoRecusa[]
export const ehMotivoRecusa = (m: unknown): m is MotivoRecusa => typeof m === 'string' && MOTIVOS_DEFINITIVOS.includes(m)

/**
 * `dono`: o membro que enfileirou. O IndexedDB é da origem, não do usuário: num aparelho compartilhado, quem
 * entra depois herdaria a fila de quem saiu e a enviaria com o próprio token — autoria trocada nas fotos e,
 * se for a gestão, o rascunho do vistoriador por cima da revisão, sem conflito (a gestão grava em
 * `em_revisao`). Apagar a fila no «sair» resolveria isso perdendo as fotos que ainda não subiram.
 */
type Agenda = { vistoriaId: string; dono: string; tentativas: number; proximaEm: number }
export type ItemMidia = Agenda & { tipo: 'midia'; midiaId: string }
/**
 * `revisao` conta as edições locais: o laudo enviado é lido do rascunho na hora do envio, e uma edição feita
 * enquanto o envio estava no ar precisa continuar na fila depois do 200 — com a versão nova como base, ou ela
 * voltaria como conflito consigo mesma.
 */
export type ItemLaudo = Agenda & { tipo: 'laudo'; versaoBase: number; revisao: number }
export type ItemFila = ItemMidia | ItemLaudo
export type Retido = { item: ItemFila; motivo: MotivoRetencao; em: number }
export type EstadoFila = { fila: ItemFila[]; retidos: Retido[] }

export type Resposta = { ok: true; versao?: number } | { ok: false; status: number; motivo?: MotivoRecusa }

export type ChaveItem = { tipo: 'midia'; midiaId: string } | { tipo: 'laudo'; vistoriaId: string }

const ATRASO_BASE_MS = 5_000
/** Teto da espera: com 5 minutos, uma vistoria feita no subsolo sobe poucos minutos depois de achar sinal. */
export const ATRASO_MAX_MS = 5 * 60_000
const atraso = (tentativas: number) => Math.min(2 ** tentativas * ATRASO_BASE_MS, ATRASO_MAX_MS)

export const filaVazia = (): EstadoFila => ({ fila: [], retidos: [] })

const mesmaChave = (a: ItemFila, b: ChaveItem) =>
  a.tipo === b.tipo && (a.tipo === 'midia' ? a.midiaId === (b as ItemMidia).midiaId : a.vistoriaId === (b as ItemLaudo).vistoriaId)

export function enfileirarMidia(e: EstadoFila, m: { midiaId: string; vistoriaId: string; dono: string }, agora: number): EstadoFila {
  const chave = { tipo: 'midia', midiaId: m.midiaId } as const
  if (e.fila.some((i) => mesmaChave(i, chave)) || e.retidos.some((r) => mesmaChave(r.item, chave))) return e
  return { ...e, fila: [...e.fila, { tipo: 'midia', ...m, tentativas: 0, proximaEm: agora }] }
}

/**
 * Uma entrada de laudo por vistoria. Reenfileirar só conta a edição: a base continua a da primeira edição não
 * enviada (é sobre ela que o servidor vai conferir), e a espera de uma falha anterior é mantida.
 *
 * Com o conflito retido, a edição fica só no rascunho local: enfileirar de novo passaria por cima da escolha
 * que o vistoriador ainda não fez.
 */
export function enfileirarLaudo(e: EstadoFila, l: { vistoriaId: string; versaoBase: number; dono: string }, agora: number): EstadoFila {
  const chave = { tipo: 'laudo', vistoriaId: l.vistoriaId } as const
  if (e.retidos.some((r) => mesmaChave(r.item, chave))) return e
  const atual = e.fila.find((i): i is ItemLaudo => mesmaChave(i, chave))
  if (atual) return { ...e, fila: e.fila.map((i) => (i === atual ? { ...atual, revisao: atual.revisao + 1 } : i)) }
  return { ...e, fila: [...e.fila, { tipo: 'laudo', ...l, revisao: 0, tentativas: 0, proximaEm: agora }] }
}

/**
 * O próximo a enviar entre os vencidos: mídia antes do laudo, por ordem de entrada. Mídia em espera não
 * segura o laudo — uma foto que falha sempre não pode prender o laudo inteiro no aparelho.
 */
export function proximo(e: EstadoFila, agora: number, dono: string): ItemFila | null {
  const vencidos = e.fila.filter((i) => i.dono === dono && i.proximaEm <= agora)
  return vencidos.find((i) => i.tipo === 'midia') ?? vencidos[0] ?? null
}

export function aplicarResposta(e: EstadoFila, enviado: ItemFila, r: Resposta, agora: number): { estado: EstadoFila; aviso?: MotivoRetencao } {
  // Procurado de novo: entre o envio e a resposta o item pode ter sido editado (laudo) ou descartado.
  const atual = e.fila.find((i) => mesmaChave(i, enviado))
  if (!atual) return { estado: e }
  const sem = e.fila.filter((i) => i !== atual)

  if (r.ok) {
    if (atual.tipo === 'laudo' && enviado.tipo === 'laudo' && atual.revisao > enviado.revisao) {
      const seguinte: ItemLaudo = { ...atual, versaoBase: r.versao ?? atual.versaoBase, tentativas: 0, proximaEm: agora }
      return { estado: { ...e, fila: e.fila.map((i) => (i === atual ? seguinte : i)) } }
    }
    return { estado: { ...e, fila: sem } }
  }

  const motivo: MotivoRetencao | undefined = r.motivo ?? (atual.tipo === 'laudo' && r.status === 409 ? 'conflito' : undefined)
  if (motivo) return { estado: { fila: sem, retidos: [...e.retidos, { item: atual, motivo, em: agora }] }, aviso: motivo }

  // Rede, 5xx (inclusive o 500 da corrida com o trigger da 0066, que na tentativa seguinte vira 409 com
  // motivo) e 4xx sem motivo, como «o arquivo não chegou ao Storage»: tenta de novo, cada vez mais devagar.
  const reagendado = { ...atual, tentativas: atual.tentativas + 1, proximaEm: agora + atraso(atual.tentativas) }
  return { estado: { ...e, fila: e.fila.map((i) => (i === atual ? reagendado : i)) } }
}

/**
 * «Manter a minha» devolve o laudo à fila sobre a versão que o servidor tem agora (o próximo envio
 * sobrescreve a do servidor, por escolha de quem viu as duas). «Usar a do servidor» só tira o retido: trocar
 * o rascunho local pelo laudo do servidor é de quem chama.
 */
export function resolverConflito(
  e: EstadoFila,
  vistoriaId: string,
  escolha: { escolha: 'minha'; versaoServidor: number; dono: string } | { escolha: 'servidor' },
  agora: number,
): EstadoFila {
  const chave = { tipo: 'laudo', vistoriaId } as const
  const retidos = e.retidos.filter((r) => !(r.motivo === 'conflito' && mesmaChave(r.item, chave)))
  if (escolha.escolha === 'servidor') return { ...e, retidos }
  const item: ItemLaudo = { tipo: 'laudo', vistoriaId, dono: escolha.dono, versaoBase: escolha.versaoServidor, revisao: 0, tentativas: 0, proximaEm: agora }
  return { fila: [...e.fila.filter((i) => !mesmaChave(i, chave)), item], retidos }
}

/** Só por escolha explícita do vistoriador (a tela pede confirmação): é o único caminho que apaga uma cópia. */
export function descartarRetido(e: EstadoFila, chave: ChaveItem): EstadoFila {
  return { ...e, retidos: e.retidos.filter((r) => !mesmaChave(r.item, chave)) }
}

/**
 * «Enviar para revisão» e «Publicar» esperam a fila da vistoria zerar, retidos inclusive: a gestão revisaria
 * um laudo sem as fotos que ainda estão no aparelho, e uma recusa definitiva pede decisão antes.
 */
export function podeFinalizar(e: EstadoFila, vistoriaId: string): boolean {
  return !e.fila.some((i) => i.vistoriaId === vistoriaId) && !e.retidos.some((r) => r.item.vistoriaId === vistoriaId)
}

export function pendentes(e: EstadoFila, vistoriaId: string): { midias: number; laudo: boolean; retidos: number } {
  const daVistoria = e.fila.filter((i) => i.vistoriaId === vistoriaId)
  return {
    midias: daVistoria.filter((i) => i.tipo === 'midia').length,
    laudo: daVistoria.some((i) => i.tipo === 'laudo'),
    retidos: e.retidos.filter((r) => r.item.vistoriaId === vistoriaId).length,
  }
}

/**
 * A versão do servidor sobre a qual a edição nova foi feita. Com edição pendente, é a base dela (o servidor
 * confere sobre a versão que o vistoriador viu ao começar). Sem pendência, a mais nova entre a que a tela leu
 * e a que o aparelho recebeu no último envio: a tela não relê o servidor a cada sincronização, e a versão dela
 * ficaria para trás — o vistoriador entraria em conflito consigo mesmo.
 */
export function baseDoLaudo(rascunho: { versao: number } | null, pendente: boolean, versaoDaTela: number): number {
  if (!rascunho) return versaoDaTela
  return pendente ? rascunho.versao : Math.max(rascunho.versao, versaoDaTela)
}

/**
 * O sinal voltou (`online`): tudo fica vencido agora, com as tentativas preservadas. A espera crescente é para
 * não martelar servidor com erro; sem rede ela só acumulou minutos, e o sinal na porta do prédio pode durar
 * menos que o resto da espera.
 */
export const sinalVoltou = (e: EstadoFila, agora: number): EstadoFila => ({ ...e, fila: e.fila.map((i) => (i.proximaEm > agora ? { ...i, proximaEm: agora } : i)) })
