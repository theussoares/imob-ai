/**
 * Modelo do laudo de vistoria: lista padrão de ambientes, opções de escolha e numeração.
 *
 * Fonte única dos rótulos com acento; o valor gravado no laudo vai sem acento, como os enums que
 * entram em URL. A lista é a da Olmi (spec 2026-12-02, «Lista padrão»). Editar a lista por
 * imobiliária ficou fora desta entrega: o laudo guarda os campos que usou, então trocar a lista
 * depois não muda laudo já feito.
 */
import type { AdendoVistoria, AmbienteVistoria, CampoCorrigivel, CampoItem, ItemVistoria, LaudoVistoria } from './types'
import { compararLaudos, type DiferencaItem, type ItemVigente, type LaudoVigente } from './vistoria-laudo'

export interface OpcaoVistoria {
  valor: string
  rotulo: string
}

interface ItemPadrao {
  nome: string
  campos: CampoItem[]
}

// Grupos de campos. Luminária e interruptor não têm material nem pintura que alguém confira na
// devolução; louça e metal não são pintados; medidor é só a leitura (a foto do relógio é a prova).
const COMPLETO: CampoItem[] = ['material', 'pintura', 'cor', 'estado']
const SEM_PINTURA: CampoItem[] = ['material', 'cor', 'estado']
const METAL: CampoItem[] = ['material', 'estado']
const ELETRICO: CampoItem[] = ['estado', 'cor']
const LEITURA: CampoItem[] = ['leitura']

const it = (nome: string, campos: CampoItem[]): ItemPadrao => ({ nome, campos })

const BASE_COMODO = [
  it('Porta', COMPLETO),
  it('Piso', SEM_PINTURA),
  it('Parede', COMPLETO),
  it('Teto', COMPLETO),
  it('Luminária(s)', ELETRICO),
  it('Interruptores / Tomadas', ELETRICO),
  it('Janela(s)', COMPLETO),
]

const dormitorio = (nome: string) => ({ nome, itens: [...BASE_COMODO, it('Armário embutido', COMPLETO)] })

export const AMBIENTES_PADRAO: { nome: string; itens: ItemPadrao[] }[] = [
  { nome: 'Sala', itens: BASE_COMODO },
  {
    nome: 'Cozinha',
    itens: [...BASE_COMODO, it('Pia / Bancada', SEM_PINTURA), it('Torneira', METAL), it('Armários', COMPLETO)],
  },
  {
    nome: 'Banheiro',
    itens: [
      it('Porta', COMPLETO),
      it('Piso', SEM_PINTURA),
      it('Parede / Revestimento', COMPLETO),
      it('Teto', COMPLETO),
      it('Luminária(s)', ELETRICO),
      it('Interruptores / Tomadas', ELETRICO),
      it('Janela / Basculante', COMPLETO),
      it('Vaso sanitário', SEM_PINTURA),
      it('Lavatório', SEM_PINTURA),
      it('Box', SEM_PINTURA),
      it('Chuveiro', METAL),
      it('Torneiras / Registros', METAL),
    ],
  },
  {
    nome: 'Corredor',
    itens: [it('Piso', SEM_PINTURA), it('Parede', COMPLETO), it('Teto', COMPLETO), it('Luminária(s)', ELETRICO), it('Interruptores / Tomadas', ELETRICO)],
  },
  dormitorio('Dormitório 1'),
  dormitorio('Dormitório 2'),
  {
    nome: 'Área de serviço / Quintal',
    itens: [
      it('Piso', SEM_PINTURA),
      it('Muro / Parede', COMPLETO),
      it('Tanque', SEM_PINTURA),
      it('Torneira', METAL),
      it('Luminária(s)', ELETRICO),
      it('Interruptores / Tomadas', ELETRICO),
      it('Portão', COMPLETO),
    ],
  },
  {
    nome: 'Frente do imóvel',
    itens: [
      it('Portão', COMPLETO),
      it('Muro', COMPLETO),
      it('Fachada', COMPLETO),
      it('Calçada', SEM_PINTURA),
      it('Campainha / Interfone', ELETRICO),
      it('Caixa de correio', COMPLETO),
      it('Chaves entregues', ['quantidade']),
    ],
  },
  { nome: 'Medidores', itens: [it('Água', LEITURA), it('Energia', LEITURA), it('Gás', LEITURA)] },
]

