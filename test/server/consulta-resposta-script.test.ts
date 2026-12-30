import { afterEach, expect, test, vi } from 'vitest'
import { cifrar } from '~~/server/utils/cofre'
// @ts-expect-error — script .mjs sem tipos, usado pelo suporte fora do app
import { abrirResposta } from '../../scripts/consulta-resposta.mjs'

/**
 * No primeiro uso real, com o parser ainda provisório, o erro mais provável é a resposta da
 * Rede Busca vir num formato que não reconhecemos — e ela só existe cifrada em
 * `gestao_consultas.xml_cifrado` (testes reais não são feitos: cada consulta é cobrada). O
 * script é o único jeito de lê-la; se o formato do cofre mudar e ele não acompanhar, a
 * gente descobre no dia do incidente. Aqui descobre antes.
 */
const CHAVE = 'k'.repeat(40)
afterEach(() => vi.unstubAllGlobals())

test('abre o que o cofre `consulta` cifrou, com a mesma chave', () => {
  vi.stubGlobal('useRuntimeConfig', () => ({ consultaEncryptionKey: CHAVE }))
  const guardado = cifrar('<retorno><erro><codigo>7</codigo></erro></retorno>', 'consulta')
  expect(abrirResposta(guardado, CHAVE)).toBe('<retorno><erro><codigo>7</codigo></erro></retorno>')
})

test('chave errada ou valor estragado: erro claro, nunca texto lixo', () => {
  vi.stubGlobal('useRuntimeConfig', () => ({ consultaEncryptionKey: CHAVE }))
  const guardado = cifrar('<retorno/>', 'consulta')
  expect(() => abrirResposta(guardado, 'x'.repeat(40))).toThrow()
  expect(() => abrirResposta('v1:quebrado', CHAVE)).toThrow(/formato/)
})
