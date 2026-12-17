import { describe, expect, test } from 'vitest'
import type { PropertyCard } from '~~/shared/models/property'
import {
  aplicarRecortes,
  colecoesEditorial,
  corSobre,
  faixasDePreco,
  finalidadePrincipal,
  fotoDoCard,
  horariosEmTexto,
  leadDaIntencao,
  mensagemDoAtendimento,
  numerosDaCarteira,
  recortesDaQuery,
  selecaoDeDestaques,
  tituloDosDestaques,
} from '~~/shared/utils/editorial-vitrine'

/**
 * O que o layout Editorial decide a partir dos cards. Os testes guardam o que
 * já seria fácil errar sem ninguém ver: um número zero na capa, uma coleção que
 * aponta para uma página que dá 404, um filtro de link colado que zera a lista.
 */

let n = 0
function card(o: Partial<PropertyCard> = {}): PropertyCard {
  n++
  return {
    id: `id-${n}`,
    code: `VD-${n}`,
    title: 't',
    type: 'casa',
    purpose: 'venda',
    price: 400_000,
    neighborhood: 'Centro',
    city: 'Campo Grande',
    bedrooms: 3,
    suites: 1,
    bathrooms: 2,
    parking: 1,
    area: 120,
    highStandard: false,
    featured: false,
    images: [{ url: `https://x/${n}.jpg`, urlSm: `https://x/${n}-sm.jpg` }],
    ...o,
  }
}
const varios = (k: number, o: Partial<PropertyCard> = {}) => Array.from({ length: k }, () => card(o))

describe('faixa de números', () => {
  test('número zero não aparece', () => {
    const r = numerosDaCarteira(varios(4))
    expect(r.map((x) => x.rotulo)).toEqual(['imóveis à venda', 'bairro atendido'])
    expect(r.every((x) => x.valor > 0)).toBe(true)
  })

  test('singular quando é um só', () => {
    expect(numerosDaCarteira([card()])[0]).toEqual({ valor: 1, rotulo: 'imóvel à venda' })
  })

  test('carteira vazia não rende faixa', () => {
    expect(numerosDaCarteira([])).toEqual([])
  })
})

describe('destaques 1+4', () => {
  test('destaque marcado vem antes, e só a finalidade pedida entra', () => {
    const lista = [card(), card({ featured: true }), card({ purpose: 'aluguel', featured: true }), card({ highStandard: true })]
    const { itens, soDestaques } = selecaoDeDestaques(lista, 'venda')
    expect(itens[0]!.featured).toBe(true)
    expect(itens.every((c) => c.purpose === 'venda')).toBe(true)
    expect(itens).toHaveLength(3)
    expect(soDestaques).toBe(false)
  })

  test('completa até cinco com alto padrão antes do resto', () => {
    const lista = [...varios(3), card({ highStandard: true }), card({ featured: true })]
    const { itens } = selecaoDeDestaques(lista, 'venda')
    expect(itens).toHaveLength(5)
    expect(itens[1]!.highStandard).toBe(true)
  })

  test('quem completa não se chama "em destaque"', () => {
    expect(tituloDosDestaques(selecaoDeDestaques(varios(2), 'venda').soDestaques)).toBe('Para começar a procurar')
    expect(tituloDosDestaques(selecaoDeDestaques(varios(5, { featured: true }), 'venda').soDestaques)).toBe(
      'Imóveis em destaque',
    )
  })

  test('finalidade principal: venda, salvo carteira só de aluguel', () => {
    expect(finalidadePrincipal(varios(2, { purpose: 'aluguel' }))).toBe('aluguel')
    expect(finalidadePrincipal([card(), card({ purpose: 'aluguel' })])).toBe('venda')
    expect(finalidadePrincipal([])).toBe('venda')
  })
})

describe('coleções', () => {
  test('abaixo do piso de conteúdo não há coleção (a página de destino daria 404)', () => {
    expect(colecoesEditorial(varios(2))).toEqual([])
  })

  test('tipo aponta para a categoria; bairro, para a página de bairro', () => {
    const lista = [...varios(4, { type: 'casa', neighborhood: 'Centro' }), ...varios(3, { type: 'apartamento', neighborhood: 'Santa Fé' })]
    const hrefs = colecoesEditorial(lista).map((c) => c.href)
    expect(hrefs).toContain('/imoveis/casas-a-venda')
    expect(hrefs).toContain('/imoveis/bairro/centro')
    expect(hrefs.every((h) => h.startsWith('/imoveis/'))).toBe(true)
  })

  test('no máximo três, e a de alto padrão abre a fila', () => {
    const lista = [
      ...varios(4, { type: 'casa', neighborhood: 'Centro', highStandard: true }),
      ...varios(4, { type: 'apartamento', neighborhood: 'Santa Fé' }),
      ...varios(4, { type: 'sobrado', neighborhood: 'Tiradentes' }),
    ]
    const r = colecoesEditorial(lista)
    expect(r).toHaveLength(3)
    expect(r[0]!.href).toBe('/imoveis/a-venda?selecao=alto-padrao')
  })

  test('coleção sem foto no acervo fica com foto nula, não com endereço inventado', () => {
    const r = colecoesEditorial(varios(3, { images: [] }))
    expect(r.length).toBeGreaterThan(0)
    expect(r.every((c) => c.foto === null)).toBe(true)
  })

  test('alto padrão de aluguel leva à página de aluguel', () => {
    const r = colecoesEditorial(varios(3, { purpose: 'aluguel', highStandard: true }))
    expect(r[0]!.href).toBe('/imoveis/para-alugar?selecao=alto-padrao')
  })
})

