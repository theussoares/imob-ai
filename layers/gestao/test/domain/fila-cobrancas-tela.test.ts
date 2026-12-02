import { describe, expect, test } from 'vitest'
import {
  ancoraDaCobranca, competenciaDoHash, dataDaFila, linkDaCobranca, totalDaFila, type ItemFila,
} from '../../domain/fila-cobrancas'
import { respostaCompleta, type RespostaFinanceiro, type RespostaFinanceiroCobrancas } from '../../domain/financeiro'

const item: ItemFila = { locacaoId: 'L-7', imovel: 'Casa', locatario: 'Ana', cobrancaId: 'cb-2026-11', competencia: '2026-11', vencimento: '2026-11-10' }

describe('data da fila', () => {
  // `desde` vem de dois formatos: «dd/mm/aaaa hh:mm» (pedidoEm, enviadoEm) e ISO (vencimento).
  test('ISO e «dd/mm/aaaa hh:mm» saem como dd/mm/aaaa', () => {
    expect(dataDaFila('2026-11-10')).toBe('10/11/2026')
    expect(dataDaFila('2026-11-10T08:30:00Z')).toBe('10/11/2026')
    expect(dataDaFila('24/11/2026 08:00')).toBe('24/11/2026')
  })
  test('vazio ou irreconhecível não vira lixo na tela', () => {
    expect(dataDaFila(undefined)).toBe('')
    expect(dataDaFila('')).toBe('')
    expect(dataDaFila('ontem')).toBe('')
  })
})

describe('link da cobrança', () => {
  test('aponta para a âncora que a lista da locação desenha', () => {
    expect(ancoraDaCobranca('2026-11')).toBe('cb-2026-11')
    expect(linkDaCobranca(item)).toBe('/gestao/locacao/L-7#cb-2026-11')
  })
})

describe('hash da cobrança', () => {
  const cobrancas = [{ competencia: '2026-10' }, { competencia: '2026-11' }]
  test('hash de cobrança existente devolve a competência', () => {
    expect(competenciaDoHash('#cb-2026-11', cobrancas)).toBe('2026-11')
  })
  test('cobrança inexistente, mês inválido ou outro hash: null', () => {
    expect(competenciaDoHash('#cb-2026-12', cobrancas)).toBeNull()
    expect(competenciaDoHash('#cb-2026-13', [{ competencia: '2026-13' }])).toBeNull()
    expect(competenciaDoHash('#historico', cobrancas)).toBeNull()
    expect(competenciaDoHash('', cobrancas)).toBeNull()
  })
})

describe('total e discriminador', () => {
  test('soma os três grupos', () => {
    expect(totalDaFila({ semBoleto: [item], segundaVia: [item, item], comprovantes: [] })).toBe(3)
  })
  test('respostaCompleta separa a resposta de quem só cobra da completa', () => {
    const fila = { semBoleto: [], segundaVia: [], comprovantes: [] }
    const so: RespostaFinanceiroCobrancas = { fila, truncado: false }
    expect(respostaCompleta(so)).toBe(false)
    expect(respostaCompleta({ vendas: {}, locacoes: {}, competencias: [], pendencias: {}, fila, truncado: false } as unknown as RespostaFinanceiro)).toBe(true)
  })
})
