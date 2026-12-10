import { describe, expect, test } from 'vitest'
import { mailtoComMensagem, mostraAtalhoDeProblema } from '~~/shared/utils/portal-contato'

describe('contato da Área do Cliente', () => {
  test('mailto leva a mensagem no corpo, codificada', () => {
    expect(mailtoComMensagem('contato@exemplo.com.br')).toBe('mailto:contato@exemplo.com.br')
    const m = mailtoComMensagem('contato@exemplo.com.br', 'Olá! Sobre a L-2026-0001 (Apto 12 · Ed. Aurora & Cia? #3)')
    expect(m.startsWith('mailto:contato@exemplo.com.br?body=')).toBe(true)
    expect(decodeURIComponent(m.split('?body=')[1]!)).toBe('Olá! Sobre a L-2026-0001 (Apto 12 · Ed. Aurora & Cia? #3)')
    expect(m.split('?')).toHaveLength(2)
  })
  test('atalho de problema só para inquilino, com vistorias e locação ativa', () => {
    expect(mostraAtalhoDeProblema({ papel: 'inquilino', encerrada: false, temVistorias: true })).toBe(true)
    expect(mostraAtalhoDeProblema({ papel: 'inquilino', encerrada: true, temVistorias: true })).toBe(false)
    expect(mostraAtalhoDeProblema({ papel: 'inquilino', encerrada: false, temVistorias: false })).toBe(false)
    expect(mostraAtalhoDeProblema({ papel: 'proprietario', encerrada: false, temVistorias: true })).toBe(false)
    expect(mostraAtalhoDeProblema({ papel: null, encerrada: false, temVistorias: true })).toBe(false)
  })
})
