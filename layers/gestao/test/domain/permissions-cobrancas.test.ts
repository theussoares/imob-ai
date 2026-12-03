import { describe, expect, test } from 'vitest'
import { alterarPermissao, capacidades, matrizComPadrao, matrizPadrao, menuVisivel, sessaoDoPerfil } from '../../domain/permissions'
import type { MatrizPermissoes } from '../../domain/types'

describe('permissão «Cobranças do aluguel»', () => {
  test('padrão: só Dono e Jurídico têm cobranças do aluguel', () => {
    const m = matrizPadrao()
    expect(m.cobrancasAluguel).toEqual({ corretor: 'nao', recepcao: 'nao', juridico: 'sim', dono: 'sim', vistoriador: 'nao' })
  })

  test('matriz salva antes da permissão recebe o padrão', () => {
    const { cobrancasAluguel, ...antiga } = matrizPadrao()
    expect(matrizComPadrao(antiga).cobrancasAluguel.juridico).toBe('sim')
  })

  test('quem tem valores tem cobranças do aluguel; recepção com a chave vê o Financeiro', () => {
    const m = alterarPermissao(matrizPadrao(), 'cobrancasAluguel', 'recepcao', 'sim')
    if (!m.ok) throw new Error(m.erro)
    expect(capacidades(m.matriz, sessaoDoPerfil('recepcao')).cobrancasAluguel).toBe(true)
    expect(capacidades(m.matriz, sessaoDoPerfil('recepcao')).valores).toBe(false)
    expect(menuVisivel(m.matriz, 'recepcao', 'financeiro')).toBe(true)
    const semChave = { ...matrizPadrao(), cobrancasAluguel: { corretor: 'nao', recepcao: 'nao', juridico: 'nao', dono: 'nao' } } as MatrizPermissoes
    expect(capacidades(semChave, sessaoDoPerfil('juridico')).cobrancasAluguel).toBe(true)
  })

  test('aceita só sim ou não', () => {
    expect(alterarPermissao(matrizPadrao(), 'cobrancasAluguel', 'corretor', 'proprio').ok).toBe(false)
  })
})
