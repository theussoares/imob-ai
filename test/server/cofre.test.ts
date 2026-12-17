import { createHash } from 'node:crypto'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cifrar, decifrar, hmacDeDocumento } from '~~/server/utils/cofre'

/**
 * A senha da Rede Busca e o XML da consulta cadastral passam pelo mesmo cofre da
 * chave do Asaas, mas com chave-mestra PRÓPRIA: vazar uma não pode abrir a outra.
 * E o HMAC do documento é o que deixa achar «este CPF já foi consultado» sem
 * guardar o CPF — só serve se não der para refazer a conta sem a chave.
 */

const PAGAMENTOS = 'p'.repeat(40)
const CONSULTA = 'c'.repeat(40)

function config(c: { paymentsEncryptionKey?: string; consultaEncryptionKey?: string }) {
  vi.stubGlobal('useRuntimeConfig', () => ({ paymentsEncryptionKey: '', consultaEncryptionKey: '', ...c }))
}

afterEach(() => vi.unstubAllGlobals())

describe('cofre com duas chaves', () => {
  test('o que a chave de consulta cifra a de pagamentos não abre', () => {
    config({ paymentsEncryptionKey: PAGAMENTOS, consultaEncryptionKey: CONSULTA })
    expect(() => decifrar(cifrar('x', 'consulta'), 'pagamentos')).toThrow()
  })

  test('ida e volta com a chave de consulta, senha com «_» intacta', () => {
    config({ consultaEncryptionKey: CONSULTA })
    expect(decifrar(cifrar('s3nh_a', 'consulta'), 'consulta')).toBe('s3nh_a')
  })

  test('sem a chave de consulta: 503 que fala de consulta, mesmo com a de pagamentos presente', () => {
    config({ paymentsEncryptionKey: PAGAMENTOS })
    expect(() => cifrar('x', 'consulta')).toThrow(/consulta cadastral ainda não está habilitada/)
  })

  test('o default continua sendo pagamentos (os usos do Asaas não mudam)', () => {
    config({ paymentsEncryptionKey: PAGAMENTOS })
    expect(decifrar(cifrar('chave'))).toBe('chave')
  })
})

describe('hmacDeDocumento', () => {
  test('mesmo valor com e sem máscara, para CPF e CNPJ', () => {
    config({ consultaEncryptionKey: CONSULTA })
    expect(hmacDeDocumento('529.982.247-25')).toBe(hmacDeDocumento('52998224725'))
    expect(hmacDeDocumento('11.222.333/0001-81')).toBe(hmacDeDocumento('11222333000181'))
    expect(hmacDeDocumento('52998224725')).not.toBe(hmacDeDocumento('11222333000181'))
  })

  test('não é o sha256 cru (refazível sem a chave) nem carrega os dígitos', () => {
    config({ consultaEncryptionKey: CONSULTA })
    const h = hmacDeDocumento('52998224725')
    expect(h).not.toBe(createHash('sha256').update('52998224725').digest('hex'))
    expect(h).not.toContain('52998224725')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
  })

  test('chave diferente, HMAC diferente', () => {
    config({ consultaEncryptionKey: CONSULTA })
    const a = hmacDeDocumento('52998224725')
    config({ consultaEncryptionKey: 'd'.repeat(40) })
    expect(hmacDeDocumento('52998224725')).not.toBe(a)
  })

  test('sem a chave de consulta: 503 antes de qualquer coisa', () => {
    config({})
    expect(() => hmacDeDocumento('52998224725')).toThrow(/consulta cadastral ainda não está habilitada/)
  })
})
