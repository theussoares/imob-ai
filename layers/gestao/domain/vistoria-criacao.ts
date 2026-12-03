/**
 * Quando uma vistoria nova pode nascer numa locação, e de que laudo. Uma regra só para o servidor e o demo: o
 * mock tinha a sua cópia de «uma por tipo» e da escolha da entrada, e cópia de regra é como o demo passa a
 * aceitar o que a produção recusa.
 */
import type { EstadoVistoria, LaudoVistoria, TipoVistoria, VistoriaModulo } from './types'
import { laudoSaidaDe, laudoVigente } from './vistoria-laudo'
import { laudoPadrao } from './vistoria-modelo'

/** Ainda com o vistoriador ou na revisão: não é laudo que alguém tenha recebido. */
export const VISTORIA_EM_CAMPO: readonly EstadoVistoria[] = ['rascunho', 'devolvida', 'em_revisao']
/** Entrada que o inquilino recebeu, e da qual a saída pode copiar os itens. */
export const ENTRADA_VALIDA: readonly EstadoVistoria[] = ['publicada', 'aceita', 'aprovada_por_decurso', 'contestada']

export const rotuloTipoVistoria = (t: TipoVistoria) => (t === 'entrada' ? 'de entrada' : 'de saída')

export const MSG_ORIGEM_NAO_ENCONTRADA = 'Vistoria de origem não encontrada.'
export const MSG_ORIGEM_NAO_CONTESTADA = 'A vistoria original não está mais contestada: esta nova vistoria não tem mais o que substituir.'
export const MSG_VINCULADA_EM_ANDAMENTO = 'Há uma nova vistoria vinculada em andamento para esta vistoria. Publique-a, ou responda pelo adendo antes de criá-la.'

export type RegraNovaVistoria =
  | { ok: true; origem: VistoriaModulo | null; entrada: VistoriaModulo | null }
  | { ok: false; status: number; erro: string }

/**
 * `daLocacao` são as vistorias desta locação, já escopadas por tenant por quem chama: uma origem de fora da lista
 * é «não encontrada», o mesmo 404 de uma que não existe.
 */
export function regraDaNovaVistoria(daLocacao: readonly VistoriaModulo[], pedido: { tipo: TipoVistoria; origemId?: string | null }): RegraNovaVistoria {
  let origem: VistoriaModulo | null = null
  if (pedido.origemId) {
    origem = daLocacao.find((v) => v.id === pedido.origemId) ?? null
    if (!origem) return { ok: false, status: 404, erro: MSG_ORIGEM_NAO_ENCONTRADA }
    if (origem.tipo !== pedido.tipo) return { ok: false, status: 422, erro: 'A nova vistoria vinculada é do mesmo tipo da original.' }
    // Só a contestada: refazer uma vistoria que o inquilino aceitou trocaria o laudo que as duas partes
    // reconheceram sem que ninguém tivesse pedido.
    if (origem.estado !== 'contestada') return { ok: false, status: 409, erro: 'Só a vistoria contestada pode ser refeita por uma nova vistoria vinculada.' }
  }
  // Uma por tipo: duas valendo dariam ao inquilino dois prazos de ciência e à locação duas marcas que discordam. A
  // exceção é a original da vinculada, que segue valendo até a nova ser publicada e só então vira `substituida`.
  // Uma segunda vinculada da mesma original cai aqui também, porque a primeira já conta.
  if (daLocacao.some((v) => v.tipo === pedido.tipo && v.estado !== 'substituida' && v.id !== origem?.id)) {
    return { ok: false, status: 409, erro: `Esta locação já tem uma vistoria ${rotuloTipoVistoria(pedido.tipo)}.` }
  }
  if (origem) return { ok: true, origem, entrada: origem.entradaId ? (daLocacao.find((v) => v.id === origem.entradaId) ?? null) : null }
  if (pedido.tipo === 'entrada') return { ok: true, origem: null, entrada: null }

  // A saída é comparada com a entrada: nascida antes de a entrada ser publicada, ela copiaria um laudo que ainda
  // muda, e a comparação seria com uma versão que o inquilino nunca recebeu.
  if (daLocacao.some((v) => v.tipo === 'entrada' && VISTORIA_EM_CAMPO.includes(v.estado))) {
    return { ok: false, status: 409, erro: 'Publique a vistoria de entrada antes de criar a de saída: a saída é comparada com ela.' }
  }
  const entradas = daLocacao.filter((v) => v.tipo === 'entrada' && ENTRADA_VALIDA.includes(v.estado) && v.publicadaEm)
  entradas.sort((a, b) => (b.publicadaEm ?? '').localeCompare(a.publicadaEm ?? ''))
  // Sem entrada no módulo (locação vistoriada pelo registro antigo, ou antes do sistema), a saída começa da lista
  // padrão: travar aqui deixaria a locação sem como encerrar. O laudo antigo vai em Documentos («vistoria»).
  return { ok: true, origem: null, entrada: entradas[0] ?? null }
}

/**
 * O laudo com que a vistoria nasce.
 *
 * - Vinculada: cópia do VIGENTE da original (com os adendos), com ids novos. O vistoriador confere em campo o que
 *   vale hoje em vez de recomeçar da lista padrão; ids novos porque as fotos da original são da original, e o
 *   mesmo id faria a foto antiga aparecer como registro da nova. A `refEntradaId` de cada item segue, para a
 *   saída refeita continuar comparada com a mesma entrada.
 * - Saída: do vigente da entrada (`laudoSaidaDe`).
 * - O resto: a lista padrão.
 */
export function laudoDaNovaVistoria(origem: VistoriaModulo | null, entrada: VistoriaModulo | null, gerarId: () => string): LaudoVistoria {
  if (origem) {
    const vigente = laudoVigente(origem.laudo, origem.adendos)
    return {
      ambientes: vigente.ambientes.map((a) => ({
        ...a,
        id: gerarId(),
        itens: a.itens.map(({ origem: _marca, ...i }) => ({ ...i, id: gerarId() })),
      })),
    }
  }
  if (entrada) return laudoSaidaDe(laudoVigente(entrada.laudo, entrada.adendos), gerarId)
  return laudoPadrao(gerarId)
}
