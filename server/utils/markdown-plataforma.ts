import { brl, PRECOS, promocaoCorretor, REGRA_ANUAL } from '~~/app/utils/moradi-roteiro'

export interface PlataformaLlmsContexto {
  origin: string
  demoUrl: string
  /** Só dígitos, ou vazio quando o WhatsApp da plataforma não está configurado. */
  whatsapp: string
  /** Decide se a promoção do Corretor ainda vale; entra por parâmetro para o teste fixar a data. */
  agora?: Date
}

/**
 * /llms.txt da raiz da plataforma (usemoradi.com.br).
 *
 * Respondia 404 (auditoria de 11/12) enquanto a demo e todo cliente tinham o
 * seu: a rota pedia tenant, e a raiz não tem. Para um produto que vende
 * presença em busca e em assistente de IA, é o arquivo que mais faltava.
 *
 * O texto repete o que a landing já afirma, e nada além: os preços vêm da mesma
 * constante do card de plano e do chat (`PRECOS`), para o primeiro reajuste não
 * deixar o arquivo mentindo. Nada de cliente citado: a landing também não cita.
 */
export function buildPlataformaLlmsTxt(ctx: PlataformaLlmsContexto): string {
  const { corretor, essencial, imobiliaria } = PRECOS
  const promocao = promocaoCorretor(ctx.agora ?? new Date())
  const corretorLinha = promocao
    ? `- Corretor: ${brl(promocao.preco)}/mês para quem assinar até ${promocao.ate}; depois, ${brl(corretor.mensal)}/mês`
    : `- Corretor: ${brl(corretor.mensal)}/mês`
  const lines = [
    '# Moradi',
    '',
    '> Site de imóveis para corretores e imobiliárias: catálogo, busca e uma página própria para cada imóvel, no domínio do cliente, com o contato chegando direto no WhatsApp.',
    '',
    'A Moradi é uma plataforma brasileira de sites para o mercado imobiliário. Cada cliente tem o próprio domínio, a própria marca e um painel para cadastrar imóveis pelo celular.',
    '',
    '## O que vem no site',
    '- Página própria para cada imóvel, com fotos, valor e os dados que a busca lê',
    '- Busca por bairro, tipo, quartos e preço',
    '- Páginas por bairro e por categoria (casas à venda, apartamentos para alugar etc.)',
    '- WhatsApp integrado em cada anúncio e funil de leads no painel',
    '- Página "Quero vender" para captar imóveis de proprietários',
    '- Descrição do anúncio por IA, com revisão antes de publicar',
    '- Feed para portais, gestão de vendas e locações e Área do Cliente com login próprio',
    '',
    '## Planos',
    corretorLinha,
    `- Imobiliária Essencial: ${brl(essencial.mensal)}/mês, ou ${brl(essencial.anual)}/mês no plano anual`,
    `- Imobiliária: ${brl(imobiliaria.mensal)}/mês, ou ${brl(imobiliaria.anual)}/mês no plano anual`,
    `- ${REGRA_ANUAL}`,
    '- Sob medida: para redes e grandes carteiras, combinado caso a caso',
    '- Teste grátis de 3 dias, com acesso ao painel',
    '',
    '## Links',
    `- [Página inicial](${ctx.origin}/)`,
    `- [Site de demonstração no ar](${ctx.demoUrl})`,
    `- [Sitemap](${ctx.origin}/sitemap.xml)`,
  ]
  if (ctx.whatsapp) lines.push(`- [Falar no WhatsApp](https://wa.me/${ctx.whatsapp})`)
  return lines.join('\n') + '\n'
}
