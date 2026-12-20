/**
 * Roteiro do chat da landing (`MoradiChat.vue`) e os preços que ele cita.
 *
 * Os preços moram aqui, e não no componente da landing, porque agora são dois
 * leitores: o card de plano e a resposta do chat. Digitados duas vezes, o
 * primeiro reajuste deixaria um deles mentindo. Ver
 * docs/superpowers/specs/2026-09-27-chat-roteiro-landing-design.md.
 */

/**
 * Mensal ou anual, e não mais "com contrato" ou "mensalidade livre" (tabela de
 * 20/12/2026, spec 2026-12-20-planos-design.md). O anual dá 10% de desconto e
 * só existe no Essencial e na Imobiliária: o Corretor, a R$ 39,90 a R$ 49,90,
 * não comporta desconto e é só mensal.
 */
export type PeriodoPlano = 'mensal' | 'anual'

/**
 * Valores por mês, em reais. `promocao` é o preço de fim de ano do Corretor;
 * `null` quando a promoção acabar, e aí o card, o chat e o topo da página
 * passam todos a mostrar `mensal`, sem tocar em mais nada.
 */
export const PRECOS = {
  corretor: { mensal: 49.9, promocao: 39.9 as number | null },
  essencial: { mensal: 239.9, anual: 215.9 },
  imobiliaria: { mensal: 500, anual: 450 },
}

/**
 * Limites por plano, só para a página e o chat por enquanto: o sistema ainda
 * não trava (próxima etapa). Imóvel "ativo" é o publicado no site. Valores de
 * 20/12/2026, escolhidos olhando Jetimob Essential (250 imóveis, 2 usuários) e
 * Kenlo Prime/K (2 e 7 usuários, 100 e 175 contratos); o Corretor é a porta de
 * entrada, sem contratos.
 */
export const LIMITES = {
  corretor: { imoveis: 30, usuarios: 1 },
  essencial: { imoveis: 150, usuarios: 3, contratos: 50 },
  imobiliaria: { imoveis: 500, usuarios: 8, contratos: 200 },
}

/** Adicionais do Essencial e da Imobiliária. O Corretor sobe de plano, não compra adicional. */
export const ADICIONAIS = {
  pacoteImoveis: { quantidade: 50, preco: 29.9 },
  usuarioExtra: { preco: 39.9 },
}

/** "R$ 39,90", mas "R$ 500" quando o valor é inteiro. Sem `toLocaleString`: o servidor e o navegador podem divergir. */
export function brl(valor: number): string {
  return `R$ ${Number.isInteger(valor) ? valor : valor.toFixed(2).replace('.', ',')}`
}

/** Preço do Corretor que vale hoje: o da promoção, enquanto houver. */
export function precoCorretorAgora(): number {
  return PRECOS.corretor.promocao ?? PRECOS.corretor.mensal
}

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
  const { corretor: c, essencial: e, imobiliaria: i } = PRECOS
  const { corretor: lc, essencial: le, imobiliaria: li } = LIMITES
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
        { tipo: 'no', para: 'dominio', rotulo: 'Domínio e pagamento' },
        { tipo: 'no', para: 'pessoa', rotulo: 'Falar com uma pessoa' },
      ],
    },

    precos: {
      falas: [
        c.promocao === null
          ? `Corretor: ${brl(c.mensal)}/mês, para anunciar com página própria no ar.`
          : `Corretor: ${brl(c.promocao)}/mês na promoção de fim de ano, depois ${brl(c.mensal)}. Até ${lc.imoveis} imóveis ativos e ${lc.usuarios} usuário.`,
        `Imobiliária Essencial: ${brl(e.mensal)}/mês, ou ${brl(e.anual)} por mês no anual. Até ${le.imoveis} imóveis ativos, ${le.usuarios} usuários e ${le.contratos} contratos ativos, com funil de leads, portais e domínio próprio.`,
        `Imobiliária: ${brl(i.mensal)}/mês, ou ${brl(i.anual)} por mês no anual. Até ${li.imoveis} imóveis ativos, ${li.usuarios} usuários e ${li.contratos} contratos ativos, com descrição por IA, gestão de vendas e locações, vistoria e Área do Cliente.`,
        `Passou do limite no Essencial ou na Imobiliária? Pacote de +${ADICIONAIS.pacoteImoveis.quantidade} imóveis por ${brl(ADICIONAIS.pacoteImoveis.preco)}/mês e usuário extra por ${brl(ADICIONAIS.usuarioExtra.preco)}/mês.`,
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
        'Só quer anunciar os seus imóveis? O Corretor resolve.',
        'Quer funil de leads, portais, domínio próprio e contratos? Vá de Imobiliária Essencial.',
        'Tem equipe, locação e carteira de contratos? Vá de Imobiliária.',
        'Mais de um site, rede ou muitos imóveis para importar? Sob medida.',
      ],
      acoes: [
        pessoa('Quero o Corretor', 'Olá! Quero o plano Corretor da Moradi. Como começo?'),
        pessoa('Quero o Essencial', 'Olá! Quero o plano Imobiliária Essencial da Moradi. Como começo?'),
        pessoa('Quero a Imobiliária', 'Olá! Quero o plano Imobiliária da Moradi. Como começo?'),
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
        'No teste, o site roda em seunome.usemoradi.com.br. No Corretor ele continua nesse endereço. A partir da Imobiliária Essencial, compramos o domínio registrado no seu nome, ou usamos o que você já tem.',
        'O pagamento é mensal. Na Imobiliária Essencial e na Imobiliária, o anual tem 10% de desconto. Se sair, imóveis, fotos e domínio continuam seus.',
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
