import { describe, expect, test } from 'vitest'
import type { Tenant } from '~~/shared/models/tenant'
import { buildLlmsTxt, propertyMarkdown, specsLine, textoPuro } from '~~/server/utils/markdown'
import { buildPlataformaLlmsTxt } from '~~/server/utils/markdown-plataforma'
import { sitemapUrls } from '~~/server/utils/sitemap'
import { brl, PRECOS } from '~~/app/utils/moradi-roteiro'
import { imovelPublico } from '../helpers/imovel-publico'

/**
 * llms.txt e sitemap são o que o produto vende como "preparado para busca e
 * para IA". A auditoria de 11/12 achou no llms.txt da Olmi "0 quartos · 0 m² ·
 * 0 vagas", no da demo `<b>negrito</b>`, e o institucional sem llms.txt.
 */
const tenant = { name: 'OLMI Imóveis', city: 'Três Lagoas', state: 'MS', aboutEnabled: false } as Tenant
const ORIGIN = 'https://www.olmiimoveis.com.br'

describe('llms.txt sem dado zerado e sem HTML', () => {
  test('cadastro zerado não publica "0 quartos", "0 m²" nem "0 vagas"', () => {
    const txt = buildLlmsTxt(tenant, [imovelPublico({ code: 'VD3315', bedrooms: 0, suites: 0, bathrooms: 0, parking: 0, area: 0 })], ORIGIN)
    expect(txt).not.toMatch(/\b0 (quartos?|vagas?|banheiros?|m²)/)
  })

  test('VD-102: as suítes contam como quartos', () => {
    expect(specsLine(imovelPublico({ bedrooms: 0, suites: 3, bathrooms: 4, parking: 2, area: 304.85 }))).toBe(
      '3 quartos · 3 suítes · 4 banheiros · 2 vagas · 304,85 m² de área',
    )
  })

  test('HTML do cadastro sai do texto, o conteúdo fica', () => {
    expect(textoPuro('[TESTE] Casa QA <b>negrito</b> &amp; mais')).toBe('[TESTE] Casa QA negrito & mais')
    const md = propertyMarkdown(tenant, imovelPublico({ description: 'Linda <b>casa</b><br>com quintal' }), ORIGIN)
    expect(md).not.toMatch(/<\/?[a-z]/i)
  })

  // O título do cadastro ("CASA ALTO PADRAO JARDIM DOS IPES") é texto interno.
  test('o link do imóvel usa o título composto, não o do cadastro', () => {
    const txt = buildLlmsTxt(tenant, [imovelPublico()], ORIGIN)
    expect(txt).toContain('[Casa 3 quartos à venda no Jardim dos Ipês, Três Lagoas')
    expect(txt).not.toContain('PADRAO')
  })

  test('lista as páginas do site, com Quem somos só quando ativa', () => {
    const lista = [1, 2, 3].map((i) => imovelPublico({ id: `p${i}`, code: `VD-${i}` }))
    const sem = buildLlmsTxt(tenant, lista, ORIGIN)
    expect(sem).toContain(`(${ORIGIN}/privacidade)`)
    expect(sem).toContain(`(${ORIGIN}/imoveis/casas-a-venda)`)
    expect(sem).toContain(`(${ORIGIN}/imoveis/bairro/jardim-dos-ipes)`)
    expect(sem).not.toContain('/quem-somos')
    expect(buildLlmsTxt({ ...tenant, aboutEnabled: true }, lista, ORIGIN)).toContain(`(${ORIGIN}/quem-somos)`)
  })
})

describe('llms.txt do institucional', () => {
  const txt = buildPlataformaLlmsTxt({ origin: 'https://usemoradi.com.br', demoUrl: 'https://demo.usemoradi.com.br', whatsapp: '5567999999999' })

  // Preço digitado duas vezes envelhece no primeiro reajuste.
  // `toContain` com campo inexistente passava em "R$ undefined/mês": foi assim
  // que a troca da tabela de preços na main ficou invisível ao teste.
  test('os preços vêm da mesma constante da landing', () => {
    expect(txt).not.toContain('undefined')
    expect(txt).toContain(`${brl(PRECOS.essencial.mensal)}/mês`)
    expect(txt).toContain(`${brl(PRECOS.imobiliaria.anual)}/mês no plano anual`)
  })

  test('a promoção do Corretor some do texto no fim do prazo', () => {
    const base = { origin: 'https://usemoradi.com.br', demoUrl: 'https://d', whatsapp: '' }
    const durante = buildPlataformaLlmsTxt({ ...base, agora: new Date('2027-01-15T12:00:00-03:00') })
    const depois = buildPlataformaLlmsTxt({ ...base, agora: new Date(PRECOS.corretor.promocao.fim) })
    expect(durante).toContain(`${brl(PRECOS.corretor.promocao.preco)}/mês para quem assinar até`)
    expect(depois).toContain(`- Corretor: ${brl(PRECOS.corretor.mensal)}/mês\n`)
  })

  test('aponta a demo e o sitemap', () => {
    expect(txt).toContain('(https://demo.usemoradi.com.br)')
    expect(txt).toContain('(https://usemoradi.com.br/sitemap.xml)')
  })

  test('sem WhatsApp configurado, sem link quebrado', () => {
    const semWa = buildPlataformaLlmsTxt({ origin: 'https://usemoradi.com.br', demoUrl: 'https://d', whatsapp: '' })
    expect(semWa).not.toContain('wa.me')
  })
})

describe('sitemap', () => {
  const lista = [
    imovelPublico({ id: 'a', code: 'VD-1', updatedAt: '2026-11-01T00:00:00Z' }),
    imovelPublico({ id: 'b', code: 'VD-2', updatedAt: '2026-12-05T10:00:00Z' }),
    imovelPublico({ id: 'c', code: 'VD-3', updatedAt: '2026-10-01T00:00:00Z' }),
  ]

  test('privacidade entra; quem-somos só quando responde 200', () => {
    const locs = sitemapUrls(ORIGIN, { aboutEnabled: false }, lista).map((u) => u.loc)
    expect(locs).toContain(`${ORIGIN}/privacidade`)
    expect(locs).not.toContain(`${ORIGIN}/quem-somos`)
    expect(sitemapUrls(ORIGIN, { aboutEnabled: true }, lista).map((u) => u.loc)).toContain(`${ORIGIN}/quem-somos`)
  })

  // A hora do pedido como lastmod ensinaria o Google a ignorar o campo.
  test('home, listagem e bairro com o lastmod do imóvel mais novo deles', () => {
    const urls = sitemapUrls(ORIGIN, { aboutEnabled: false }, lista)
    const de = (loc: string) => urls.find((u) => u.loc === `${ORIGIN}${loc}`)?.lastmod
    expect(de('/')).toBe('2026-12-05T10:00:00Z')
    expect(de('/imoveis/casas-a-venda')).toBe('2026-12-05T10:00:00Z')
    expect(de('/imoveis/bairro/jardim-dos-ipes')).toBe('2026-12-05T10:00:00Z')
    expect(de('/privacidade')).toBeUndefined()
  })

  test('URL do imóvel com as suítes no slug (a mesma que o card gera)', () => {
    const urls = sitemapUrls(ORIGIN, { aboutEnabled: false }, [imovelPublico({ bedrooms: 0, suites: 3 })])
    expect(urls.map((u) => u.loc)).toContain(`${ORIGIN}/casa-3-quartos-jardim-dos-ipes/VD-102`)
  })
})
