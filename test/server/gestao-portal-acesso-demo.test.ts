import { describe, expect, test } from 'vitest'
import { acessosDaLocacao, novoVinculo, type VinculoDemo } from '~~/layers/gestao/domain/portal-acesso'
import type { Locacao } from '~~/layers/gestao/domain/types'

/**
 * O demo precisa devolver a mesma forma que o servidor (`gestao-portal-acesso.ts`): a tela é uma só
 * e é conferida no demo. Estes casos são os de comportamento que a tela depende: sem e-mail
 * bloqueia, fiador removido vira linha órfã revogável, posição ocupada não aceita outra pessoa.
 */
const base = (over: Partial<Pick<Locacao, 'garantia'>> = {}): Pick<Locacao, 'locatario' | 'locador' | 'garantia'> => ({
  locatario: { nome: 'Ana', cpf: '1', email: 'ana@x.com' },
  locador: { nome: 'Beto', cpf: '2' },
  ...over,
})

const fiadorGarantia = (...emails: string[]) => ({ tipo: 'Fiador' as const, detalhe: '', fiadores: emails.map((email, i) => ({ nome: `F${i}`, cpf: '3', email })) })

describe('acessos do demo', () => {
  test('pessoa sem e-mail vem bloqueada com a dica; com e-mail, liberável', () => {
    const [loc, lcd] = acessosDaLocacao(base(), [])
    expect(loc).toMatchObject({ pessoaRef: 'locatario', papel: 'inquilino', email: 'ana@x.com', vinculoId: null, motivoBloqueio: null })
    expect(lcd).toMatchObject({ pessoaRef: 'locador', papel: 'proprietario', email: null, motivoBloqueio: 'Cadastre o e-mail para liberar o acesso.' })
  })

  test('fiadores só existem com garantia Fiador, no máximo 3', () => {
    expect(acessosDaLocacao(base({ garantia: { tipo: 'Caução', detalhe: '', fiadores: [{ nome: 'X', cpf: '1' }] } }), [])).toHaveLength(2)
    expect(acessosDaLocacao(base({ garantia: fiadorGarantia('a@x', 'b@x', 'c@x', 'd@x') }), []).map((a) => a.pessoaRef)).toEqual(['locatario', 'locador', 'fiador:0', 'fiador:1', 'fiador:2'])
  })

  test('liberar cria vínculo e a linha passa a mostrar a conta que recebeu o acesso', () => {
    const l = base()
    const r = novoVinculo(l, [], 'locatario', 'v1')
    expect(r).toMatchObject({ ok: true })
    const vinculos = r.ok ? [r.vinculo] : []
    expect(acessosDaLocacao({ ...l, locatario: { nome: 'Ana', cpf: '1', email: 'outro@x.com' } }, vinculos)[0]).toMatchObject({ vinculoId: 'v1', email: 'ana@x.com', motivoBloqueio: null })
    expect(novoVinculo(l, vinculos, 'locatario', 'v2')).toEqual({ ok: false, erro: 'Esta pessoa já tem acesso à Área do Cliente.' })
  })

  test('recusa sem e-mail e pessoa inexistente', () => {
    expect(novoVinculo(base(), [], 'locador', 'v')).toEqual({ ok: false, erro: 'Cadastre o e-mail para liberar o acesso.' })
    expect(novoVinculo(base(), [], 'fiador:0', 'v')).toEqual({ ok: false, erro: 'Pessoa não encontrada nesta locação.' })
  })

  test('fiador removido ou trocado vira linha órfã revogável e barra a posição até revogar', () => {
    const v: VinculoDemo = { id: 'v9', pessoaRef: 'fiador:0', nome: 'Antigo', email: 'antigo@x' }
    const removido = acessosDaLocacao(base(), [v])
    expect(removido.at(-1)).toMatchObject({ pessoaRef: 'fiador:0', vinculoId: 'v9', motivoBloqueio: 'Esta pessoa não está mais na locação.' })

    const trocado = base({ garantia: fiadorGarantia('novo@x') })
    const linhas = acessosDaLocacao(trocado, [v])
    expect(linhas.find((a) => a.pessoaRef === 'fiador:0' && a.motivoBloqueio === null)?.vinculoId).toBeNull()
    expect(linhas.at(-1)?.vinculoId).toBe('v9')
    expect(novoVinculo(trocado, [v], 'fiador:0', 'v')).toEqual({ ok: false, erro: 'Revogue o acesso antigo desta posição antes de liberar esta pessoa.' })
  })
})