export const OPCOES_MATERIAL: OpcaoVistoria[] = [
  { valor: 'alvenaria', rotulo: 'Alvenaria' },
  { valor: 'madeira', rotulo: 'Madeira' },
  { valor: 'metal', rotulo: 'Metal' },
  { valor: 'aluminio', rotulo: 'Alumínio' },
  { valor: 'vidro', rotulo: 'Vidro' },
  { valor: 'ceramica', rotulo: 'Cerâmica' },
  { valor: 'porcelanato', rotulo: 'Porcelanato' },
  { valor: 'laminado', rotulo: 'Laminado' },
  { valor: 'cimento', rotulo: 'Cimento' },
  { valor: 'gesso', rotulo: 'Gesso' },
  { valor: 'laje', rotulo: 'Laje' },
  { valor: 'pvc', rotulo: 'PVC' },
  { valor: 'plastico', rotulo: 'Plástico' },
  { valor: 'granito', rotulo: 'Granito' },
  { valor: 'marmore', rotulo: 'Mármore' },
  { valor: 'outro', rotulo: 'Outro' },
]

export const OPCOES_PINTURA: OpcaoVistoria[] = [
  { valor: 'nova', rotulo: 'Nova' },
  { valor: 'conservada', rotulo: 'Conservada' },
  { valor: 'desgastada', rotulo: 'Desgastada' },
  { valor: 'sem_pintura', rotulo: 'Sem pintura' },
]

export const OPCOES_ESTADO: OpcaoVistoria[] = [
  { valor: 'novo', rotulo: 'Novo' },
  { valor: 'bom', rotulo: 'Bom' },
  { valor: 'regular', rotulo: 'Regular' },
  { valor: 'ruim', rotulo: 'Ruim' },
  { valor: 'nao_funciona', rotulo: 'Não funciona' },
]

const itemNovo = (p: ItemPadrao, gerarId: () => string): ItemVistoria => ({
  id: gerarId(),
  nome: p.nome,
  // Cópia: o laudo é editado no aparelho, e um push aqui sujaria a lista padrão de todas as vistorias.
  campos: [...p.campos],
  observacao: '',
})

/**
 * Ambiente novo. Nome da lista padrão nasce com os itens dela (repetir «Dormitório 1» como
 * terceiro quarto é o caso comum); nome livre nasce vazio e o vistoriador monta os itens.
 */
export function novoAmbiente(nome: string, gerarId: () => string): AmbienteVistoria {
  const padrao = AMBIENTES_PADRAO.find((a) => a.nome === nome)
  return { id: gerarId(), nome, itens: (padrao?.itens ?? []).map((i) => itemNovo(i, gerarId)) }
}

/** Laudo de uma vistoria de entrada nova. O gerador vem de fora porque no campo o id nasce no aparelho. */
export function laudoPadrao(gerarId: () => string): LaudoVistoria {
  return { ambientes: AMBIENTES_PADRAO.map((a) => novoAmbiente(a.nome, gerarId)) }
}

/**
 * Numeração «1» / «1.1» por id. Derivada da posição e nunca guardada: guardada, apagar a Sala
 * deixaria a Cozinha como «2» num laudo que começa nela.
 */
export function numeracao(laudo: LaudoVistoria): Map<string, string> {
  const mapa = new Map<string, string>()
  laudo.ambientes.forEach((a, ia) => {
    mapa.set(a.id, `${ia + 1}`)
    a.itens.forEach((i, ii) => mapa.set(i.id, `${ia + 1}.${ii + 1}`))
  })
  return mapa
}

const OPCOES_POR_CAMPO: Partial<Record<CampoItem, OpcaoVistoria[]>> = { material: OPCOES_MATERIAL, pintura: OPCOES_PINTURA, estado: OPCOES_ESTADO }

/** Valor como o laudo impresso escreve: rótulo da lista em minúscula, número com vírgula, texto livre como veio. */
function valorImpresso(campo: CampoItem, valor: unknown): string {
  if (typeof valor === 'number') return String(valor).replace('.', ',')
  const rotulo = OPCOES_POR_CAMPO[campo]?.find((o) => o.valor === valor)?.rotulo
  return rotulo ? rotulo.toLowerCase() : String(valor)
}

const marcaAdendo = (item: ItemVigente, campo: CampoCorrigivel) => (item.origem[campo] ? ` (adendo ${item.origem[campo]!.adendo})` : '')

/**
 * Quantos itens do ambiente já foram avaliados, para o resumo «3/8» do campo. O campo abre recolhido (a lista
 * padrão passa de 270 campos) e é esta conta que diz ao vistoriador onde ainda falta.
 *
 * Avaliado é o item com `estado`, quando o item tem esse campo: é o que o laudo afirma sobre ele, e o que se
 * discute na devolução. Material, cor e observação sem estado não bastam. Item sem campo de estado (medidor) é
 * avaliado com todos os campos dele preenchidos. Contar «qualquer campo preenchido» foi descartado: o material
 * da porta se anota de longe, e o ambiente sairia «8/8» com o estado da porta em branco.
 */
