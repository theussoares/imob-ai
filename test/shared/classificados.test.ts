import { describe, expect, test } from 'vitest'
import {
  camposImediatos,
  camposModerados,
  contaParaLimite,
  diaBrasilia,
  faixaPreco,
  normalizarWhatsapp,
  podeAprovar,
  tituloDoAnuncio,
  type SituacaoAnuncio,
} from '~~/shared/models/classificados'

describe('normalizarWhatsapp', () => {
  test.each(['(67) 99999-9999', '67999999999', '+55 67 99999-9999'])('%s vira formato internacional', (raw) => {
    expect(normalizarWhatsapp(raw)).toBe('5567999999999')
  })
  test('fixo de 10 dígitos ganha o 55', () => {
    expect(normalizarWhatsapp('(67) 3333-4444')).toBe('556733334444')
  })
  test('curto demais ou longo demais é recusado', () => {
    expect(normalizarWhatsapp('9999')).toBeNull()
    expect(normalizarWhatsapp('55 67 99999-9999 99')).toBeNull()
  })
})

describe('diaBrasilia', () => {
  // 23:30 em Brasília já é o dia seguinte em UTC: o contador e o sal diários
  // seguem o dia de quem usa o site, não o do servidor.
  test('02:30 UTC ainda é o dia anterior em Brasília', () => {
    expect(diaBrasilia(new Date('2026-12-18T02:30:00Z'))).toBe('2026-12-17')
  })
  test('03:00 UTC é meia-noite em Brasília', () => {
    expect(diaBrasilia(new Date('2026-12-18T03:00:00Z'))).toBe('2026-12-18')
  })
})

describe('contaParaLimite', () => {
  test.each<[SituacaoAnuncio, boolean]>([
    ['em_analise', true],
    ['no_ar', true],
    ['recusado', false],
    ['fora_do_ar', false],
    ['encerrado', false],
  ])('%s -> %s', (s, esperado) => {
    expect(contaParaLimite(s)).toBe(esperado)
  })
})

describe('podeAprovar', () => {
  const campos = { whatsapp: '5567999999999' } as never
  test('sem número conferido não aprova', () => {
    expect(podeAprovar({ numeroConferido: null, campos, pendencia: null })).toBe(false)
  })
  test('pendência com outro WhatsApp invalida a conferência antiga', () => {
    const pendencia = { campos: { whatsapp: '5567888888888' }, fotos: null, enviadaEm: 'x' }
    expect(podeAprovar({ numeroConferido: '5567999999999', campos, pendencia })).toBe(false)
  })
  test('número igual ao efetivo aprova', () => {
    expect(podeAprovar({ numeroConferido: '5567999999999', campos, pendencia: null })).toBe(true)
    const pendencia = { campos: { whatsapp: '5567888888888' }, fotos: null, enviadaEm: 'x' }
    expect(podeAprovar({ numeroConferido: '5567888888888', campos, pendencia })).toBe(true)
  })
})

describe('tituloDoAnuncio', () => {
  test('casa de aluguel com quartos', () => {
    expect(tituloDoAnuncio({ type: 'casa', purpose: 'aluguel', bedrooms: 3, neighborhood: 'Jardim Alvorada' }))
      .toBe('Casa com 3 quartos para alugar no Jardim Alvorada')
  })
  test('singular e venda', () => {
    expect(tituloDoAnuncio({ type: 'casa', purpose: 'venda', bedrooms: 1, neighborhood: 'Centro' }))
      .toBe('Casa com 1 quarto à venda no Centro')
  })
  test('tipo sem quartos omite quartos', () => {
    expect(tituloDoAnuncio({ type: 'terreno', purpose: 'venda', bedrooms: 0, neighborhood: 'Centro' }))
      .toBe('Terreno à venda no Centro')
  })
  test('zero quartos em tipo residencial também omite', () => {
    expect(tituloDoAnuncio({ type: 'casa', purpose: 'aluguel', bedrooms: 0, neighborhood: 'Centro' }))
      .toBe('Casa para alugar no Centro')
  })
})

describe('camposImediatos / camposModerados', () => {
  test('só o preço passa sem moderação', () => {
    const p = { price: 1500, neighborhood: 'Centro', whatsapp: '5567999999999' }
    expect(camposImediatos(p)).toEqual({ price: 1500 })
    expect(camposModerados(p)).toEqual({ neighborhood: 'Centro', whatsapp: '5567999999999' })
  })
  test('sem preço, nada imediato', () => {
    expect(camposImediatos({ neighborhood: 'Centro' })).toEqual({})
  })
})

describe('faixaPreco', () => {
  test('limite inferior entra na faixa de cima', () => {
    expect(faixaPreco('aluguel', 1000)).toBe('1.000–2.000')
    expect(faixaPreco('aluguel', 999)).toBe('até 1.000')
  })
  test('demais faixas', () => {
    expect(faixaPreco('aluguel', 3500)).toBe('acima de 3.500')
    expect(faixaPreco('venda', 150_000)).toBe('até 200 mil')
    expect(faixaPreco('venda', 500_000)).toBe('400–700 mil')
    expect(faixaPreco('venda', 700_000)).toBe('acima de 700 mil')
  })
})
