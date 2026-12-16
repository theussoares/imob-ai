/**
 * Roteiro do chat da landing (`MoradiChat.vue`) e os preços que ele cita.
 *
 * Os preços moram aqui, e não no componente da landing, porque agora são dois
 * leitores: o card de plano e a resposta do chat. Digitados duas vezes, o
 * primeiro reajuste deixaria um deles mentindo. Ver
 * docs/superpowers/specs/2026-09-27-chat-roteiro-landing-design.md.
 */

/**
 * Com contrato ou mensalidade livre, e não mais 6 ou 12 meses (tabela de
 * 03/12/2026). O contrato dá desconto; a mensalidade livre, sem contrato, é o
 * valor cheio. O preço subiu em relação à tabela anterior porque passou a
 * incluir o painel de gestão de vendas e locações e a vistoria.
 */
export type ModalidadePlano = 'contrato' | 'livre'

export const PRECOS = {
  corretor: { contrato: 149, livre: 199 },
  imobiliaria: { contrato: 530, livre: 580 },
} as const satisfies Record<string, Record<ModalidadePlano, number>>

export type AcaoRoteiro =
  | { tipo: 'no'; para: string; rotulo: string }
  | { tipo: 'link'; href: string; rotulo: string; whatsapp?: boolean }
  | { tipo: 'secao'; id: string; rotulo: string }

export interface NoRoteiro {
  /** Parágrafos da resposta, cada um vira um balão. */
  falas: string[]
  acoes: AcaoRoteiro[]
}

export interface ContextoRoteiro {
  wa: (mensagem: string) => string
  demoUrl: string
  cotaIa: number
}

export const NO_INICIAL = 'inicio'

const voltar: AcaoRoteiro = { tipo: 'no', para: NO_INICIAL, rotulo: 'Voltar ao início' }

