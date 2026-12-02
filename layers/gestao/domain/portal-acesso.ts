import type { PapelPortal } from '~~/shared/models/portal-gestao'
import type { Locacao, Pessoa } from './types'

/**
 * Acesso à Área do Cliente por pessoa da locação, no formato que `GET .../portal` devolve.
 * Este arquivo é a versão do DEMO (mock): o servidor decide de verdade, e as frases abaixo são as
 * dele para a tela mostrar o mesmo texto nos dois modos.
 */

export type PessoaRefPortal = 'locatario' | 'locador' | 'fiador:0' | 'fiador:1' | 'fiador:2'

export interface AcessoPortal {
  pessoaRef: PessoaRefPortal
  papel: PapelPortal
  nome: string
  email: string | null
  vinculoId: string | null
  motivoBloqueio: string | null
}

/** O que o servidor devolve ao liberar: o vínculo vale mesmo se o e-mail não saiu. */
export interface ResultadoLiberacaoPortal {
  acessos: AcessoPortal[]
  emailEnviado: boolean
  motivoFalha: string | null
}

/** Vínculo guardado pelo demo: nome e e-mail ficam congelados na liberação, como a conta do cliente no servidor. */
export interface VinculoDemo {
  id: string
  pessoaRef: PessoaRefPortal
  nome: string
  email: string
}

export const MSG_SEM_EMAIL = 'Cadastre o e-mail para liberar o acesso.'
export const MSG_ORFAO = 'Esta pessoa não está mais na locação.'
const MSG_REVOGAR_ANTES = 'Revogue o acesso antigo desta posição antes de liberar esta pessoa.'
const MSG_JA_TEM = 'Esta pessoa já tem acesso à Área do Cliente.'

export const papelDe = (r: PessoaRefPortal): PapelPortal => (r === 'locatario' ? 'inquilino' : r === 'locador' ? 'proprietario' : 'fiador')

const emailDe = (p: Pessoa | undefined): string => (p?.email ?? '').trim().toLowerCase()

/** Fiador só existe se a garantia o lista (e só os 3 primeiros contam, como no servidor). */
export function pessoasDaLocacao(l: Pick<Locacao, 'locatario' | 'locador' | 'garantia'>): { ref: PessoaRefPortal; pessoa: Pessoa }[] {
  const fiadores = (l.garantia?.tipo === 'Fiador' ? (l.garantia.fiadores ?? []) : []).slice(0, 3).map((pessoa, i) => ({ ref: `fiador:${i}` as PessoaRefPortal, pessoa }))
  return [{ ref: 'locatario', pessoa: l.locatario }, { ref: 'locador', pessoa: l.locador }, ...fiadores]
}

/**
 * O vínculo é da POSIÇÃO. Se a pessoa saiu, ou outra ocupa `fiador:n` agora, ele continua valendo:
 * aparece à parte, revogável, em vez de sumir da tela e seguir dando acesso. Locatário e locador
 * não trocam de posição; fiador só é a mesma pessoa se o e-mail bate.
 */
function ehOrfao(v: VinculoDemo, pessoa: Pessoa | undefined): boolean {
  if (!pessoa) return true
  return v.pessoaRef.startsWith('fiador') && emailDe(pessoa) !== v.email
}

export function acessosDaLocacao(l: Pick<Locacao, 'locatario' | 'locador' | 'garantia'>, vinculos: VinculoDemo[]): AcessoPortal[] {
  const pessoas = pessoasDaLocacao(l)
  const orfaos = vinculos.filter((v) => ehOrfao(v, pessoas.find((p) => p.ref === v.pessoaRef)?.pessoa))
  const linhas = pessoas.map(({ ref, pessoa }): AcessoPortal => {
    const vinculo = vinculos.find((v) => v.pessoaRef === ref && !orfaos.includes(v))
    const email = vinculo ? vinculo.email : emailDe(pessoa) || null
    return {
      pessoaRef: ref,
      papel: papelDe(ref),
      nome: vinculo?.nome ?? pessoa.nome,
      email,
      vinculoId: vinculo?.id ?? null,
      motivoBloqueio: vinculo || email ? null : MSG_SEM_EMAIL,
    }
  })
  const deOrfaos = orfaos.map((v): AcessoPortal => ({ pessoaRef: v.pessoaRef, papel: papelDe(v.pessoaRef), nome: v.nome, email: v.email, vinculoId: v.id, motivoBloqueio: MSG_ORFAO }))
  return [...linhas, ...deOrfaos]
}

export type NovoVinculo = { ok: true; vinculo: VinculoDemo } | { ok: false; erro: string }

/** Valida e monta o vínculo; quem chama grava. `id` entra por parâmetro para o teste não depender de relógio. */
export function novoVinculo(l: Pick<Locacao, 'locatario' | 'locador' | 'garantia'>, vinculos: VinculoDemo[], pessoaRef: PessoaRefPortal, id: string): NovoVinculo {
  const pessoa = pessoasDaLocacao(l).find((p) => p.ref === pessoaRef)?.pessoa
  if (!pessoa) return { ok: false, erro: 'Pessoa não encontrada nesta locação.' }
  const naPosicao = vinculos.find((v) => v.pessoaRef === pessoaRef)
  if (naPosicao) return { ok: false, erro: ehOrfao(naPosicao, pessoa) ? MSG_REVOGAR_ANTES : MSG_JA_TEM }
  const email = emailDe(pessoa)
  if (!email) return { ok: false, erro: MSG_SEM_EMAIL }
  return { ok: true, vinculo: { id, pessoaRef, nome: pessoa.nome, email } }
}