export function progressoDoAmbiente(a: AmbienteVistoria): { avaliados: number; total: number } {
  const preenchido = (i: ItemVistoria, c: CampoItem) => i[c] !== undefined && i[c] !== ''
  const avaliado = (i: ItemVistoria) => (i.campos.includes('estado') ? preenchido(i, 'estado') : i.campos.every((c) => preenchido(i, c)))
  return { avaliados: a.itens.filter(avaliado).length, total: a.itens.length }
}

/**
 * A barra do topo do campo: «3 de 10 ambientes · 45%». O percentual é por item, não por ambiente: o banheiro tem
 * 12 itens e os medidores 3, e pela conta de ambientes a barra diria que falta pouco com o banheiro em branco.
 * Arredonda para baixo, para 100% só aparecer com tudo avaliado. Ambiente sem item conta como completo, como em
 * `ambienteParaAbrir`: não há nada nele por fazer.
 */
export function progressoDoLaudo(laudo: LaudoVistoria): { ambientesCompletos: number; ambientes: number; percentual: number } {
  const ps = laudo.ambientes.map(progressoDoAmbiente)
  const avaliados = ps.reduce((n, p) => n + p.avaliados, 0)
  const total = ps.reduce((n, p) => n + p.total, 0)
  return {
    ambientesCompletos: ps.filter((p) => p.avaliados === p.total).length,
    ambientes: ps.length,
    percentual: total ? Math.floor((avaliados * 100) / total) : 0,
  }
}

/** O ambiente que o campo abre ao entrar: o primeiro com item por avaliar, para o vistoriador continuar de onde parou. */
export function ambienteParaAbrir(laudo: LaudoVistoria): string | null {
  const incompleto = laudo.ambientes.find((a) => {
    const p = progressoDoAmbiente(a)
    return p.avaliados < p.total
  })
  return (incompleto ?? laudo.ambientes[0])?.id ?? null
}

/**
 * Uma linha por item, no formato que a Olmi já usa no papel («Porta : material - metal; pintura - conservada;
 * …. Observações: …»): a comparação e o laudo travado da tela usam esta forma corrida, e quem compara entrada e
 * saída lado a lado lê as duas no mesmo formato. O laudo impresso passou à tabela de `colunasDoItem`. Campo
 * corrigido por adendo leva «(adendo N)» ao lado, porque sem a marca a correção fica indistinguível do original.
 *
 * Só os campos que o item mede, e só os preenchidos: «cor - » em branco no papel parece campo esquecido
 * na impressão, não na vistoria.
 */
export function linhaDoItem(item: ItemVigente): string {
  const partes = item.campos
    .filter((c) => item[c] !== undefined && item[c] !== '')
    .map((c) => `${c} - ${valorImpresso(c, item[c])}${marcaAdendo(item, c)}`)
  const obs = item.observacao.trim() ? `Observações: ${item.observacao.trim()}${marcaAdendo(item, 'observacao')}` : ''
  // Item sem anotação nenhuma sai «não vistoriado», e não «—» nem em branco. Num laudo, o traço lê como «nada a
  // declarar», que o inquilino entende como «sem defeito»; o branco parece falha de impressão e pode ser
  // completado à caneta depois da assinatura. «Não vistoriado» afirma só o que o laudo de fato registra: nada
  // sobre aquele item, então nenhum estado se presume dele na devolução. É diferente do item AUSENTE (removido do
  // laudo), que não sai na impressão e aparece na comparação como «fora da saída».
  if (!partes.length && !obs) return `${item.nome} : não vistoriado`
  return `${item.nome} : ${[partes.join('; '), obs].filter(Boolean).join('. ')}`
}

/**
 * O item nas colunas do laudo impresso em tabela (Item | Estado | Descrição). O estado sai da descrição para a
 * coluna própria, que é o que se lê primeiro e o que se discute na devolução.
 *
 * `estado: null` é o item que não mede estado (medidor): a tabela junta as duas células, em vez de deixar uma em
 * branco. Item que mede estado e ficou sem ele diz «não avaliado»: na linha corrida, «material - cimento; cor -
 * branco» escondia que o estado faltava. Item sem nada (`vistoriado: false`) sai «não vistoriado», pela mesma
 * razão de `linhaDoItem`: célula em branco se completa à caneta depois da assinatura.
 */
