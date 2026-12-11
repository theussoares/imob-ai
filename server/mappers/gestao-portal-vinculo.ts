import type { Database } from '~~/shared/types/database.types'
import type { PapelPortal } from '~~/shared/models/portal-gestao'

// Sem `aviso_fim_acesso_em` (0071): marca do cron do aviso, não faz parte do vínculo de domínio e nenhuma leitura do
// vínculo a seleciona.
type LinhaVinculo = Omit<Database['public']['Tables']['gestao_portal_vinculos']['Row'], 'aviso_fim_acesso_em'>

/**
 * Quem, dentro da locação, recebeu o acesso. Posicional (`fiador:n` é o índice em
 * `garantia.fiadores`) porque a pessoa da locação não tem id próprio — a mesma
 * restrição que a migration 0065 fixa no check de `pessoa_ref`.
 */
export type PessoaRef = 'locatario' | 'locador' | `fiador:${0 | 1 | 2}`

export interface VinculoPortal {
  id: string
  locacaoId: string
  papel: PapelPortal
  pessoaRef: PessoaRef
  portalUserId: string
  criadoPor: string
  criadoEm: string
}

const PESSOA_REF = /^(locatario|locador|fiador:[0-2])$/

export const ehPessoaRef = (v: unknown): v is PessoaRef => typeof v === 'string' && PESSOA_REF.test(v)

/** O papel nunca vem do cliente: sai da pessoa, e a 0065 confere a coerência no banco. */
export function papelDaPessoa(r: PessoaRef): PapelPortal {
  if (r === 'locatario') return 'inquilino'
  if (r === 'locador') return 'proprietario'
  return 'fiador'
}

export function toVinculoPortal(row: LinhaVinculo): VinculoPortal {
  return {
    id: row.id,
    locacaoId: row.locacao_id,
    papel: row.papel as PapelPortal,
    pessoaRef: row.pessoa_ref as PessoaRef,
    portalUserId: row.portal_user_id,
    criadoPor: row.criado_por,
    criadoEm: row.created_at,
  }
}
