import { describe, expect, it } from 'vitest'
import { corpoGeracaoDescricao, faltaParaGerar } from '../../domain/descricao-ia'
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