export function colunasDoItem(item: ItemVigente): { vistoriado: boolean; estado: string | null; descricao: string; observacao: string } {
  const preenchido = (c: CampoItem) => item[c] !== undefined && item[c] !== ''
  const observacao = item.observacao.trim() ? `${item.observacao.trim()}${marcaAdendo(item, 'observacao')}` : ''
  const mede = item.campos.includes('estado')
  const estado = !mede ? null : preenchido('estado') ? `${valorImpresso('estado', item.estado)}${marcaAdendo(item, 'estado')}` : 'não avaliado'
  const descricao = item.campos
    .filter((c) => c !== 'estado' && preenchido(c))
    .map((c) => `${c} - ${valorImpresso(c, item[c])}${marcaAdendo(item, c)}`)
    .join('; ')
  const vistoriado = !!descricao || !!observacao || (mede && preenchido('estado'))
  return { vistoriado, estado, descricao, observacao }
}

/**
 * Fotos agrupadas sob o ambiente do item, na ordem do laudo: o leitor procura a foto da porta da sala logo abaixo
 * da tabela da sala, não num anexo no fim (que era o formato anterior). Legenda «1.1 Porta (2)», numerada só
 * quando o item tem mais de uma. Foto de alvo que não é item (adendo, contestação) vai para `outras`: sumir com
 * ela tiraria do papel uma prova que o sistema guarda.
 */
export function fotosPorAmbiente<T extends { alvoId: string }>(
  laudo: { ambientes: { id: string; itens: { id: string; nome: string }[] }[] },
  fotos: T[],
): { porAmbiente: Map<string, { foto: T; legenda: string }[]>; outras: T[] } {
  const numeros = numeracao(laudo as LaudoVistoria)
  const doItem = new Map<string, T[]>()
  const outras: T[] = []
  const itens = new Set(laudo.ambientes.flatMap((a) => a.itens.map((i) => i.id)))
  for (const f of fotos) {
    if (itens.has(f.alvoId)) doItem.set(f.alvoId, [...(doItem.get(f.alvoId) ?? []), f])
    else outras.push(f)
  }
  const porAmbiente = new Map<string, { foto: T; legenda: string }[]>()
  for (const a of laudo.ambientes) {
    const lista = a.itens.flatMap((i) => {
      const fs = doItem.get(i.id) ?? []
      return fs.map((foto, k) => ({ foto, legenda: `${numeros.get(i.id)} ${i.nome}${fs.length > 1 ? ` (${k + 1})` : ''}` }))
    })
    if (lista.length) porAmbiente.set(a.id, lista)
  }
  return { porAmbiente, outras }
}

export interface LinhaDaComparacao {
  tipo: DiferencaItem['tipo']
  nome: string
  /** No formato do laudo impresso, sem o nome; '' quando o lado não tem o item. */
  entrada: string
  saida: string
  campos: string[]
}

/**
 * A comparação como a tela a desenha, a mesma para a gestão e para o inquilino: cada um vê a diferença com as
 * mesmas palavras, e é sobre ela que a caução se negocia. O lado da entrada leva a marca «(adendo N)» do
 * vigente; o da saída é o laudo dela. O removido entra no ambiente de onde saiu (`compararLaudos`), porque a
 * leitura por item («Na entrada: …») não tem onde mostrá-lo.
 */
/**
 * Os problemas relatados durante a locação vêm numa lista à parte, do mais antigo ao mais novo: são da locação e
 * não de um item, e misturados viram «mudou» de algum item e entram na conta do resumo, que é a pergunta da
 * caução. Ficam como referência (spec, «Saída»): a goteira relatada em março explica a mancha da saída.
 */
export function linhasDaComparacao<O extends { criadaEm: string }>(
  entrada: LaudoVigente,
  saida: LaudoVistoria,
  ocorrencias: readonly O[] = [],
): {
  ambientes: { ambiente: string; itens: LinhaDaComparacao[] }[]
  resumo: Record<DiferencaItem['tipo'], number>
  ocorrencias: O[]
} {
  const semNome = (i: ItemVigente) => linhaDoItem(i).slice(i.nome.length + 3).replace(/^\. /, '')
  const resumo = { igual: 0, mudou: 0, novo: 0, removido: 0 }
  const ambientes = compararLaudos(entrada, saida).map((g) => ({
    ambiente: g.ambiente,
    itens: g.itens.map((d) => {
      resumo[d.tipo]++
      return {
        tipo: d.tipo,
        nome: (d.saida ?? d.entrada)!.nome,
        entrada: d.entrada ? semNome(d.entrada) : '',
        saida: d.saida ? semNome({ ...d.saida, origem: {} }) : '',
        campos: d.campos,
      }
    }),
  }))
  return { ambientes, resumo, ocorrencias: [...ocorrencias].sort((a, b) => a.criadaEm.localeCompare(b.criadaEm)) }
}