export function montarRoteiro({ wa, demoUrl, cotaIa }: ContextoRoteiro): Record<string, NoRoteiro> {
  const { corretor: c, imobiliaria: i } = PRECOS
  const pessoa = (rotulo: string, mensagem: string): AcaoRoteiro => ({
    tipo: 'link',
    href: wa(mensagem),
    rotulo,
    whatsapp: true,
  })

  return {
    inicio: {
      falas: [
        'Oi! Aqui estão as respostas para o que mais perguntam sobre a Moradi.',
        'Sobre o que você quer saber?',
      ],
      acoes: [
        { tipo: 'no', para: 'precos', rotulo: 'Quanto custa' },
        { tipo: 'no', para: 'teste', rotulo: 'Como é o teste grátis' },
        { tipo: 'no', para: 'site', rotulo: 'O que vem no site' },
        { tipo: 'no', para: 'gestao', rotulo: 'Gestão de vendas e locações' },
        { tipo: 'no', para: 'dominio', rotulo: 'Domínio e contrato' },
        { tipo: 'no', para: 'pessoa', rotulo: 'Falar com uma pessoa' },
      ],
    },

    precos: {
      falas: [
        `Corretor: R$ ${c.contrato}/mês com contrato, ou R$ ${c.livre} na mensalidade livre, sem contrato.`,
        `Imobiliária: R$ ${i.contrato}/mês com contrato, ou R$ ${i.livre} na mensalidade livre. Inclui descrição por IA, vários corretores, gestão de vendas e locações e Área do Cliente.`,
        'Para redes e carteiras grandes, o plano Sob medida é combinado com você.',
      ],
      acoes: [
        { tipo: 'no', para: 'qual-plano', rotulo: 'Qual é o meu?' },
        { tipo: 'no', para: 'teste', rotulo: 'Quero testar antes' },
        { tipo: 'secao', id: 'planos', rotulo: 'Ver os planos na página' },
        voltar,
      ],
    },

    'qual-plano': {
      falas: [
        'Vende por conta própria? O Corretor resolve.',
        'Tem equipe, locação ou carteira de contratos? Vá de Imobiliária.',
        'Mais de um site, rede ou muitos imóveis para importar? Sob medida.',
      ],
      acoes: [
        pessoa('Quero o Corretor', 'Olá! Quero o plano Corretor da Moradi. Como começo?'),
        pessoa('Quero o Imobiliária', 'Olá! Quero o plano Imobiliária da Moradi. Como começo?'),
        pessoa('Conversar sobre o Sob medida', 'Olá! Quero conversar sobre o plano Sob medida da Moradi.'),
        voltar,
      ],
    },

    teste: {
      falas: [
        'São 3 dias grátis no painel de verdade, com os seus imóveis, sem cobrança nenhuma.',
        'O acesso é liberado por nós, pelo WhatsApp. Não há cadastro pelo site.',
      ],
      acoes: [
        pessoa('Pedir meu teste grátis', 'Olá! Quero o teste grátis de 3 dias da Moradi. Como faço?'),
        { tipo: 'link', href: demoUrl, rotulo: 'Ver o site de demonstração' },
        voltar,
      ],
    },

    site: {
      falas: [
        'Catálogo com busca, uma página por imóvel pronta para o Google, WhatsApp em cada anúncio e funil de leads.',
        'Os imóveis vão também para ZAP, Viva Real e OLX, pelo feed do Canal Pro.',
      ],
      acoes: [
        { tipo: 'link', href: demoUrl, rotulo: 'Ver o site de demonstração' },
        { tipo: 'no', para: 'ia', rotulo: 'Como é a descrição por IA?' },
        { tipo: 'secao', id: 'recursos', rotulo: 'Ver todos os recursos' },
        voltar,
      ],
    },

    // Nó próprio, e não uma frase a mais em "site": quem tem locação pergunta
    // pelo painel de contratos antes do preço, e é ele que justifica o reajuste
    // do plano Imobiliária. A vistoria diz o mesmo que a seção #vistoria da
    // página, nem mais nem menos: o chat não pode prometer o que a página não
    // mostra.
    gestao: {
      falas: [
        'No plano Imobiliária, vendas e locações andam por etapas no painel, com documentos, prazos e pendências à vista, e um histórico de quem fez o quê.',
        'Inquilino, proprietário e fiador entram na Área do Cliente com login próprio e veem só a sua parte: boleto, repasses ou a situação do contrato.',
        'A vistoria digital também vem no plano: o vistoriador faz pelo celular, com foto, e o inquilino aceita ou contesta pela Área do Cliente.',
      ],
      acoes: [
        { tipo: 'secao', id: 'gestao', rotulo: 'Ver as telas do painel' },
        { tipo: 'secao', id: 'vistoria', rotulo: 'Ver a vistoria' },
        pessoa('Quero ver o painel funcionando', 'Olá! Quero ver o painel de gestão de vendas e locações da Moradi.'),
        { tipo: 'no', para: 'precos', rotulo: 'Ver os preços' },
        voltar,
      ],
    },

    ia: {
      falas: [
        'A IA escreve a descrição do anúncio a partir dos dados do imóvel e da foto de capa.',
        `Nada vai para o site sem você revisar. No plano Imobiliária, são até ${cotaIa} descrições por mês.`,
      ],
      acoes: [
        { tipo: 'no', para: 'precos', rotulo: 'Ver os preços' },
        { tipo: 'secao', id: 'ia', rotulo: 'Ver um exemplo' },
        voltar,
      ],
    },

    dominio: {
      falas: [
        'No teste, o site roda em seunome.usemoradi.com.br. Ao fechar, compramos o domínio registrado no seu nome, ou usamos o que você já tem.',
        'Você escolhe: com contrato, a mensalidade tem desconto; na mensalidade livre, paga o valor cheio sem contrato. Se sair, imóveis, fotos e domínio continuam seus.',
      ],
      acoes: [
        pessoa('Tirar uma dúvida sobre o meu domínio', 'Olá! Tenho uma dúvida sobre domínio na Moradi.'),
        { tipo: 'secao', id: 'duvidas', rotulo: 'Ver todas as dúvidas' },
        voltar,
      ],
    },

    pessoa: {
      falas: [
        'O atendimento é pelo WhatsApp, e quem responde é quem faz o site.',
      ],
      acoes: [
        pessoa('Abrir o WhatsApp', 'Olá! Vim pelo site da Moradi e tenho uma dúvida.'),
        voltar,
      ],
    },
  }
}
