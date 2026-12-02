import { describe, expect, test } from 'vitest'
import type { ResumoLocacaoPortal } from '~~/shared/models/portal-gestao'
import { alvoAoTrocarPapel, chaveLocacao, detalheDaChave, escolherLocacao, papeisDaLista, respostaVale } from '~~/shared/utils/portal-selecao'

const L = (id: string, papel: ResumoLocacaoPortal['papel'], encerrada = false): ResumoLocacaoPortal => ({ id, papel, imovel: id, encerrada })
const lista = [L('L-1', 'inquilino', true), L('L-2', 'inquilino'), L('L-3', 'proprietario')]

describe('escolherLocacao', () => {
  test('query válida vence', () => {
    expect(escolherLocacao(lista, 'L-3', 'proprietario')).toEqual(lista[2])
  })
  test('sem query, a primeira não encerrada', () => {
    expect(escolherLocacao(lista, '', '')).toEqual(lista[1])
  })
  test('só encerradas: a primeira mesmo assim', () => {
    expect(escolherLocacao([L('L-1', 'inquilino', true)], '', '')?.id).toBe('L-1')
  })
  // Papel que o cliente não tem naquela locação não pode abrir recorte nenhum.
  test('papel forjado para a locação não abre; cai no padrão', () => {
    expect(escolherLocacao(lista, 'L-2', 'fiador')).toEqual(lista[1])
    expect(escolherLocacao(lista, 'L-3', 'inquilino')?.papel).toBe('inquilino')
  })
  test('id inexistente cai no padrão; lista vazia é null', () => {
    expect(escolherLocacao(lista, 'L-999', 'inquilino')).toEqual(lista[1])
    expect(escolherLocacao([], 'L-1', 'inquilino')).toBeNull()
  })
  test('p sem l restringe ao papel pedido', () => {
    expect(escolherLocacao(lista, '', 'proprietario')).toEqual(lista[2])
  })
})

describe('detalheDaChave', () => {
  const det = { id: 'L-2', papel: 'inquilino' as const }
  test('troca de chave zera o detalhe', () => {
    expect(detalheDaChave(det, chaveLocacao(lista[2]))).toBeNull()
    expect(detalheDaChave(det, 'L-2:proprietario')).toBeNull()
  })
  test('recarregar a mesma chave mantém o detalhe', () => {
    expect(detalheDaChave(det, chaveLocacao(lista[1]))).toBe(det)
  })
  test('sem seleção ou sem detalhe, nada', () => {
    expect(detalheDaChave(det, '')).toBeNull()
    expect(detalheDaChave(null, 'L-2:inquilino')).toBeNull()
  })
})

describe('respostaVale', () => {
  test('resposta atrasada de chave antiga é descartada', () => {
    expect(respostaVale('L-2:inquilino', 'L-3:proprietario')).toBe(false)
  })
  test('resposta da chave atual vale; chave vazia não', () => {
    expect(respostaVale('L-3:proprietario', 'L-3:proprietario')).toBe(true)
    expect(respostaVale('', '')).toBe(false)
  })
})

describe('alvoAoTrocarPapel e papeisDaLista', () => {
  // O seletor do cabeçalho e os botões de perfil da Visão geral trocam de papel pela mesma regra; se
  // divergirem, o mesmo clique leva a locações diferentes conforme o lugar da tela.
  const mista = [L('L-1', 'inquilino', true), L('L-2', 'inquilino'), L('L-1', 'fiador'), L('L-3', 'proprietario')]

  test('fica na mesma locação quando ela existe no outro papel', () => {
    expect(alvoAoTrocarPapel(mista, 'fiador', 'L-1')).toEqual(mista[2])
  })
  test('senão, a primeira não encerrada do papel', () => {
    expect(alvoAoTrocarPapel(mista, 'inquilino', 'L-3')).toEqual(mista[1])
  })
  test('só encerradas: a primeira mesmo assim; papel ausente: nenhuma', () => {
    expect(alvoAoTrocarPapel([L('L-9', 'fiador', true)], 'fiador', undefined)?.id).toBe('L-9')
    expect(alvoAoTrocarPapel(mista, 'fiador', undefined)?.id).toBe('L-1')
    expect(alvoAoTrocarPapel([L('L-9', 'fiador')], 'proprietario', 'L-9')).toBeNull()
  })
  test('papéis sem repetição, na ordem fixa e não na ordem da lista', () => {
    expect(papeisDaLista([L('a', 'fiador'), L('b', 'inquilino'), L('c', 'fiador')])).toEqual(['inquilino', 'fiador'])
  })
})