/** O resumo da comparação numa frase, igual na gestão e no portal. */
export function resumoDaComparacao(r: Record<DiferencaItem['tipo'], number>): string {
  const n = (q: number, um: string, varios: string) => `${q} ${q === 1 ? um : varios}`
  return [n(r.mudou, 'mudou', 'mudaram'), n(r.novo, 'novo', 'novos'), n(r.removido, 'fora da saída', 'fora da saída'), n(r.igual, 'igual', 'iguais')].join(' · ')
}

export interface LinhasDeAdendo {
  numero: number
  publicadoEm: string
  itens: { item: string; mudancas: string; justificativa: string }[]
}

/**
 * Os adendos como o portal e o PDF os mostram: item («1.1 Porta»), o que mudou no formato do laudo impresso e a
 * justificativa. A marca «(adendo N)» no campo diz QUE mudou; isto diz por quê, e é sobre isto que o inquilino
 * dá a nova ciência. Numeração pelo laudo original (o adendo não cria item); correção de item que não existe
 * (dado antigo) fica de fora, como em `laudoVigente`.
 */
export function linhasDosAdendos(original: LaudoVistoria, adendos: readonly AdendoVistoria[]): LinhasDeAdendo[] {
  const nums = numeracao(original)
  const itens = new Map(original.ambientes.flatMap((a) => a.itens).map((i) => [i.id, i]))
  return [...adendos]
    .sort((a, b) => a.numero - b.numero)
    .map((a) => ({
      numero: a.numero,
      publicadoEm: a.publicadoEm,
      itens: a.correcoes.flatMap((c) => {
        const item = itens.get(c.itemId)
        if (!item) return []
        const mudancas = (Object.entries(c.campos) as [CampoCorrigivel, unknown][])
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => (k === 'observacao' ? `observações - ${String(v).trim()}` : `${k} - ${valorImpresso(k, v)}`))
          .join('; ')
        return [{ item: `${nums.get(item.id)} ${item.nome}`, mudancas, justificativa: c.justificativa }]
      }),
    }))
}

/**
 * Limite do vídeo da vistoria. O vídeo sobe como o aparelho gravou (transcodificar foi descartado na spec pelo
 * custo de infraestrutura), então a duração é o que segura o tamanho. Duração que o navegador não leu (`NaN`,
 * `Infinity`) é recusada: deixar passar seria aceitar o vídeo de 10 minutos que a regra existe para barrar.
 */
export const VIDEO_MAX_SEGUNDOS = 60
/** Espelho do `file_size_limit` do bucket (0067) e de `TAMANHO_MAX_MIDIA` no servidor: barrar aqui evita levar à fila o que o servidor vai recusar. */
export const MIDIA_MAX_BYTES = 50 * 1024 * 1024
export const duracaoVideoOk = (segundos: number): boolean => Number.isFinite(segundos) && segundos >= 0 && segundos <= VIDEO_MAX_SEGUNDOS

/**
 * O que muda entre a cópia do aparelho e a do servidor, item a item, para a tela de conflito: o vistoriador
 * escolhe uma cópia inteira (sem mescla, decisão da spec), e escolher sem ver o que muda é escolher às cegas.
 * Ambiente que só existe de um lado aparece como tal; numeração é a da cópia `local`.
 */
/** JSON com as chaves em ordem: o `jsonb` do Postgres devolve o objeto reordenado, e a ordem não é diferença. */
const canonico = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x))

export function diferencasLaudo(local: LaudoVistoria, servidor: LaudoVistoria): string[] {
  const nums = numeracao(local)
  const doServidor = new Map(servidor.ambientes.map((a) => [a.id, a]))
  const out: string[] = []
  for (const a of local.ambientes) {
    const s = doServidor.get(a.id)
    if (!s) {
      out.push(`${nums.get(a.id)} ${a.nome} (só no aparelho)`)
      continue
    }
    const itensS = new Map(s.itens.map((i) => [i.id, i]))
    for (const i of a.itens) if (canonico(i) !== canonico(itensS.get(i.id))) out.push(`${nums.get(i.id)} ${i.nome}`)
    for (const i of s.itens) if (!a.itens.some((x) => x.id === i.id)) out.push(`${i.nome} (só no servidor)`)
  }
  const locais = new Set(local.ambientes.map((a) => a.id))
  for (const a of servidor.ambientes) if (!locais.has(a.id)) out.push(`${a.nome} (só no servidor)`)
  return out
}
