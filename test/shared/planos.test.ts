import { describe, expect, test } from 'vitest'
import * as roteiro from '~~/app/utils/moradi-roteiro'
import { ADICIONAIS, LIMITES, emAviso, mensagemLimite, noLimite, textoAviso, type UsoRecurso } from '~~/shared/models/planos'

/** Quando avisar e o que dizer. A ameaça é a recusa ser a primeira notícia do limite. */
const u = (uso: number, limite: number | null = 30, resto: Partial<UsoRecurso> = {}): UsoRecurso => ({
  recurso: 'imoveis',
  plano: 'corretor',
  uso,
  limite,
  ...resto,
})

describe('aviso a partir de 80%', () => {
  test.each([
    [0, false, false],
    [23, false, false],
    [24, true, false],
    [29, true, false],
    [30, true, true],
    [45, true, true],
  ])('%i de 30: avisa=%s, no limite=%s', (uso, avisa, limite) => {
    expect(emAviso(u(uso))).toBe(avisa)
    expect(noLimite(u(uso))).toBe(limite)
    expect(textoAviso(u(uso)) !== null).toBe(avisa)
  })

  test('Sob medida sem número combinado nunca avisa nem trava, em nenhum recurso', () => {
    for (const recurso of ['imoveis', 'usuarios', 'contratos'] as const) {
      const livre = u(100_000, null, { plano: 'sob_medida', recurso })
      expect(emAviso(livre)).toBe(false)
      expect(noLimite(livre)).toBe(false)
      expect(textoAviso(livre)).toBeNull()
    }
  })

  test('recurso que o plano não inclui trava, mas não avisa "0 de 0"', () => {
    const c = u(0, 0, { recurso: 'contratos' })
    expect(noLimite(c)).toBe(true)
    expect(textoAviso(c)).toBeNull()
  })
})

describe('textos', () => {
  test('perto do limite diz só o uso; no limite diz também a saída', () => {
    expect(textoAviso(u(25))).toBe('Você usa 25 de 30 imóveis ativos do plano Corretor.')
    expect(textoAviso(u(30))).toMatch(/^Você usa 30 de 30 imóveis ativos do plano Corretor\. Salve como rascunho/)
  })

  test('recusa: plano, limite, uso real (mesmo acima) e o que fazer', () => {
    expect(mensagemLimite(u(42))).toBe(
      'Seu plano Corretor permite 30 imóveis ativos, e você já tem 42. Salve como rascunho, despublique outro imóvel ou fale com a Moradi para ampliar o plano.',
    )
    expect(mensagemLimite(u(1, 1, { recurso: 'usuarios' }))).toContain('permite 1 usuário,')
    expect(mensagemLimite(u(0, 0, { recurso: 'contratos' }))).toBe(
      'O plano Corretor não inclui contratos. Fale com a Moradi para mudar de plano.',
    )
  })
})

test('a landing e o chat usam os mesmos objetos que a trava, não uma cópia', () => {
  expect(roteiro.LIMITES).toBe(LIMITES)
  expect(roteiro.ADICIONAIS).toBe(ADICIONAIS)
})
