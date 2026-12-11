import { describe, expect, test } from 'vitest'
import { SITE_SECTIONS } from '~~/shared/models/site-sections'
import {
  gravarSecoesDoSite,
  sanitizeSiteSections,
  secoesDoSiteEfetivas,
  secoesDoSiteLigadas,
  SITE_SECTIONS_OFF,
} from '~~/shared/utils/site-sections'
import { numerosDaCarteira, numerosExibidos } from '~~/shared/utils/site-numeros'
import { itensDoMenuCompleto } from '~~/shared/utils/header-menu'
import { INTENCAO_LEAD_TYPE, mensagemDeAtendimento } from '~~/shared/utils/atendimento'
import { horariosLegiveis } from '~~/shared/utils/opening-hours'
import { catalogFiltersFromQuery, catalogFiltersToQuery } from '~~/shared/utils/catalog-query'
import { searchCriteriaParts } from '~~/shared/utils/search-lead'
import type { Tenant } from '~~/shared/models/tenant'

const todas = Object.fromEntries(SITE_SECTIONS.map((s) => [s, true])) as typeof SITE_SECTIONS_OFF

describe('site_sections: o que vai ao HTML', () => {
  test('só `true` de verdade liga; chave desconhecida some', () => {
    const s = sanitizeSiteSections({ fullHero: 'true', hoverTour: 1, statsBand: true, inventada: true })
    expect(s).toEqual({ ...SITE_SECTIONS_OFF, statsBand: true })
    expect(sanitizeSiteSections(['fullHero'])).toEqual(SITE_SECTIONS_OFF)
  })

  test('vale no site o que está ligado no /gestao E liberado pela plataforma', () => {
    const ligadas = { ...SITE_SECTIONS_OFF, fullHero: true, statsBand: true }
    const liberadas = { ...SITE_SECTIONS_OFF, statsBand: true, hoverTour: true }
    expect(secoesDoSiteEfetivas(ligadas, liberadas)).toEqual({ ...SITE_SECTIONS_OFF, statsBand: true })
  })

  test('secoesDoSiteLigadas lista só o ligado (é o que vai à consulta de entitlement)', () => {
    expect(secoesDoSiteLigadas({ ...SITE_SECTIONS_OFF, richFooter: true })).toEqual(['richFooter'])
    expect(secoesDoSiteLigadas(SITE_SECTIONS_OFF)).toEqual([])
  })
})

describe('gravarSecoesDoSite: o /gestao só mexe no que foi liberado', () => {
  test('PUT à mão não arma seção que a plataforma ainda não liberou', () => {
    // Senão ela entraria no ar sozinha no dia da liberação, sem o cliente ter
    // visto o interruptor.
    const r = gravarSecoesDoSite(SITE_SECTIONS_OFF, todas, { ...SITE_SECTIONS_OFF, statsBand: true })
    expect(r).toEqual({ ...SITE_SECTIONS_OFF, statsBand: true })
  })

  test('escolha antiga de seção hoje não liberada é preservada', () => {
    const atual = { ...SITE_SECTIONS_OFF, fullHero: true }
    const r = gravarSecoesDoSite(atual, { statsBand: true }, { ...SITE_SECTIONS_OFF, statsBand: true })
    expect(r).toEqual({ ...SITE_SECTIONS_OFF, fullHero: true, statsBand: true })
  })

  test('desligar uma liberada funciona', () => {
    const atual = { ...SITE_SECTIONS_OFF, statsBand: true }
    expect(gravarSecoesDoSite(atual, {}, { ...SITE_SECTIONS_OFF, statsBand: true })).toEqual(SITE_SECTIONS_OFF)
  })
})

