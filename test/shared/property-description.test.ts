import { describe, expect, test } from 'vitest'
import {
  DESCRIPTION_MAX,
  propertyDescription,
} from '~~/shared/utils/property-description'

const base = {
  type: 'casa' as const,
  purpose: 'venda' as const,
  price: 450000,
  bedrooms: 3,
  suites: 1,
  parking: 2,
  area: 180,
  neighborhood: 'Jardim dos Ipês',
  city: 'Três Lagoas',
  state: 'MS',
}

describe('propertyDescription', () => {
  test('compõe tipo, pretensão, lugar, medidas, preço e convite', () => {
    expect(propertyDescription(base)).toBe(
      'Casa à venda no Jardim dos Ipês, Três Lagoas/MS: 3 quartos (1 suíte), 2 vagas, 180 m². ' +
        'R$ 450.000. Veja as fotos e fale com o corretor.',
    )
  })

  test('aluguel troca a pretensão e mostra o valor por mês', () => {
    expect(propertyDescription({ ...base, purpose: 'aluguel', price: 1500 })).toContain(
      'Casa para alugar no Jardim dos Ipês',
    )
    expect(propertyDescription({ ...base, purpose: 'aluguel', price: 1500 })).toContain(
      'R$ 1.500/mês.',
    )
  })

  test('singular e plural de quarto, suíte e vaga', () => {
    const d = propertyDescription({ ...base, bedrooms: 1, suites: 2, parking: 1 })
    expect(d).toContain('1 quarto (2 suítes), 1 vaga,')
  })

  test('campo zerado some inteiro, sem deixar vírgula sobrando', () => {
    const d = propertyDescription({ ...base, suites: 0, parking: 0, area: 0 })
    expect(d).toContain('Três Lagoas/MS: 3 quartos. R$ 450.000.')
  })

  // Existe em produção: casa com 0 quartos e 3 suítes.
  test('suíte sem quarto cadastrado aparece sozinha', () => {
    const d = propertyDescription({ ...base, bedrooms: 0, suites: 3 })
    expect(d).toContain('Três Lagoas/MS: 3 suítes, 2 vagas, 180 m².')
  })

  // Terreno, sala e salão não têm quarto: anunciar "0 quartos" ou "vaga" ali é
  // inventar característica. A área é a única medida que importa.
  test('terreno mostra só a área', () => {
    const d = propertyDescription({ ...base, type: 'terreno', bedrooms: 0, suites: 0, parking: 0, area: 252 })
    expect(d).toBe(
      'Terreno à venda no Jardim dos Ipês, Três Lagoas/MS: 252 m². ' +
        'R$ 450.000. Veja as fotos e fale com o corretor.',
    )
  })

  test('sem bairro, usa a cidade; sem nada, não sobra preposição', () => {
    expect(propertyDescription({ ...base, neighborhood: null })).toMatch(
      /^Casa à venda em Três Lagoas\/MS: /,
    )
    expect(propertyDescription({ ...base, neighborhood: '  ', city: null, state: null })).toMatch(
      /^Casa à venda: 3 quartos/,
    )
  })

  // O cadastro tem bairro com espaço sobrando ("Vila piloto "), o mesmo caso
  // que o título já trata.
  test('limpa espaço do bairro e da cidade', () => {
    expect(
      propertyDescription({ ...base, neighborhood: ' Vila  piloto ', city: 'Três Lagoas ' }),
    ).toMatch(/^Casa à venda no Vila piloto, Três Lagoas\/MS: /)
  })

  // Preço zerado é "sob consulta" no cadastro. "R$ 0" num resultado de busca
  // seria lido como erro ou golpe.
  test('preço zerado não aparece', () => {
    expect(propertyDescription({ ...base, price: 0 })).not.toContain('R$')
  })

  /**
   * O motivo deste helper existir: antes a description era o texto que o
   * corretor escreveu para o Instagram, com emoji, quebra de linha e ~400
   * caracteres. O Google corta perto de 160, e o corte caía no meio do
   * primeiro emoji. Aqui o convite final é a parte descartável: quando não
   * cabe, sai ele, e nunca o preço ou o bairro.
   */
  test('passa do teto: o convite sai primeiro, o dado fica', () => {
    const longo = {
      ...base,
      neighborhood: 'Residencial Condomínio Fechado Portal das Águas Claras',
      price: 1250000,
    }
    const d = propertyDescription(longo)
    expect(d).not.toContain('Veja as fotos')
    expect(d).toContain('R$ 1.250.000.')
    expect(d.length).toBeLessThanOrEqual(DESCRIPTION_MAX)
  })

  test('o caso comum cabe inteiro no teto', () => {
    expect(propertyDescription(base).length).toBeLessThanOrEqual(DESCRIPTION_MAX)
  })

  // Texto puro em meta tag: o espaço não-quebrável do toLocaleString vira
  // "&nbsp;" ou caractere invisível conforme quem lê.
  test('sem espaço não-quebrável', () => {
    expect(propertyDescription(base)).not.toMatch(/ /)
  })
})
