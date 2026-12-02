/**
 * Laudo vigente (original + adendos), laudo de saída nascido da entrada e a comparação das duas.
 *
 * O laudo publicado nunca é regravado: tudo aqui devolve objeto novo. Mutar o original faria o
 * «ver original» do portal mostrar o corrigido, que é justamente o que o adendo à parte existe
 * para preservar.
 */
import type { AdendoVistoria, AmbienteVistoria, CampoCorrigivel, CorrecaoItem, ItemVistoria, LaudoVistoria } from './types'

export type { AdendoVistoria, CampoCorrigivel, CorrecaoItem }

export interface ItemVigente extends ItemVistoria {
  /** Campo que veio de adendo → qual e quando. Vazio = tudo do original. O PDF marca «(adendo 1)». */
  origem: Partial<Record<CampoCorrigivel, { adendo: number; em: string }>>
}

export interface LaudoVigente {
  ambientes: (Omit<AmbienteVistoria, 'itens'> & { itens: ItemVigente[] })[]
}

export function laudoVigente(original: LaudoVistoria, adendos: AdendoVistoria[]): LaudoVigente {
  const vigente: LaudoVigente = {
    ambientes: structuredClone(original).ambientes.map((a) => ({ ...a, itens: a.itens.map((i) => ({ ...i, origem: {} })) })),
  }
  const porId = new Map(vigente.ambientes.flatMap((a) => a.itens).map((i) => [i.id, i]))
  // Ordem por `numero`, não pela posição no array: o jsonb não garante que o adendo 2 venha depois do 1.
  for (const ad of [...adendos].sort((x, y) => x.numero - y.numero)) {
    for (const c of ad.correcoes) {
      // Correção para item que não existe vem de dado antigo ou malformado; ignorar é melhor que
      // derrubar a leitura do laudo inteiro para o inquilino.
      const item = porId.get(c.itemId)
      if (!item) continue
      for (const [campo, valor] of Object.entries(c.campos) as [CampoCorrigivel, ItemVistoria[CampoCorrigivel]][]) {
        if (valor === undefined) continue
        ;(item as unknown as Record<string, unknown>)[campo] = valor
        item.origem[campo] = { adendo: ad.numero, em: ad.publicadoEm }
      }
    }
  }
  return vigente
}

/**
 * Laudo de saída a partir do vigente da entrada. Mantém o que não muda com o uso (material, pintura,
 * cor) para o vistoriador só conferir; zera o que a saída precisa medir de novo (estado, leitura,
 * quantidade, observação), senão o valor da entrada passaria por medido na saída.
 */
export function laudoSaidaDe(vigenteEntrada: LaudoVistoria, gerarId: () => string): LaudoVistoria {
  return {
    ambientes: vigenteEntrada.ambientes.map((a) => ({
      id: gerarId(),
      nome: a.nome,
      itens: a.itens.map((i) => {
        const item: ItemVistoria = { id: gerarId(), nome: i.nome, campos: [...i.campos], refEntradaId: i.id, observacao: '' }
        if (i.material !== undefined) item.material = i.material
        if (i.pintura !== undefined) item.pintura = i.pintura
        if (i.cor !== undefined) item.cor = i.cor
        return item
      }),
    })),
  }
}

export type DiferencaItem = {
  tipo: 'igual' | 'mudou' | 'novo' | 'removido'
  entrada?: ItemVigente
  saida?: ItemVistoria
  /** Campos medidos que diferem; só em `mudou`. */
  campos: string[]
}

/**
 * Compara só os campos que o item mede. Observação fica de fora: a saída começa com ela vazia, e
 * contá-la marcaria quase todo item como «mudou»; a tela mostra as duas lado a lado de qualquer jeito.
 */
function camposDiferentes(entrada: ItemVigente, saida: ItemVistoria): string[] {
  const campos = new Set([...entrada.campos, ...saida.campos])
  return [...campos].filter((c) => entrada[c] !== saida[c])
}

export function compararLaudos(vigenteEntrada: LaudoVigente, saida: LaudoVistoria): { ambiente: string; itens: DiferencaItem[] }[] {
  const itensEntrada = new Map<string, { item: ItemVigente; ambienteId: string }>()
  for (const a of vigenteEntrada.ambientes) for (const i of a.itens) itensEntrada.set(i.id, { item: i, ambienteId: a.id })

  const usados = new Set<string>()
  // Ambiente da entrada → grupo da saída onde os removidos dele aparecem (o primeiro que herdou um item dele).
  const grupoDoAmbienteEntrada = new Map<string, DiferencaItem[]>()
  const grupos = saida.ambientes.map((a) => {
    const itens: DiferencaItem[] = a.itens.map((s) => {
      const ref = s.refEntradaId ? itensEntrada.get(s.refEntradaId) : undefined
      if (!ref) return { tipo: 'novo', saida: s, campos: [] }
      usados.add(ref.item.id)
      const campos = camposDiferentes(ref.item, s)
      return { tipo: campos.length ? 'mudou' : 'igual', entrada: ref.item, saida: s, campos }
    })
    for (const s of a.itens) {
      const ref = s.refEntradaId ? itensEntrada.get(s.refEntradaId) : undefined
      if (ref && !grupoDoAmbienteEntrada.has(ref.ambienteId)) grupoDoAmbienteEntrada.set(ref.ambienteId, itens)
    }
    return { ambiente: a.nome, itens }
  })

  for (const a of vigenteEntrada.ambientes) {
    const removidos: DiferencaItem[] = a.itens.filter((i) => !usados.has(i.id)).map((i) => ({ tipo: 'removido', entrada: i, campos: [] }))
    if (!removidos.length) continue
    const destino = grupoDoAmbienteEntrada.get(a.id)
    if (destino) destino.push(...removidos)
    else grupos.push({ ambiente: a.nome, itens: removidos })
  }
  return grupos
}
