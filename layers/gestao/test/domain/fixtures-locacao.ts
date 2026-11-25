import type { Ator, Estado } from '../../domain/acoes'
import type { NovaLocacaoVigente } from '../../domain/acoes-locacao'
import type { ContratoLocacao, Locacao } from '../../domain/types'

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
