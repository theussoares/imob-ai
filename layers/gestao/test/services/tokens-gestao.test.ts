import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardarTokens, renovar, renovarSessao, tokenAtual } from '../../app/services/tokensGestao'

/**
 * O vistoriador passa horas sem sinal com a tela de campo aberta, e a fila tenta enviar nesse tempo. Se uma
 * renovação que falhou POR FALTA DE REDE apagasse o token, a volta do sinal mandaria a fila sem token: 401,
 * «sessão expirada», login com 2º fator no meio da vistoria. Só a recusa do servidor (ele respondeu) apaga.
 */
const erroDeRede = () => Object.assign(new TypeError('Failed to fetch'), { response: undefined })
const recusa = (statusCode: number) => Object.assign(new Error('Unauthorized'), { statusCode, response: { status: statusCode } })

describe('renovação do token de acesso', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('falha de rede mantém o token que havia', async () => {
    await guardarTokens({ accessToken: 'tok-1', expiresAt: null })
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue(erroDeRede()))
    expect(await renovarSessao()).toBe(false)
    expect(tokenAtual()).toBe('tok-1')
  })

  it('recusa do servidor apaga o token', async () => {
    await guardarTokens({ accessToken: 'tok-1', expiresAt: null })
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue(recusa(401)))
    expect(await renovarSessao()).toBe(false)
    expect(tokenAtual()).toBeNull()
  })
})

describe('motivo da falha na renovação', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('distingue servidor que recusou de rede que não respondeu', async () => {
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue(erroDeRede()))
    expect(await renovar()).toBe('sem-rede')
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue(recusa(401)))
    expect(await renovar()).toBe('recusada')
    vi.stubGlobal('$fetch', vi.fn().mockResolvedValue({ accessToken: 'tok-2', expiresAt: null }))
    expect(await renovar()).toBe('ok')
    expect(tokenAtual()).toBe('tok-2')
  })
})
