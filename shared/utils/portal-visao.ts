import { ROTULO_CATEGORIA } from '~~/layers/gestao/domain/documentos'
import type { CategoriaDocumento } from '~~/layers/gestao/domain/types'
import type { CobrancaInquilino, DocumentoPortal } from '../models/portal-gestao'
import { separarCobrancas } from './portal-financeiro'

/**
 * Visão geral e Documentos da Área do Cliente. Puras pelo mesmo motivo de `portal-financeiro.ts`: os testes
 * não montam Vue, e o cartão «Próximo aluguel» é o número que o inquilino usa para decidir se está em dia.
 */

/** A mesma ordem do Financeiro (vencimento mais antigo primeiro): o cartão e a lista não podem discordar. */
export function proximoAluguel(cobrancas: readonly CobrancaInquilino[]): CobrancaInquilino | null {
  return separarCobrancas(cobrancas).emAberto[0] ?? null
}

/** «Olá, Maria», e não o nome completo do cadastro: a saudação é para a pessoa, não para o contrato. */
export function primeiroNome(nome: string | null | undefined): string {
  return (nome ?? '').trim().split(/\s+/)[0] ?? ''
}

export interface GrupoDocumentos {
  categoria: string
  rotulo: string
  documentos: DocumentoPortal[]
}

/**
 * Documentos da locação agrupados por categoria, SEM a financeira. O repositório já a deixa de fora
 * (`listarVisiveisAoCliente`); repetir aqui é deliberado: boleto e comprovante só podem chegar ao cliente
 * pela cobrança, que diz de qual mês são e se já foram conferidos, e uma mudança no filtro do servidor não
 * pode fazê-los aparecer soltos nesta tela.
 */
export function documentosDoPortal(docs: readonly DocumentoPortal[]): GrupoDocumentos[] {
  const grupos = new Map<string, DocumentoPortal[]>()
  for (const d of docs) {
    if (d.categoria === 'financeiro') continue
    grupos.set(d.categoria, [...(grupos.get(d.categoria) ?? []), d])
  }
  return [...grupos.entries()]
    .map(([categoria, documentos]) => ({
      categoria,
      rotulo: ROTULO_CATEGORIA[categoria as CategoriaDocumento] ?? 'Outros',
      documentos: [...documentos].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    }))
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))
}

export function tamanhoArquivo(bytes: number): string {
  if (!(bytes > 0)) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
}
