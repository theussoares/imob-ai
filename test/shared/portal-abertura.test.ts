import { describe, expect, it } from 'vitest'
import { ABERTURA_MS, valorContado } from '~~/shared/utils/portal-abertura'

describe('valorContado', () => {
  it('começa em zero e termina no valor exato', () => {
    expect(valorContado(2000, 0)).toBe(0)
    // 0.1 + 0.2 não é 0.3: o fim precisa ser o alvo, não um arredondamento perto dele.
    expect(valorContado(1999.99, 1)).toBe(1999.99)
    expect(valorContado(1999.99, 1.4)).toBe(1999.99)
  })

  it('nunca passa do alvo nem volta para trás', () => {
    let anterior = 0
    for (let p = 0; p <= 1; p += 0.05) {
      const v = valorContado(2000, p)
      expect(v).toBeGreaterThanOrEqual(anterior)
      expect(v).toBeLessThanOrEqual(2000)
      anterior = v
    }
  })

  it('desacelera: na metade do tempo já passou bem da metade do valor', () => {
    expect(valorContado(1000, 0.5)).toBeGreaterThan(800)
  })

  it('arredonda em centavos', () => {
    const v = valorContado(1234.56, 0.37)
    expect(Math.round(v * 100) / 100).toBe(v)
  })

  it('progresso inválido ou alvo inválido não vira NaN na tela', () => {
    expect(valorContado(2000, Number.NaN)).toBe(0)
    expect(valorContado(Number.NaN, 0.5)).toBe(0)
    expect(valorContado(2000, -1)).toBe(0)
  })
})

describe('ABERTURA_MS', () => {
  it('cabe em menos de 2 s do primeiro traço ao fim da saída', () => {
    // A abertura esconde o carregamento; mais longa que isso, ela passa a ser a espera.
    expect(ABERTURA_MS.inicioSaida + ABERTURA_MS.saida).toBeLessThan(2000)
    expect(ABERTURA_MS.saidaRapida).toBeLessThan(ABERTURA_MS.saida)
  })
})
