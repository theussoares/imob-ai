import { describe, expect, it } from 'vitest'
import { itensDoMenu, matrizPadrao, MENU, menuVisivel } from '../../domain/permissions'
import type { Perfil } from '../../domain/types'

const CHAVES = ['classificados', 'classificadosFila', 'classificadosDenuncias', 'classificadosCadastrar'] as const
const chavesDoMenu = (perfil: Perfil, ligados: { vistorias: boolean; classificados: boolean }) =>
  itensDoMenu(matrizPadrao(), perfil, ligados).map((i) => i.chave)

describe('menu de classificados', () => {
  it('as quatro entradas existem e apontam para as telas', () => {
    expect(MENU.filter((i) => i.chave.startsWith('classificados')).map((i) => [i.chave, i.rota])).toEqual([
      ['classificados', '/gestao/classificados'],
      ['classificadosFila', '/gestao/classificados/fila'],
      ['classificadosDenuncias', '/gestao/classificados/denuncias'],
      ['classificadosCadastrar', '/gestao/classificados/cadastrar'],
    ])
  })

  it('só aparecem com o recurso ligado no tenant', () => {
    const sem = chavesDoMenu('dono', { vistorias: true, classificados: false })
    for (const c of CHAVES) expect(sem).not.toContain(c)
    const com = chavesDoMenu('dono', { vistorias: true, classificados: true })
    for (const c of CHAVES) expect(com).toContain(c)
  })

  // O servidor exige `admin` em toda rota de moderação (exigirModeracao): um item de menu que levasse a um 403 seria pior que o item ausente.
  it('seguem a permissão `admin`, a mesma que o servidor exige', () => {
    const m = matrizPadrao()
    for (const c of CHAVES) {
      expect(menuVisivel(m, 'dono', c)).toBe(true)
      expect(menuVisivel(m, 'recepcao', c)).toBe(false)
      expect(menuVisivel(m, 'corretor', c)).toBe(false)
    }
    m.admin.recepcao = 'sim'
    expect(menuVisivel(m, 'recepcao', 'classificadosFila')).toBe(true)
  })

  it('o vistoriador continua vendo só Vistorias', () => {
    expect(chavesDoMenu('vistoriador', { vistorias: true, classificados: true })).toEqual(['vistorias'])
  })

  it('Vistorias segue a própria flag, independente da de classificados', () => {
    expect(chavesDoMenu('dono', { vistorias: false, classificados: true })).not.toContain('vistorias')
    expect(chavesDoMenu('dono', { vistorias: true, classificados: false })).toContain('vistorias')
  })
})
