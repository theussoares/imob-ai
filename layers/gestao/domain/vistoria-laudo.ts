/**
 * Laudo vigente (original + adendos), laudo de saída nascido da entrada e a comparação das duas.
 *
 * O laudo publicado nunca é regravado: tudo aqui devolve objeto novo. Mutar o original faria o
 * «ver original» do portal mostrar o corrigido, que é justamente o que o adendo à parte existe
 * para preservar.
 */
import type { AdendoVistoria, AmbienteVistoria, CampoCorrigivel, CorrecaoItem, ItemVistoria, LaudoVistoria } from './types'
import { ROTULO_MEIO_CONTESTACAO } from './vistoria-respostas'

export type { AdendoVistoria, CampoCorrigivel, CorrecaoItem }

export interface ItemVigente extends ItemVistoria {
  /** Campo que veio de adendo → qual e quando. Vazio = tudo do original. O PDF marca «(adendo 1)». */
  origem: Partial<Record<CampoCorrigivel, { adendo: number; em: string }>>
}

export interface LaudoVigente {
  ambientes: (Omit<AmbienteVistoria, 'itens'> & { itens: ItemVigente[] })[]
}

export function laudoVigente(original: LaudoVistoria, adendos: AdendoVistoria[]): LaudoVigente {
  // Cópia por JSON, não `structuredClone`: este domínio roda também na tela, onde o laudo chega como Proxy reativo
  // do Vue, e o `structuredClone` recusa Proxy (DataCloneError). O laudo é JSON do jsonb: nada se perde.
  const vigente: LaudoVigente = {
    ambientes: (JSON.parse(JSON.stringify(original)) as LaudoVistoria).ambientes.map((a) => ({ ...a, itens: a.itens.map((i) => ({ ...i, origem: {} })) })),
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
 * Por que um adendo não pode sair, ou `null`. O laudo é o ORIGINAL (o adendo não cria nem remove item, então os
 * ids são os mesmos do vigente). Cada item uma vez, para a ordem de aplicação dentro do adendo não decidir o
 * valor; ao menos um campo, senão a «correção» é só uma justificativa solta; e só os campos que o item mede,
 * mais a observação: um adendo que desse «material» a uma luminária poria no PDF um campo que o laudo não tem.
 */
export function erroNasCorrecoes(laudo: LaudoVistoria, correcoes: readonly CorrecaoItem[]): string | null {
  if (!correcoes.length) return 'Corrija ao menos um item.'
  const itens = new Map(laudo.ambientes.flatMap((a) => a.itens).map((i) => [i.id, i]))
  const vistos = new Set<string>()
  for (const c of correcoes) {
    const item = itens.get(c.itemId)
    if (!item) return 'Um dos itens não está no laudo.'
    if (vistos.has(c.itemId)) return 'Cada item aparece uma vez só no adendo.'
    vistos.add(c.itemId)
    const campos = (Object.keys(c.campos) as CampoCorrigivel[]).filter((k) => c.campos[k] !== undefined)
    if (!campos.length) return `Diga o que muda em «${item.nome}».`
    if (campos.some((k) => k !== 'observacao' && !item.campos.includes(k))) return `«${item.nome}» não tem um dos campos corrigidos.`
  }
  return null
}

/** Até 5 minutos à frente do relógio do servidor: o do navegador pode estar adiantado. */
export const FOLGA_RELOGIO_MS = 5 * 60 * 1000

/**
 * A data de recebimento da contestação lançada pela gestão, antes da máquina de estados: julgada por ela, uma
 * data no futuro viraria «fora do prazo», que é falso e confunde. Não revela nada a quem não pode agir: só
 * compara com o relógio.
 */
export function erroNaDataDaContestacao(recebidaEm: Date, agora: Date): string | null {
  if (Number.isNaN(recebidaEm.getTime())) return 'Informe quando a contestação foi recebida.'
  if (recebidaEm.getTime() > agora.getTime() + FOLGA_RELOGIO_MS) return 'A data de recebimento não pode estar no futuro.'
  return null
}

/**
 * O resto da contestação lançada pela gestão, depois da máquina de estados. Num lugar só para o servidor e o
 * demo recusarem a mesma coisa com a mesma frase: o demo é onde a imobiliária aprende a tela.
 *
 * O piso da data é o início do ciclo ATUAL, e não a publicação: depois de um adendo a `publicadaEm` continua a
 * do laudo original. Uma carta recebida antes do adendo contestava o laudo antigo; aceita agora, entraria no
 * ciclo novo como resposta à correção, e o inquilino perderia a vez de responder a ela.
 */
export function erroNaContestacaoExterna(
  v: { laudo: LaudoVistoria; adendos: AdendoVistoria[]; publicadaEm: string | null },
  d: { recebidaEm: Date; meio: unknown; itens: readonly { itemId: string; texto: string }[] },
): string | null {
  const ultimo = v.adendos.at(-1)
  const inicio = ultimo?.publicadoEm ?? v.publicadaEm
  if (inicio && d.recebidaEm.getTime() < new Date(inicio).getTime()) {
    return ultimo
      ? 'A contestação é anterior ao último adendo: ela respondia ao laudo antes da correção.'
      : 'A contestação não pode ser anterior à publicação do laudo.'
  }
  if (typeof d.meio !== 'string' || !Object.hasOwn(ROTULO_MEIO_CONTESTACAO, d.meio)) return 'Informe como a contestação chegou.'
  if (!d.itens.length) return 'Escolha ao menos um item contestado.'
  if (d.itens.some((i) => !String(i?.texto ?? '').trim())) return 'Descreva o que foi contestado em cada item.'
  if (new Set(d.itens.map((i) => i.itemId)).size !== d.itens.length) return 'Cada item aparece uma vez só na contestação.'
  const doLaudo = new Set(laudoVigente(v.laudo, v.adendos).ambientes.flatMap((a) => a.itens.map((i) => i.id)))
  if (d.itens.some((i) => !doLaudo.has(i.itemId))) return 'Um dos itens não está no laudo.'
  return null
}

/**
 * Uma correção a partir do editor do adendo, onde campo em branco é «manter». Número usa a mesma faixa do
 * salvar do laudo (leitura ≥ 0; quantidade inteira até 1000): fora dela o servidor recusaria o adendo inteiro
 * por um campo, e a gestão perderia a justificativa já escrita.
 */
export function correcaoDoFormulario(item: ItemVistoria, valores: Partial<Record<CampoCorrigivel, string>>, justificativa: string): CorrecaoItem {
  const campos: CorrecaoItem['campos'] = {}
  for (const c of [...item.campos, 'observacao'] as CampoCorrigivel[]) {
    const v = (valores[c] ?? '').trim()
    if (!v) continue
    if (c === 'leitura' || c === 'quantidade') {
      const n = Number(v.replace(',', '.'))
      if (Number.isFinite(n) && n >= 0 && (c === 'leitura' || (Number.isInteger(n) && n <= 1000))) campos[c] = n
    } else (campos as Record<string, string>)[c] = v
  }
  return { itemId: item.id, campos, justificativa: justificativa.trim() }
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