describe('números da carteira: contados, nunca digitados', () => {
  const itens = [
    { purpose: 'venda' as const, neighborhood: 'Bela Vista da Lagoa', highStandard: true },
    { purpose: 'venda' as const, neighborhood: 'Bela vista da lagoa ', highStandard: false },
    { purpose: 'venda' as const, neighborhood: 'Centro', highStandard: false },
    { purpose: 'aluguel' as const, neighborhood: '', highStandard: false },
  ]

  test('grafias do mesmo bairro contam uma vez; bairro vazio não conta', () => {
    expect(numerosDaCarteira(itens)).toEqual({ aVenda: 3, paraAlugar: 1, bairros: 2, altoPadrao: 1 })
  })

  test('zero não aparece na faixa (anúncio do que não existe)', () => {
    const exibidos = numerosExibidos({ aVenda: 5, paraAlugar: 0, bairros: 1, altoPadrao: 0 })
    expect(exibidos).toEqual([
      { valor: 5, rotulo: 'imóveis à venda' },
      { valor: 1, rotulo: 'bairro atendido' },
    ])
  })
})

describe('cabeçalho flutuante', () => {
  const base = { portalEnabled: false, whatsapp: '67999999999', aboutEnabled: false, siteSections: SITE_SECTIONS_OFF }
  const t = (o: Partial<Tenant>) => ({ ...base, ...o }) as Tenant

  test('menu completo, com Comprar/Alugar nas páginas indexáveis de pretensão', () => {
    const itens = itensDoMenuCompleto(t({ aboutEnabled: true }), 'https://wa.me/x')
    expect(itens.map((i) => i.label)).toEqual(['Início', 'Comprar', 'Alugar', 'Sobre', 'Contato', 'WhatsApp'])
    expect(itens.find((i) => i.label === 'Comprar')?.to).toBe('/imoveis/a-venda')
  })

  test('sem Quem somos valendo, sem "Sobre" (link para 404)', () => {
    expect(itensDoMenuCompleto(t({}), '').map((i) => i.label)).not.toContain('Sobre')
  })

  test('Contato nunca aponta para âncora inexistente', () => {
    expect(itensDoMenuCompleto(t({}), '').find((i) => i.label === 'Contato')?.to).toBe('#contato')
    const comForm = t({ siteSections: { ...SITE_SECTIONS_OFF, contactForm: true } })
    expect(itensDoMenuCompleto(comForm, '').find((i) => i.label === 'Contato')?.to).toBe('/#atendimento')
  })
})

describe('formulário de atendimento', () => {
  test('a pretensão vira o lead_type do funil', () => {
    expect(INTENCAO_LEAD_TYPE).toEqual({
      comprar: 'busca_compra',
      alugar: 'busca_aluguel',
      vender: 'oferta_venda',
      anunciar_aluguel: 'oferta_aluguel',
    })
  })

  test('mesma mensagem para o lead e para o WhatsApp, só com o que foi preenchido', () => {
    expect(mensagemDeAtendimento({ intencao: 'vender', tipo: 'casa', regiao: ' Centro ' }, 'Tem piscina'))
      .toBe('Quero vender · casa · região: Centro — Tem piscina')
    expect(mensagemDeAtendimento({ intencao: 'alugar', tipo: '', regiao: '' })).toBe('Quero alugar')
  })
})

describe('horário legível', () => {
  test('dias seguidos viram intervalo; soltos, lista', () => {
    expect(
      horariosLegiveis([
        { days: ['Mo', 'Tu', 'We', 'Th', 'Fr'], opens: '08:00', closes: '18:00' },
        { days: ['Sa'], opens: '08:00', closes: '12:00' },
        { days: ['Mo', 'We'], opens: '19:00', closes: '21:00' },
      ]),
    ).toEqual(['Seg a Sex · 08:00 às 18:00', 'Sáb · 08:00 às 12:00', 'Seg, Qua · 19:00 às 21:00'])
  })
})

describe('busca por bairro', () => {
  const padrao = { purpose: 'venda' as const, q: '', type: '' as const, bedrooms: 0, maxPrice: 0, sort: 'rel' as const }

  test('o bairro vai e volta pela URL (link de WhatsApp abre filtrado)', () => {
    expect(catalogFiltersToQuery({ ...padrao, neighborhood: 'Jardim dos Ipês' })).toEqual({ bairro: 'Jardim dos Ipês' })
    expect(catalogFiltersFromQuery({ bairro: ' Centro ' })).toEqual({ neighborhood: 'Centro' })
  })

  test('o lead do catálogo vazio conta o bairro escolhido', () => {
    expect(searchCriteriaParts({ ...padrao, neighborhood: 'Centro' })).toEqual(['no bairro Centro'])
  })
})
