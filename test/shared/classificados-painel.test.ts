import { describe, expect, it } from 'vitest'
import { acaoDoEmail, camposAlterados, confirmacaoDaUrl, diasAte, temAlteracaoEmAnalise, voltaSegura } from '~~/shared/utils/classificados-painel'
import type { CamposAnuncio } from '~~/shared/models/classificados'

describe('voltaSegura', () => {
  it('aceita só caminho do próprio painel', () => {
    expect(voltaSegura('/anunciar/abc?acao=renovar')).toBe('/anunciar/abc?acao=renovar')
    expect(voltaSegura('/anunciar')).toBe('/anunciar')
  })
  it('recusa outra origem e variações que o navegador lê como outra origem', () => {
    for (const v of ['https://golpe.example', '//golpe.example', '/\\golpe.example', '/anunciar//golpe.example', '/admin', '/anunciarx', undefined, 5]) {
      expect(voltaSegura(v)).toBe('/anunciar')
    }
  })
})

describe('diasAte', () => {
  it('arredonda para cima e não fica negativo', () => {
    const agora = new Date('2026-01-01T00:00:00Z')
    expect(diasAte('2026-01-01T01:00:00Z', agora)).toBe(1)
    expect(diasAte('2025-12-31T00:00:00Z', agora)).toBe(0)
    expect(diasAte(null, agora)).toBe(0)
  })
})

describe('alterações', () => {
  const base = { purpose: 'venda', type: 'casa', price: 1, neighborhood: 'A', bedrooms: 1, bathrooms: 1, parking: 0, area: 10, description: 'x', whatsapp: '5567999999999' } as CamposAnuncio
  it('camposAlterados manda só o que mudou', () => {
    expect(camposAlterados(base, { ...base, price: 2 })).toEqual({ price: 2 })
    expect(camposAlterados(base, { ...base })).toEqual({})
  })
  it('pendência vazia não conta como alteração em análise', () => {
    expect(temAlteracaoEmAnalise({ situacao: 'no_ar', pendencia: null })).toBe(false)
    expect(temAlteracaoEmAnalise({ situacao: 'no_ar', pendencia: { campos: {}, fotos: null, enviadaEm: '' } })).toBe(false)
    expect(temAlteracaoEmAnalise({ situacao: 'no_ar', pendencia: { campos: { description: 'y' }, fotos: null, enviadaEm: '' } })).toBe(true)
    expect(temAlteracaoEmAnalise({ situacao: 'fora_do_ar', pendencia: { campos: { description: 'y' }, fotos: null, enviadaEm: '' } })).toBe(true)
  })
  // B1: o anúncio NOVO guarda as fotos como plano pendente; dizer "o site mostra a versão aprovada" para quem nunca
  // teve versão aprovada é falso, e o selo "Alteração em análise" ao lado de "Em análise" confunde.
  it('anúncio em análise ou recusado nunca mostra "alteração em análise", mesmo com plano de fotos', () => {
    const p = { campos: {}, fotos: [], enviadaEm: '' }
    expect(temAlteracaoEmAnalise({ situacao: 'em_analise', pendencia: p })).toBe(false)
    expect(temAlteracaoEmAnalise({ situacao: 'recusado', pendencia: p })).toBe(false)
  })
})

describe('confirmacaoDaUrl', () => {
  it('aceita signup e email, recusa o resto', () => {
    expect(confirmacaoDaUrl('https://x.test/anunciar/confirmar?token_hash=abc&type=signup')).toEqual({ tokenHash: 'abc', otp: 'signup' })
    expect(confirmacaoDaUrl('https://x.test/anunciar/confirmar?token_hash=abc&type=email')?.otp).toBe('email')
    expect(confirmacaoDaUrl('https://x.test/anunciar/confirmar?token_hash=abc&type=recovery')).toBeNull()
    expect(confirmacaoDaUrl('https://x.test/anunciar/confirmar')).toBeNull()
    expect(confirmacaoDaUrl('não é url')).toBeNull()
  })
})

describe('acaoDoEmail', () => {
  it('só reconhece renovar e encerrar', () => {
    expect(acaoDoEmail('renovar')).toBe('renovar')
    expect(acaoDoEmail('encerrar')).toBe('encerrar')
    expect(acaoDoEmail('apagar')).toBeNull()
    expect(acaoDoEmail(undefined)).toBeNull()
  })
})
