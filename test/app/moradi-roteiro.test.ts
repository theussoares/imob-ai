import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { ADICIONAIS, LIMITES, NO_INICIAL, PRECOS, brl, montarRoteiro } from '~~/app/utils/moradi-roteiro'

// Duas ameaças. A primeira é o beco sem saída: um nó que responde e não
// oferece nada, ou um botão que aponta para um nó que foi renomeado — no chat,
// isso é o visitante clicando e nada acontecendo. A segunda é o preço do chat
// divergir do card de plano no primeiro reajuste.

const roteiro = montarRoteiro({
  wa: (m) => `https://wa.me/5500000000000?text=${encodeURIComponent(m)}`,
  demoUrl: 'https://demo.usemoradi.com.br',
  cotaIa: 30,
})
const landing = readFileSync('app/components/MoradiLanding.vue', 'utf8')

describe('roteiro do chat da landing', () => {
  test('o nó inicial existe', () => {
    expect(roteiro[NO_INICIAL]).toBeDefined()
  })

  test('todo botão de nó aponta para um nó que existe', () => {
    for (const [id, no] of Object.entries(roteiro)) {
      for (const a of no.acoes) {
        if (a.tipo === 'no') expect(roteiro[a.para], `${id} → ${a.para}`).toBeDefined()
      }
    }
  })

  test('todo nó tem saída que não é só "voltar"', () => {
    for (const [id, no] of Object.entries(roteiro)) {
      if (id === NO_INICIAL) continue
      const saidas = no.acoes.filter((a) => !(a.tipo === 'no' && a.para === NO_INICIAL))
      expect(saidas.length, `nó "${id}" sem saída`).toBeGreaterThan(0)
    }
  })

  test('todo nó é alcançável a partir do início', () => {
    const visto = new Set([NO_INICIAL])
    const fila = [NO_INICIAL]
    while (fila.length) {
      for (const a of roteiro[fila.shift()!]!.acoes) {
        if (a.tipo === 'no' && !visto.has(a.para)) {
          visto.add(a.para)
          fila.push(a.para)
        }
      }
    }
    expect([...visto].sort()).toEqual(Object.keys(roteiro).sort())
  })

  test('a seção citada existe na landing', () => {
    for (const no of Object.values(roteiro)) {
      for (const a of no.acoes) {
        if (a.tipo === 'secao') expect(landing, `#${a.id}`).toContain(`id="${a.id}"`)
      }
    }
  })

  test('o chat cita os mesmos preços da constante', () => {
    const texto = roteiro.precos!.falas.join(' ')
    const { corretor, essencial, imobiliaria } = PRECOS
    for (const v of [corretor.promocao ?? corretor.mensal, essencial.mensal, essencial.anual, imobiliaria.mensal, imobiliaria.anual]) {
      expect(texto).toContain(brl(v))
    }
  })

  test('o preço sai com vírgula, e inteiro sem centavos', () => {
    expect(brl(39.9)).toBe('R$ 39,90')
    expect(brl(500)).toBe('R$ 500')
    expect(brl(215.9)).toBe('R$ 215,90')
  })

  test('o chat cita os limites da constante', () => {
    const texto = roteiro.precos!.falas.join(' ')
    for (const l of Object.values(LIMITES)) expect(texto).toContain(`${l.imoveis} imóveis`)
    expect(texto).toContain(brl(ADICIONAIS.pacoteImoveis.preco))
    expect(texto).toContain(brl(ADICIONAIS.usuarioExtra.preco))
  })

  test('o limite sobe a cada degrau', () => {
    const { corretor, essencial, imobiliaria } = LIMITES
    expect(corretor.imoveis).toBeLessThan(essencial.imoveis)
    expect(essencial.imoveis).toBeLessThan(imobiliaria.imoveis)
    expect(corretor.usuarios).toBeLessThan(essencial.usuarios)
    expect(essencial.usuarios).toBeLessThan(imobiliaria.usuarios)
    expect(essencial.contratos).toBeLessThan(imobiliaria.contratos)
  })

  test('o Corretor não tem anual', () => {
    expect(PRECOS.corretor).not.toHaveProperty('anual')
  })

  test('a landing não tem preço digitado à mão', () => {
    // Se alguém voltar a escrever "R$ 500" no template, o chat e o card deixam
    // de ter uma fonte só.
    const valores = [
      ...Object.values(PRECOS.corretor),
      ...Object.values(PRECOS.essencial),
      ...Object.values(PRECOS.imobiliaria),
      ADICIONAIS.pacoteImoveis.preco,
      ADICIONAIS.usuarioExtra.preco,
    ].filter((v): v is number => v !== null)
    for (const v of valores) {
      for (const texto of [brl(v), String(v).replace('.', ',')]) {
        expect(landing, `${texto} literal na landing`).not.toContain(`R$ ${texto}`)
      }
    }
  })

  test('a landing não fala mais em contrato ou mensalidade livre como forma de pagar', () => {
    expect(landing).not.toContain('Mensalidade livre')
    expect(landing).not.toContain('Com contrato')
  })
})
