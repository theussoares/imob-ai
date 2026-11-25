import type { Ator, Estado, Resultado } from '../../domain/acoes'
import type { NovaLocacaoVigente } from '../../domain/acoes-locacao'
import type { BoletoCobranca, Cobranca, ContratoLocacao, Locacao } from '../../domain/types'

/**
 * Locação mínima e válida para os testes de ação que montam o próprio cenário.
 * `acoes-locacao.test.ts` usa a seed (`locacoesSeed`) de propósito, porque testa
 * a regra sobre os dados que o mock entrega; aqui o teste controla cada campo.
 */
export const locacaoBase = (): Locacao => ({
  id: 'L-2026-0001',
  tipo: 'locacao',
  locador: { nome: 'Ana Souza', cpf: '111.222.333-44', telefone: '(11) 91111-2222', email: 'ana@exemplo.com' },
  locatario: { nome: 'Bruno Costa', cpf: '555.666.777-88', telefone: '(11) 93333-4444', email: 'bruno@exemplo.com' },
  imovelId: 'im-101',
  imovel: 'Apartamento 12 · Edifício Aurora',
  corretorId: 'c1',
  status: 'Em abertura',
  updated: '16/11/2026 10:00',
  etapa: 1,
  concluidas: Array(8).fill(false),
  cobrancas: [],
  hist: [],
  obs: '',
  arquivado: false,
})

export const estadoCom = (...locacoes: Locacao[]): Estado => ({ processos: [], documentos: [], locacoes })

export const ator: Ator = { nome: 'Paulo' }

export const vazio = (): Estado => estadoCom()

export const contrato = (): ContratoLocacao => ({
  valor: 2500,
  diaVencimento: 10,
  inicio: '2025-03-01',
  fim: '2026-03-01',
  reajuste: 'IGP-M',
  taxaPct: 10,
})

/** Entrada de `abrirLocacaoVigente`: contrato que já corria antes do sistema. */
export const vigente = (): NovaLocacaoVigente => ({
  locador: { nome: 'Ana Souza', cpf: '111.222.333-44' },
  locatario: { nome: 'Bruno Costa', cpf: '555.666.777-88' },
  imovelId: 'im-101',
  imovel: 'Apartamento 12 · Edifício Aurora',
  corretorId: 'c1',
  contrato: contrato(),
})

/** Ativa, na etapa 8, com a vistoria de saída já registrada: pronta para `encerrarLocacao`. */
export const ativaComVistoriaSaida = (): Locacao => ({
  ...locacaoBase(),
  status: 'Ativa',
  etapa: 8,
  concluidas: [true, true, true, true, true, true, true, false],
  contrato: contrato(),
  vistoriaSaida: { data: '2026-12-01', responsavel: 'Marina Alves', fotos: [], observacao: '' },
})

// --- Cobrança, boleto e Área do Cliente (Tasks 4 a 7 reusam) ---

export const ID = 'L-2026-0001'
export const DOC = '11111111-1111-4111-8111-111111111111'
export const DOC2 = '22222222-2222-4222-8222-222222222222'
/** Rótulo `dd/mm/aaaa hh:mm`: depois do vencimento de 2026-10 e antes do de 2026-12. */
export const Q = '20/11/2026 10:00'
export const cliente: Ator = { nome: 'Bia Souza (Área do Cliente)' }

const ativaComContrato = (): Locacao => ({
  ...locacaoBase(),
  status: 'Ativa',
  etapa: 8,
  concluidas: [true, true, true, true, true, true, true, false],
  contrato: contrato(),
})

const cobrancaDe = (competencia: string, extra: Partial<Cobranca> = {}): Cobranca => ({
  id: `cb-${competencia}`,
  competencia,
  valor: 2500,
  vencimento: `${competencia}-10`,
  ...extra,
})

const boletoPronto = (): BoletoCobranca => ({ documentoId: DOC, nome: 'boleto.pdf', anexadoEm: '01/10/2026 09:00', anexadoPor: 'Paulo' })

const comCobrancas = (...cobrancas: Cobranca[]): Estado => estadoCom({ ...ativaComContrato(), cobrancas })

/** Cobrança de 2026-12 (a vencer), sem boleto. */
export const comCobranca = (): Estado => comCobrancas(cobrancaDe('2026-12'))
export const comCobrancaPaga = (): Estado =>
  comCobrancas(cobrancaDe('2026-12', { pago: { data: '2026-12-09', comprovante: '' } }))
/** Cobrança de 2026-10 com boleto, vencida em relação a `Q`. */
export const comBoletoVencido = (): Estado => comCobrancas(cobrancaDe('2026-10', { boleto: boletoPronto() }))
/** Cobrança de 2026-12 com boleto, ainda no prazo em relação a `Q`. */
export const comBoletoAVencer = (): Estado => comCobrancas(cobrancaDe('2026-12', { boleto: boletoPronto() }))
export const comBoleto = comBoletoAVencer
export const encerradaComBoletoVencido = (): Estado =>
  estadoCom({ ...ativaComContrato(), status: 'Encerrada', encerradaEm: '2026-11-01', cobrancas: [cobrancaDe('2026-10', { boleto: boletoPronto() })] })

/** Cobrança `id` (padrão: a única) da primeira locação do estado devolvido por uma ação bem-sucedida. */
export const cob = (r: Resultado, id?: string): Cobranca => {
  if (!r.ok) throw new Error(r.erro)
  const c = r.estado.locacoes[0]!.cobrancas.find((x) => !id || x.id === id)
  if (!c) throw new Error('cobrança não encontrada')
  return c
}

/** Cobrança de 2026-11 com boleto, vencida em 2026-11-10: para os testes que enviam em `25/11/2026`. */
export const comBoletoNovembro = (): Estado => comCobrancas(cobrancaDe('2026-11', { boleto: boletoPronto() }))
/** `comBoletoNovembro` com o comprovante `cc-1` do cliente aguardando conferência. */
export const comComprovantePendente = (): Estado =>
  comCobrancas(cobrancaDe('2026-11', {
    boleto: boletoPronto(),
    comprovantesCliente: [{
      id: 'cc-1', documentoId: DOC, nome: 'pix.png', valor: 1500, data: '2026-11-24',
      enviadoEm: '25/11/2026 10:00', enviadoPor: cliente.nome, estado: 'pendente',
    }],
  }))