describe('faixas de preço da busca', () => {
  test('sem faixa abaixo do mais barato e sem passar do teto que cobre o mais caro', () => {
    const f = faixasDePreco([card({ price: 250_000 }), card({ price: 700_000 })], 'venda')
    expect(f).toEqual([300_000, 500_000, 800_000])
  })

  test('sem imóvel da finalidade, sem faixa', () => {
    expect(faixasDePreco(varios(2), 'aluguel')).toEqual([])
  })
})

describe('recortes vindos da URL', () => {
  test('lixo é ignorado', () => {
    expect(recortesDaQuery({ selecao: 'tudo', bairro: ['a', 'b'] })).toEqual({ bairro: 'a', selecao: '' })
    expect(recortesDaQuery({ bairro: 42 })).toEqual({ bairro: '', selecao: '' })
  })

  test('bairro vira slug, como na página de bairro', () => {
    expect(recortesDaQuery({ bairro: 'Jardim dos Estados' }).bairro).toBe('jardim-dos-estados')
  })

  test('aplica bairro e seleção juntos', () => {
    const itens = [
      card({ neighborhood: 'Centro', highStandard: true }),
      card({ neighborhood: 'Centro' }),
      card({ neighborhood: 'Santa Fé', highStandard: true }),
    ]
    expect(aplicarRecortes(itens, { bairro: 'centro', selecao: 'alto-padrao' })).toHaveLength(1)
    expect(aplicarRecortes(itens, { bairro: '', selecao: '' })).toHaveLength(3)
  })
})

describe('foto do card', () => {
  test('usa a derivada pequena; a grande só quando pedida', () => {
    const c = card({ images: [{ url: 'g.jpg', urlSm: 'p.jpg' }] })
    expect(fotoDoCard(c)).toBe('p.jpg')
    expect(fotoDoCard(c, true)).toBe('g.jpg')
    expect(fotoDoCard(card({ images: [] }))).toBeNull()
  })
})

describe('texto sobre a cor de destaque', () => {
  test('escuro sobre dourado, branco sobre marinho, branco se a cor for inválida', () => {
    expect(corSobre('#C8A15A')).toBe('#1c1e1b')
    expect(corSobre('#123B6D')).toBe('#ffffff')
    expect(corSobre('lixo')).toBe('#ffffff')
    expect(corSobre(null)).toBe('#ffffff')
  })
})

describe('horário de atendimento', () => {
  test('dias seguidos viram intervalo; hora cheia perde os minutos', () => {
    expect(
      horariosEmTexto([
        { days: ['Mo', 'Tu', 'We', 'Th', 'Fr'], opens: '08:00', closes: '18:00' },
        { days: ['Sa'], opens: '08:00', closes: '12:30' },
        { days: ['Sa', 'Su'], opens: '09:00', closes: '11:00' },
      ]),
    ).toEqual(['Seg a sex, 8h às 18h', 'Sáb, 8h às 12h30', 'Sáb e dom, 9h às 11h'])
  })

  test('dias soltos não viram intervalo', () => {
    expect(horariosEmTexto([{ days: ['Mo', 'We'], opens: '09:00', closes: '17:00' }])).toEqual(['Seg, Qua, 9h às 17h'])
  })
})

describe('atendimento estruturado', () => {
  test('quem oferece imóvel entra como quero_vender; quem procura, como outro', () => {
    expect(leadDaIntencao('vender')).toMatchObject({ leadType: 'oferta_venda', source: 'quero_vender' })
    expect(leadDaIntencao('colocar')).toMatchObject({ leadType: 'oferta_aluguel', source: 'quero_vender' })
    expect(leadDaIntencao('comprar')).toMatchObject({ leadType: 'busca_compra', source: 'outro' })
    expect(leadDaIntencao('alugar')).toMatchObject({ leadType: 'busca_aluguel', source: 'outro' })
  })

  test('mensagem sem separador solto quando o campo está vazio', () => {
    expect(mensagemDoAtendimento('vender', { tipo: 'Casa', bairro: ' Centro ' }, ' urgente ')).toBe(
      'Quer vender · Casa · Centro — urgente',
    )
    expect(mensagemDoAtendimento('comprar', { tipo: '', bairro: '' }, '')).toBe('Procura comprar')
  })
})
