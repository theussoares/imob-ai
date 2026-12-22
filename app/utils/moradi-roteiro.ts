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
 * não comporta desconto e é só mensal. O contrato, nele, não muda o valor: só
 * garante o preço da promoção até o fim.
 */
export type PeriodoPlano = 'mensal' | 'anual'

/**
 * Valores por mês, em reais. A promoção do Corretor carrega o próprio fim, em
 * vez de um `null` trocado à mão: esquecer o deploy deixaria a página
 * anunciando R$ 39,90 depois do prazo, e oferta publicada obriga a cumprir.
 * `fim` é o primeiro instante FORA da promoção, com fuso de Brasília explícito,
 * porque o servidor roda em UTC e encerraria três horas antes.
 */
export const PRECOS = {
  corretor: { mensal: 49.9, promocao: { preco: 39.9, ate: '31/01/2027', fim: '2027-02-01T00:00:00-03:00', mesesSemContrato: 3 } },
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

/** A promoção do Corretor, ou `null` depois do prazo. */
export function promocaoCorretor(agora: Date) {
  const { promocao } = PRECOS.corretor
  return agora.getTime() < Date.parse(promocao.fim) ? promocao : null
}

/**
 * Por quanto tempo quem assina na promoção mantém o preço. Num texto só, porque
 * é condição de oferta: o cartão, as dúvidas e o chat não podem prometer prazos
 * diferentes.
 */
export const DURACAO_PROMOCAO = `Quem assina na promoção mantém o preço por ${PRECOS.corretor.promocao.mesesSemContrato} meses sem contrato, ou até o fim do contrato, de 6 ou 12 meses.`

/**
 * Condições do plano anual, num texto só pelo mesmo motivo. "Anual" sozinho
 * deixa o cliente achar que paga 12 meses de uma vez, e a devolução do desconto
 * precisa ser dita antes da assinatura, não na hora de sair.
 */
export const REGRA_ANUAL = 'O plano anual é pago mês a mês, por 12 meses. Quem sai antes devolve só o desconto dos meses já pagos.'

/** Preço do Corretor que vale em `agora`: o da promoção, enquanto houver. */
export function precoCorretor(agora: Date): number {
  return promocaoCorretor(agora)?.preco ?? PRECOS.corretor.mensal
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
  /** Decide se a promoção do Corretor ainda vale. */
  agora: Date
}

export const NO_INICIAL = 'inicio'

const voltar: AcaoRoteiro = { tipo: 'no', para: NO_INICIAL, rotulo: 'Voltar ao início' }

export function montarRoteiro({ wa, demoUrl, cotaIa, agora }: ContextoRoteiro): Record<string, NoRoteiro> {
  const { corretor: c, essencial: e, imobiliaria: i } = PRECOS
  const promo = promocaoCorretor(agora)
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
        `Corretor: ${promo ? `${brl(promo.preco)}/mês na promoção, até ${promo.ate}; depois, ${brl(c.mensal)}` : `${brl(c.mensal)}/mês`}. Até ${lc.imoveis} imóveis ativos e ${lc.usuarios} usuário, com domínio próprio e portais.`,
        ...(promo ? [DURACAO_PROMOCAO] : []),
        `Imobiliária Essencial: ${brl(e.mensal)}/mês, ou ${brl(e.anual)} por mês no anual. Até ${le.imoveis} imóveis ativos, ${le.usuarios} usuários e ${le.contratos} contratos ativos, com funil de leads e gestão de vendas e locações.`,
        `Imobiliária: ${brl(i.mensal)}/mês, ou ${brl(i.anual)} por mês no anual. Até ${li.imoveis} imóveis ativos, ${li.usuarios} usuários e ${li.contratos} contratos ativos, com tudo do Essencial, descrição por IA, permissões por perfil, vistoria e Área do Cliente.`,
        REGRA_ANUAL,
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
        'Só quer anunciar os seus imóveis, no seu domínio e nos portais? O Corretor resolve.',
        'Quer funil de leads, contratos e mais de um usuário? Vá de Imobiliária Essencial.',
        'Tem equipe com vários perfis e quer Área do Cliente, vistoria e IA? Vá de Imobiliária.',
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
        'Catálogo com busca, uma página por imóvel pronta para o Google, WhatsApp em cada anúncio e domínio próprio.',
        'Os imóveis vão também para ZAP, Viva Real e OLX, pelo feed do Canal Pro.',
        'O funil de leads, com retornos agendados, vem a partir da Imobiliária Essencial.',
      ],
      acoes: [
        { tipo: 'link', href: demoUrl, rotulo: 'Ver o site de demonstração' },
        { tipo: 'no', para: 'ia', rotulo: 'Como é a descrição por IA?' },
        { tipo: 'secao', id: 'recursos', rotulo: 'Ver todos os recursos' },
        voltar,
      ],
    },

    // Nó próprio, e não uma frase a mais em "site": quem tem locação pergunta
    // pelo painel de contratos antes do preço. O painel começa no Essencial; Área
    // do Cliente e vistoria, só na Imobiliária, e cada fala diz o plano. A vistoria diz o mesmo que a seção #vistoria da
    // página, nem mais nem menos: o chat não pode prometer o que a página não
    // mostra.
    gestao: {
      falas: [
        `A partir da Imobiliária Essencial, com até ${le.contratos} contratos ativos, vendas e locações andam por etapas no painel, com documentos, prazos e pendências à vista, e um histórico de quem fez o quê.`,
        'No plano Imobiliária, inquilino, proprietário e fiador entram na Área do Cliente com login próprio e veem só a sua parte: boleto, repasses ou a situação do contrato.',
        'A vistoria digital também é do plano Imobiliária: o vistoriador faz pelo celular, com foto, e o inquilino aceita ou contesta pela Área do Cliente.',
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
        'No teste, o site roda em seunome.usemoradi.com.br. Ao fechar, em qualquer plano, compramos o domínio registrado no seu nome, ou usamos o que você já tem.',
        `O pagamento é mensal. Na Imobiliária Essencial e na Imobiliária, o anual tem 10% de desconto. ${REGRA_ANUAL}`,
        'Se sair, imóveis, fotos e domínio continuam seus.',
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
