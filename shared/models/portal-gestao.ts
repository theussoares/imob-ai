import type { EstadoComprovanteCliente } from '~~/layers/gestao/domain/types'
import type { SituacaoCliente } from '~~/layers/gestao/domain/cobranca'

/**
 * Locação como o cliente da Área do Cliente a enxerga, uma forma por papel.
 *
 * Não existe um modelo «comum com campos opcionais»: o que um papel não pode ver não é opcional, é
 * ausente do tipo. O recorte é feito por `server/mappers/portal-locacao.mapper.ts`, campo a campo.
 */

export type PapelPortal = 'inquilino' | 'proprietario' | 'fiador'

export const ROTULO_PAPEL: Record<PapelPortal, string> = { inquilino: 'Inquilino', proprietario: 'Proprietário', fiador: 'Fiador' }

/** O que faz um contrato pedir a pessoa primeiro na troca de contrato. Regra em `layers/gestao/domain/portal-pendencia.ts`. */
export type PendenciaContrato = 'vistoria' | 'comprovante-recusado' | 'atraso'

export const ROTULO_PENDENCIA: Record<PendenciaContrato, string> = {
  vistoria: 'Vistoria para conferir',
  'comprovante-recusado': 'Comprovante recusado',
  atraso: 'Aluguel em atraso',
}

/** `endereco` é o texto `l.imovel` digitado no painel; `properties.location` é coluna interna e não entra. */
export interface ImovelPortal {
  titulo: string
  endereco: string
  tipo: string | null
  bairro: string | null
  cidade: string | null
  foto: string | null
}

/** Sem a taxa da imobiliária: ela só aparece, para o proprietário, em `LocacaoProprietario.taxaPct`. */
export interface ContratoPortal {
  inicio: string
  fim: string
  diaVencimento: number
  valor: number
}

export interface DocumentoPortal {
  id: string
  nome: string
  categoria: string
  tamanho: number
}

export interface AtividadePortal {
  acao: string
  quando: string
}

interface BasePortal {
  id: string
  papel: PapelPortal
  imovel: ImovelPortal
  encerrada: boolean
  /**
   * Último dia, inclusive, em que o cliente ainda entra numa locação encerrada (aaaa-mm-dd); `null` se
   * em curso ou sem data de encerramento. Vem calculado do servidor: a regra (prazo e inclusividade) mora
   * em `retencao-portal.ts`, e recalculá-la no navegador duplicaria a constante e divergiria no dia do corte.
   */
  disponivelAte: string | null
  contrato: ContratoPortal | null
  documentos: DocumentoPortal[]
  atividades: AtividadePortal[]
}

export interface CobrancaInquilino {
  id: string
  competencia: string
  vencimento: string
  valor: number
  atualizado: number
  saldo: number
  situacao: SituacaoCliente
  boleto: { nome: string; linhaDigitavel: string | null } | null
  segundaViaPedidaEm: string | null
  comprovantes: { id: string; nome: string; valor: number; data: string; estado: EstadoComprovanteCliente; motivo: string | null }[]
}

export interface LocacaoInquilino extends BasePortal {
  papel: 'inquilino'
  cobrancas: CobrancaInquilino[]
}

export interface LocacaoProprietario extends BasePortal {
  papel: 'proprietario'
  taxaPct: number
  cobrancas: { id: string; competencia: string; vencimento: string; valor: number; situacao: 'paga' | 'aberta' | 'atrasada' }[]
  repasses: { competencia: string; aluguel: number; taxa: number; repassado: number; data: string | null; feito: boolean }[]
}

export interface LocacaoFiador extends BasePortal {
  papel: 'fiador'
  situacao: { emDia: boolean; mesesEmAtraso: number; valorEmAtraso: number }
}

export type LocacaoPortal = LocacaoInquilino | LocacaoProprietario | LocacaoFiador

export interface ResumoLocacaoPortal {
  id: string
  papel: PapelPortal
  imovel: string
  encerrada: boolean
  /** Mesmo significado de `BasePortal.disponivelAte`. */
  disponivelAte: string | null
  /** A mais urgente, pela ordem da spec B2; nula quando não há nada. */
  pendencia: PendenciaContrato | null
}
