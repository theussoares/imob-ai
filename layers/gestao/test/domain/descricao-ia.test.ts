import { describe, expect, it } from 'vitest'
import { corpoGeracaoDescricao, faltaParaGerar, mensagemDeFalha } from '../../domain/descricao-ia'
import { formImovelVazio } from '../../domain/imoveis-acoes'

describe('descrição por IA — o que o formulário manda', () => {
  it('pede título, tipo e finalidade, nessa ordem, antes de gastar uma geração', () => {
    const m = formImovelVazio('c1')
    expect(faltaParaGerar(m)).toMatch(/título/i)
    m.title = 'Casa no Centro'
    expect(faltaParaGerar(m)).toMatch(/tipo/i)
    m.type = 'casa'
    expect(faltaParaGerar(m)).toMatch(/venda ou aluguel/i)
    m.purpose = 'venda'
    expect(faltaParaGerar(m)).toBeNull()
  })

  it('falha do servidor não mostra detalhe de operação; recusa que fala com a pessoa passa inteira', () => {
    expect(mensagemDeFalha(500, 'IA não configurada (NUXT_ANTHROPIC_API_KEY ausente).')).not.toMatch(/NUXT|configurada/)
    expect(mensagemDeFalha(429, 'Limite de 100 gerações deste mês atingido.')).toBe('Limite de 100 gerações deste mês atingido.')
  })

  it('terreno que já foi casa no formulário não leva os quartos que ficaram escondidos', () => {
    const m = { ...formImovelVazio('c1'), title: 'Lote', type: 'casa' as const, purpose: 'venda' as const, bedrooms: 3, suites: 1, bathrooms: 2, parking: 2 }
    expect(corpoGeracaoDescricao(m, '', null)).toMatchObject({ bedrooms: 3, suites: 1, bathrooms: 2, parking: 2 })
    expect(corpoGeracaoDescricao({ ...m, type: 'terreno' }, '', null)).toMatchObject({ bedrooms: 0, suites: 0, bathrooms: 0, parking: 0 })
  })

  it('título só com espaços não vale', () => {
    expect(faltaParaGerar({ title: '   ', type: 'casa', purpose: 'venda' })).toMatch(/título/i)
  })

  // A ameaça: o corpo da geração ia para um provedor externo. Dono, telefone, localização e corretor são
  // internos e não podem sair do navegador nem por engano de um `...form`.
  it('não leva nenhum dado interno do imóvel', () => {
    const m = { ...formImovelVazio('c1'), title: 'Casa', type: 'casa' as const, purpose: 'venda' as const, ownerName: 'Maria', ownerPhone: '67999990000', location: 'Bloco B, ap 3', brokerId: 'c9' }
    const corpo = JSON.stringify(corpoGeracaoDescricao(m, 'rua tranquila', null))
    for (const segredo of ['Maria', '67999990000', 'Bloco B', 'c9', 'ownerName', 'ownerPhone', 'brokerId', 'location']) {
      expect(corpo).not.toContain(segredo)
    }
  })

  it('descrição já escrita vira modo reescrita; dicas e foto de capa acompanham', () => {
    const m = { ...formImovelVazio('c1'), title: 'Casa', type: 'casa' as const, purpose: 'venda' as const, description: 'Texto atual' }
    const corpo = corpoGeracaoDescricao(m, 'quintal', 'https://x/capa.jpg')
    expect(corpo).toMatchObject({ descricaoAtual: 'Texto atual', dicas: 'quintal', imagemUrl: 'https://x/capa.jpg' })
  })
})
