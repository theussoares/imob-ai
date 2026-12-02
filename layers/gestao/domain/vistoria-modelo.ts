/**
 * Modelo do laudo de vistoria: lista padrão de ambientes, opções de escolha e numeração.
 *
 * Fonte única dos rótulos com acento; o valor gravado no laudo vai sem acento, como os enums que
 * entram em URL. A lista é a da Olmi (spec 2026-12-02, «Lista padrão»). Editar a lista por
 * imobiliária ficou fora desta entrega: o laudo guarda os campos que usou, então trocar a lista
 * depois não muda laudo já feito.
 */
import type { AmbienteVistoria, CampoItem, ItemVistoria, LaudoVistoria } from './types'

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
