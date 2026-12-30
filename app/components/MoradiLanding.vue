<script setup lang="ts">
/**
 * Landing da raiz da plataforma (usemoradi.com.br), renderizada quando o host
 * não resolve nenhum tenant — ver `platformRoot` em `app/pages/index.vue`.
 *
 * Decisões de identidade, o que ficou de fora e por quê:
 * docs/superpowers/specs/2026-09-24-landing-moradi-design.md. Layout atual
 * (proporção áurea, "Um dia", fachadas) e por que o movimento é só CSS:
 * docs/superpowers/specs/2026-12-16-landing-proposta-g-design.md.
 *
 * Toda imagem de produto aqui é print de verdade da demo,
 * e todo botão leva a algo que existe: a demo no ar ou uma conversa no
 * WhatsApp. Não há "Entrar": o acesso ao painel é liberado à mão, e um botão de
 * login prometeria um cadastro que o produto não tem.
 */
import { COTA_MENSAL_DESCRICAO } from "~~/shared/models/ai-generation";
import { SITE_LAYOUTS, SITE_LAYOUT_LABELS, SITE_LAYOUT_PRONTO, SITE_LAYOUT_RESUMO, type SiteLayout } from "~~/shared/models/site-layout";
import { ADICIONAIS, DURACAO_PROMOCAO, LIMITES, PRECOS, REGRA_ANUAL, brl, precoCorretor, promocaoCorretor, type PeriodoPlano } from "~~/app/utils/moradi-roteiro";

const config = useRuntimeConfig();
const builtByName = config.public.builtByName || "MA Tech";
const demoUrl = config.public.demoUrl || "https://demo.usemoradi.com.br";
const waDigits = (config.public.builtByWhatsapp || "").replace(/\D/g, "");
const year = new Date().getFullYear();

/**
 * Duas mensagens, e não uma: quem clica em "testar" e quem clica num plano
 * estão em pontos diferentes da conversa, e a mensagem pronta é a primeira
 * coisa que se lê do outro lado — responder "qual plano?" a quem só quer testar
 * é começar errado.
 */
function wa(msg: string) {
  return waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`
    : "#";
}
const waTeste = wa("Olá! Quero o teste grátis de 3 dias da Moradi. Como faço?");
const waSite = wa(
  "Olá! Quero um site de imóveis pela Moradi. Pode me passar mais informações?",
);
// Terceira mensagem porque a demo pública é só o site: o painel de gestão fica
// atrás de login, e quem quer vê-lo precisa que alguém mostre.
const waGestao = wa("Olá! Quero ver o painel de gestão de vendas e locações da Moradi.");
const waVistoria = wa("Olá! Quero ver a vistoria digital da Moradi funcionando.");

const incluso = [
  {
    t: "Domínio próprio",
    d: "Registrado no seu nome, e os e-mails do site saem com ele. A gente compra e configura.",
  },
  {
    t: "Painel no seu login",
    d: "Cadastre, troque foto e mude preço sem pedir a ninguém.",
  },
  {
    t: "Feito para o Google",
    d: "Uma página por imóvel, com os dados que a busca lê.",
  },
  {
    t: "WhatsApp integrado",
    d: "Cada anúncio abre a conversa com a mensagem pronta.",
  },
];

/**
 * Lista tirada do código, não do desejo: cada item corresponde a algo que
 * existe hoje (rota, tela ou tabela). Recurso novo entra aqui quando estiver no
 * ar — landing que promete o que o painel não tem vira chamado de suporte.
 */
const recursos = [
  // Primeiro e em destaque (card escuro com a espiral): é o que separa o plano
  // Imobiliária de um site comum, e o card grande puxa o olho para ele.
  { t: "Vendas, locações e Área do Cliente", d: "Contratos do começo ao fim, com documentos e cobranças, e o cliente acompanhando com login próprio." },
  { t: "Catálogo com busca", d: "Filtros por tipo, bairro, preço e quartos, rápido no celular." },
  { t: "Google e buscas por IA", d: "Página por imóvel, sitemap, dados estruturados e llms.txt para ChatGPT e afins." },
  { t: "WhatsApp em cada anúncio", d: "A conversa abre com o código do imóvel na mensagem." },
  { t: "Funil de leads", d: "Novo, contato, visita, proposta e fechado, com retorno agendado e corretor responsável." },
  { t: "Integração com portais", d: "Feed no padrão do Canal Pro: ZAP, Viva Real e OLX atualizam sozinhos." },
  { t: "Descrição por IA", d: "Texto do anúncio no tom da imobiliária, com revisão antes de publicar." },
  { t: "Corretores com perfil", d: "Cada corretor com foto e contato, e o lead atribuído a quem atende." },
  { t: "Captação \"Quero vender\"", d: "Página para o proprietário oferecer o imóvel, direto no seu funil." },
  { t: "App no celular", d: "O painel instala na tela inicial e avisa quando há versão nova." },
  { t: "Quem somos e rodapé", d: "Página institucional, redes sociais e endereço editáveis no painel." },
  { t: "Domínio e marca próprios", d: "Seu domínio, seu logo, suas cores e o tema do site, sem selo da Moradi no anúncio." },
];

/**
 * Telas do painel de gestão, em prints do modo demonstração com o seed fictício
 * (scripts/prints-gestao-landing.mjs), nunca do painel de um cliente: lá há
 * nome, CPF e contrato de gente de verdade.
 *
 * A vistoria tem seção própria (#vistoria), e não um card a mais aqui: o que
 * ela vende é o caminho inteiro, do celular do vistoriador à ciência do
 * inquilino, e um print solto não conta isso.
 */
const telasGestao = [
  { img: "/moradi/gestao-vendas.webp", t: "Contratos de venda", d: "Cada venda na sua etapa, da proposta ao registro, com a pendência de documento no próprio card.", alt: "Lista de contratos de venda do painel de demonstração, com etapa, comprador, vendedor e pendências de cada processo" },
  { img: "/moradi/gestao-locacao.webp", t: "Locação do começo ao fim", d: "Documentos, garantia e contrato por etapas, com aviso de aluguel em atraso e de fim de contrato.", alt: "Detalhe de uma locação no painel de demonstração, com avisos de atraso, barra de progresso e as etapas" },
  { img: "/moradi/gestao-historico.webp", t: "Histórico de alterações", d: "Quem fez o quê e quando, em cada contrato. No plano Imobiliária, corretor, recepção, jurídico e dono têm cada um o seu acesso.", alt: "Histórico de alterações do painel de demonstração, com data, pessoa, ação e contrato" },
];

/**
 * Telas da vistoria, do mesmo seed fictício. A lista e o app de campo vão no
 * palco; aqui ficam o laudo, que é o que a imobiliária entrega, e o adendo,
 * que responde à pergunta de todo dono de imobiliária ("e se o laudo sair
 * errado?"). A saída em rascunho fica de fora: a comparação dela conta como
 * "mudou" todo item que o seed não preencheu.
 */
const telasVistoria = [
  { img: "/moradi/vistoria-laudo.webp", t: "Laudo para imprimir ou salvar em PDF", d: "Cada ambiente com o estado de cada item, as observações e as fotos com data e hora.", alt: "Laudo de vistoria de entrada para impressão, com a tabela de itens da sala, estado, descrição e as fotos de cada item" },
  { img: "/moradi/vistoria-adendo.webp", t: "Correção só por adendo", d: "Publicado, o laudo não se edita: muda por adendo, com o motivo, e o original fica guardado no PDF.", alt: "Vistoria publicada no painel de demonstração, com o prazo do inquilino e um adendo que corrige o estado do chuveiro" },
];

/**
 * A demo com três cores de marca, e não sites de clientes: mostrar cliente real
 * exige combinar com ele antes, e nenhum foi combinado. As cores são as do
 * campo de marca do painel (`brand_primary`/`brand_accent`) aplicadas à demo —
 * é exatamente o que um cliente consegue fazer sozinho, então não é montagem.
 */
// Tema + cores, não só cores: com a mesma fonte e os mesmos cards, três cores
// ainda pareciam o mesmo site. Os três são temas reais do painel (Meu site →
// Aparência), e os prints saem de scripts/prints-landing.mjs com os mesmos
// valores — mudou aqui, muda lá.
const temas = [
  { nome: "Moderno", sub: "verde e coral", cores: ["#0f3d38", "#f87171"], img: "/moradi/tema-moderno.webp", alt: "Site de demonstração no tema Moderno, com a marca em verde e coral" },
  { nome: "Alto padrão", sub: "marinho e dourado", cores: ["#1b2a4a", "#c9a24a"], img: "/moradi/tema-alto-padrao.webp", alt: "O mesmo site no tema Alto padrão, com cabeçalho escuro e a marca em azul-marinho e dourado" },
  { nome: "Acolhedor", sub: "vinho e areia", cores: ["#6d1f2f", "#e0b48a"], img: "/moradi/tema-acolhedor.webp", alt: "O mesmo site no tema Acolhedor, com o cabeçalho na cor vinho da marca" },
];

/**
 * Os layouts, em seção própria e não como mais três fachadas: o tema troca a
 * pele e o layout troca a estrutura (ver shared/models/site-layout.ts), e uma
 * fileira só com seis opções faria parecer que se escolhe um OU outro.
 *
 * Nome, resumo e lista vêm do modelo, os mesmos do seletor do painel. Aqui fica
 * só o `alt` do print, num `Record` de propósito: layout novo sem `alt` não
 * compila, e sem o arquivo cai em test/app/landing-layouts.test.ts. Os prints
 * saem de `SO=layouts node scripts/prints-landing.mjs`.
 */
const layoutAlt: Record<SiteLayout, { pc: string; celular: string }> = {
  vitrine: {
    pc: "Site de demonstração no layout Vitrine, com a foto de capa e a busca logo abaixo",
    celular: "O layout Vitrine no celular, com a foto de capa, a busca e os filtros",
  },
  editorial: {
    pc: "O mesmo site no layout Editorial, com um imóvel em foto grande ao lado de quatro menores",
    celular: "O layout Editorial no celular, com a foto de capa em tela cheia, o título grande e a busca sobre a borda",
  },
  portal: {
    pc: "O mesmo site no layout Portal, com a busca completa, atalhos por bairro e a contagem de imóveis de cada um",
    celular: "O layout Portal no celular, com a busca por bairro, tipo, quartos e preço",
  },
};
const layouts = SITE_LAYOUTS.filter((l) => SITE_LAYOUT_PRONTO[l]).map((l) => ({
  chave: l,
  nome: SITE_LAYOUT_LABELS[l],
  resumo: SITE_LAYOUT_RESUMO[l],
  alt: layoutAlt[l],
  // `?layout=` vale em produção para layout pronto (`layoutDaPrevia`): o
  // visitante confere o print navegando na demo de verdade.
  url: `${demoUrl.replace(/\/$/, "")}/?layout=${l}`,
}));
const layoutAtivo = ref(0);
const layoutSel = computed(() => layouts[layoutAtivo.value]!);

/**
 * Um dia na rotina de quem usa, em vez de mais uma lista de recursos: cada hora
 * é um recurso que já existe, na ordem em que ele aparece na vida do corretor.
 * O texto não promete resultado ("você vende mais"), só o que o sistema faz.
 */
const momentos = [
  { hora: "08h", t: "Você cadastra um imóvel pelo celular.", d: "Fotos, dados e a descrição do anúncio. Publicado, ele entra no site e no feed dos portais." },
  { hora: "10h", t: "Alguém pesquisa \"sobrado em Quinta da Lagoa\".", d: "E cai na página do seu imóvel, no seu domínio, com a sua marca." },
  { hora: "11h", t: "O contato chega no seu WhatsApp.", d: "A mensagem já vem com o código do imóvel, e o lead entra no funil." },
  { hora: "15h", t: "A visita fica marcada no funil.", d: "Com o retorno agendado e o corretor responsável." },
  { hora: "20h", t: "O inquilino tira a segunda via sozinho.", d: "Na Área do Cliente do plano Imobiliária, sem mandar mensagem para você." },
].map((m, i, todos) => ({
  ...m,
  // Cada momento ocupa uma fatia igual da seção presa na tela; o primeiro já
  // começa visível e o último não sai, senão a seção abre e fecha vazia.
  cls: i === 0 ? "mom m0" : i === todos.length - 1 ? "mom mN" : "mom",
  range: `contain ${(i * 100) / todos.length}% contain ${((i + 1) * 100) / todos.length}%`,
}));

// Casinhas do horizonte da seção "Um dia": tamanhos variados para não parecer
// carimbo, e a soma das larguras cabe nos 1440 do viewBox.
const skyline = [1.6, 2.6, 2, 3.4, 2.6, 1.6, 4.6, 2, 2.6, 3.4, 1.6, 2.6, 2].reduce<{ x: number; tf: string[] }>(
  (acc, s) => {
    acc.tf.push(`translate(${acc.x.toFixed(0)} ${(129 - 24 * s).toFixed(1)}) scale(${s})`);
    acc.x += 26 * s + 21 + ((s * 13) % 34);
    return acc;
  },
  { x: 34, tf: [] },
).tf;

// Começa no Moderno porque é o tema que a demo pública usa: quem clica em
// "Ver um site no ar" logo depois encontra a mesma fachada.
const temaAtivo = ref(0);
const temaSel = computed(() => temas[temaAtivo.value]!);

const passos = [
  { t: "A gente conversa", d: "Pelo WhatsApp, você conta como trabalha, quantos imóveis tem e se já possui domínio.", nota: "Uma conversa" },
  { t: "Você testa grátis por 3 dias", d: "Liberamos o seu acesso ao painel. Cadastre imóveis, veja o site e o funil de leads funcionando.", nota: "3 dias, sem custo" },
  { t: "Seu site vai ao ar", d: "Gostou? Você escolhe o plano, configuramos a marca e o endereço do site, e você assume o painel.", nota: "Mensal ou anual" },
];

/**
 * Preço em constante e não em tabela: só a landing mostra, e muda raramente.
 * Ver a tabela de decisões da spec. A constante mora em `moradi-roteiro.ts`
 * porque o chat também cita os valores. `chave: null` é "sob consulta": o
 * seletor de período não mexe nesse plano. O Corretor não tem anual, então o
 * seletor também não o move.
 */
const periodo = ref<PeriodoPlano>("mensal");
// O instante vem do servidor pelo payload: com o relógio de cada lado, a virada
// da promoção (ou um computador com a data errada) daria hydration mismatch.
const agora = new Date(useState("lp-agora", () => Date.now()).value);
const planos = [
  {
    nome: "Corretor",
    chave: "corretor" as const,
    para: "Para quem só quer anunciar",
    itens: [
      `Até ${LIMITES.corretor.imoveis} imóveis ativos e ${LIMITES.corretor.usuarios} usuário`,
      "Postar, editar e remover imóveis",
      "Site com catálogo e busca",
      "Página própria por imóvel, pronta para o Google",
      "WhatsApp em cada anúncio",
      "Domínio próprio",
      "Feed para ZAP, Viva Real e OLX",
    ],
    cta: "Quero o Corretor",
    destaque: false,
  },
  {
    nome: "Imobiliária Essencial",
    chave: "essencial" as const,
    para: "Para a imobiliária que está começando",
    itens: [
      `Até ${LIMITES.essencial.imoveis} imóveis ativos e ${LIMITES.essencial.usuarios} usuários`,
      "Tudo do Corretor",
      "Funil de leads com retornos",
      "App do painel",
      `Painel de gestão de vendas e locações, até ${LIMITES.essencial.contratos} contratos`,
    ],
    cta: "Quero o Essencial",
    destaque: false,
  },
  {
    nome: "Imobiliária",
    chave: "imobiliaria" as const,
    para: "Para quem tem equipe, locação e carteira",
    itens: [
      `Até ${LIMITES.imobiliaria.imoveis} imóveis ativos, ${LIMITES.imobiliaria.usuarios} usuários e ${LIMITES.imobiliaria.contratos} contratos ativos`,
      "Tudo do Essencial",
      `Descrição por IA, até ${COTA_MENSAL_DESCRICAO} por mês`,
      "Vários corretores, com perfil e leads atribuídos",
      "Permissões por perfil na gestão",
      "Área do Cliente para inquilino, proprietário e fiador",
      "Vistoria digital, com app de campo",
      "Página Quem somos",
    ],
    cta: "Quero o Imobiliária",
    destaque: true,
  },
  {
    nome: "Sob medida",
    chave: null,
    para: "Para redes e grandes carteiras",
    itens: [
      "Limites combinados com você",
      "Tudo do Imobiliária",
      "Importação assistida dos imóveis",
      "Mais de um site ou domínio",
      "Suporte prioritário",
    ],
    cta: "Conversar",
    destaque: false,
  },
];

/** O que o cartão mostra: valor grande e a linha de baixo, conforme o período escolhido. */
function cartaoDePreco(chave: (typeof planos)[number]["chave"]): { valor: string; nota: string } | null {
  if (chave === null) return null;
  if (chave === "corretor") {
    const { mensal } = PRECOS.corretor;
    const promo = promocaoCorretor(agora);
    return promo
      ? { valor: brl(promo.preco), nota: `Promoção para quem assinar até ${promo.ate}; depois, ${brl(mensal)}. ${DURACAO_PROMOCAO}` }
      : { valor: brl(mensal), nota: "Só mensal" };
  }
  const { mensal, anual } = PRECOS[chave];
  return periodo.value === "anual"
    ? { valor: brl(anual), nota: `no plano anual, 10% menos que os ${brl(mensal)} do mensal` }
    : { valor: brl(mensal), nota: `ou ${brl(anual)}/mês no plano anual, 10% menos` };
}
const recursoDestaque = recursos[0]!;
const recursosResto = recursos.slice(1);

/**
 * Atraso da entrada por posição na fileira: cartões vizinhos entram um depois
 * do outro, e não em bloco. Índice 0 não atrasa.
 */
const atraso = ["", "rv2", "rv3", "rv5", "rv5"];

const faq = [
  {
    q: "Tem teste grátis?",
    a: "Tem, e recomendamos. São 3 dias grátis com acesso ao painel de verdade, sem cobrança nenhuma: você cadastra imóveis, vê como fica o site e recebe contatos. O acesso é liberado por nós, pelo WhatsApp.",
  },
  {
    q: "Em quanto tempo o site fica no ar?",
    a: "Com as fotos e os dados dos imóveis em mãos, configurar site, cores e domínio é questão de dias. O que costuma demorar é reunir o conteúdo, e nisso a gente ajuda.",
  },
  {
    q: "Preciso ter domínio próprio?",
    a: "Não. Durante o teste grátis o site roda em seunome.usemoradi.com.br. Ao fechar, em qualquer plano, a gente compra o domínio para você, registrado no seu nome, e cuida de toda a configuração. Se você já tiver um, usamos o seu.",
  },
  {
    q: "Quem cadastra os imóveis?",
    a: "Você, pelo painel, no computador ou no celular. Se preferir, fazemos a carga inicial junto com você.",
  },
  {
    q: "Como funciona o pagamento?",
    a: `Depois do teste, você escolhe o plano. O Corretor é só mensal, a ${brl(precoCorretor(agora))}${promocaoCorretor(agora) ? ` para quem assinar até ${promocaoCorretor(agora)!.ate}; depois, ${brl(PRECOS.corretor.mensal)}. ${DURACAO_PROMOCAO}` : "."} No Imobiliária Essencial (${brl(PRECOS.essencial.mensal)}) e no Imobiliária (${brl(PRECOS.imobiliaria.mensal)}), o plano anual tem 10% de desconto: ${brl(PRECOS.essencial.anual)} e ${brl(PRECOS.imobiliaria.anual)} por mês. ${REGRA_ANUAL}`,
  },
  {
    q: "E se eu sair?",
    a: "Os imóveis, as fotos e o domínio são seus. O domínio é registrado no seu nome: a gente só compra e administra. Se você sair, passamos a gestão para você, e ele pode apontar para onde quiser. Nada fica preso aqui.",
  },
  {
    q: "A descrição por IA publica sozinha?",
    a: "Não. A IA sugere o texto e você decide: usa, edita, pede outra versão ou desfaz. Nada vai para o site sem passar pelos seus olhos.",
  },
  {
    q: "Meus imóveis vão para os portais?",
    a: "Sim. O painel gera um feed no padrão do Canal Pro. Você cola o endereço uma vez e ZAP, Viva Real e OLX passam a receber os imóveis publicados, e as atualizações.",
  },
];

useSeoMeta({
  title: "Sites de imóveis para corretores e imobiliárias",
  description:
    "Site de imóveis com a sua marca, no seu domínio: catálogo com busca, página por imóvel no Google, funil de leads e descrição por IA. Teste grátis por 3 dias.",
  ogTitle: "Moradi — Sites de imóveis para corretores e imobiliárias",
  ogDescription:
    "Seus imóveis no Google, com a sua marca. Catálogo, funil de leads e descrição por IA. Teste grátis por 3 dias.",
  ogSiteName: "Moradi",
  ogType: "website",
});

/**
 * Card social próprio, sobrescrevendo o que app.vue e index.vue anunciam
 * (/og/home.jpg). Sem tenant, aquela rota só consegue devolver um retângulo
 * liso na cor da plataforma — o runtime da Vercel não tem fontes para escrever
 * texto —, e era isso que aparecia ao colar usemoradi.com.br no WhatsApp.
 * Este é estático, gerado por scripts/og-landing.mjs. Regerou? Suba a versão:
 * o WhatsApp guarda o preview por URL e não revalida.
 */
const OG_VERSAO = "1";
const requestUrl = useRequestURL();
useOgCard(() => ({
  url: `${requestUrl.origin}/moradi/og.jpg?v=${OG_VERSAO}`,
  alt: "Moradi: seus imóveis no Google, com a sua marca. Site de imóveis para corretores e imobiliárias.",
}));
</script>

<template>
  <div class="lp">
    <!-- Sprite dos ícones de traço. Tabler (`AppIcon`) só tem os ícones que o
         site dos clientes usa; estes são da landing e não justificam crescer a
         coleção bundlada que vai para todo tenant. -->
    <svg width="0" height="0" class="lp-sprite" aria-hidden="true">
      <symbol id="lp-i-check" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor" opacity=".14" /><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M7.5 12.5l3 3 6-6.5" /></symbol>
      <symbol id="lp-i-tick" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7" /></symbol>
      <symbol id="lp-i-plus" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 5v14M5 12h14" /></symbol>
      <symbol id="lp-i-arrow" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M5 12h14M13 6l6 6-6 6" /></symbol>
      <symbol id="lp-i-spark" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" /></symbol>
      <symbol id="lp-mark" viewBox="0 0 26 26"><path d="M13 2 24 10.5V23a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V10.5Z" fill="#f4b400" /><path d="M8 24v-8.5a5 5 0 0 1 10 0V24" fill="none" stroke="#16181b" stroke-width="2.6" /></symbol>
    </svg>

    <!-- Barra de leitura: mostra quanto falta numa página longa, e é a única
         animação presa à rolagem da página inteira, não a uma seção. -->
    <div class="prog" aria-hidden="true" />

    <a class="trialbar" :href="waTeste" target="_blank" rel="noopener">
      <span class="tb-tag">3 dias de teste grátis</span>
      <span class="tb-txt">Use o painel de verdade, com os seus imóveis, sem pagar nada e antes de fechar.</span>
      <span class="tb-go">Pedir meu teste grátis<svg aria-hidden="true"><use href="#lp-i-arrow" /></svg></span>
    </a>

    <div class="lp-wrap">
      <header class="nav">
        <div class="nav-in">
          <a class="logo" href="#topo"><svg aria-hidden="true"><use href="#lp-mark" /></svg>moradi</a>
          <nav class="nav-links" aria-label="Seções">
            <a href="#vitrine">O site</a>
            <a href="#dia">Um dia</a>
            <a href="#recursos">Recursos</a>
            <a href="#gestao">Gestão</a>
            <a href="#fachada">Fachadas</a>
            <a href="#planos">Planos</a>
            <a href="#duvidas">Dúvidas</a>
          </nav>
          <a class="btn primary sm nav-cta" :href="waSite" target="_blank" rel="noopener"><AppIcon name="wa" />Quero meu site</a>
        </div>
      </header>

      <main>
        <!-- ============ HERO ============ -->
        <!-- Texto e foto na razão áurea (1,618 : 1), e a foto num retângulo
             89 × 144, dois números seguidos de Fibonacci: a espiral desenhada
             por cima é a da própria moldura, não enfeite colado. -->
        <section id="topo" class="hero">
          <div class="hero-copy">
            <span class="lp-eyebrow">Site de imóveis para corretores e imobiliárias</span>
            <h1>Seus imóveis no Google, com a <em class="s">sua</em> marca.</h1>
            <p class="sub">
              Um site com catálogo, busca e página própria para cada imóvel, no
              seu domínio. Você publica pelo celular e o cliente chega no seu
              WhatsApp.
            </p>
            <div class="ctas">
              <a class="btn primary" :href="waTeste" target="_blank" rel="noopener"><AppIcon name="wa" />Testar grátis por 3 dias</a>
              <a class="btn outline" :href="demoUrl" target="_blank" rel="noopener">Ver um site no ar</a>
            </div>
            <div class="micro">
              <span><svg aria-hidden="true"><use href="#lp-i-tick" /></svg>A partir de {{ brl(precoCorretor(agora)) }}/mês</span>
              <span><svg aria-hidden="true"><use href="#lp-i-tick" /></svg>Domínio no seu nome</span>
              <span><svg aria-hidden="true"><use href="#lp-i-tick" /></svg>3 dias de teste grátis</span>
            </div>
          </div>
          <div class="hero-media">
            <div class="hero-frame">
              <!-- LCP da página: sem lazy e com prioridade alta. -->
              <img src="/moradi/corretora-chaves.webp" alt="Corretora de óculos e blazer segurando as chaves de um imóvel" width="1400" height="934" fetchpriority="high">
              <svg viewBox="0 0 89 144" preserveAspectRatio="none" aria-hidden="true">
                <g transform="matrix(0 1 -1 0 89 0)" fill="none" stroke-linecap="round">
                  <path d="M89 0V89M89 55H144M110 55V89M89 68H110M102 55V68M102 63H110M105 63V68M102 65H105M104 63V65" stroke="rgba(255,255,255,.38)" stroke-width=".35" />
                  <path class="hero-spiral" pathLength="1" stroke-dasharray="1" d="M0 89 A89 89 0 0 1 89 0 A55 55 0 0 1 144 55 A34 34 0 0 1 110 89 A21 21 0 0 1 89 68 A13 13 0 0 1 102 55 A8 8 0 0 1 110 63 A5 5 0 0 1 105 68 A3 3 0 0 1 102 65 A2 2 0 0 1 104 63 A1 1 0 0 1 105 64" stroke="#f4b400" stroke-width="1" />
                </g>
              </svg>
            </div>
            <!-- Os dois cards são ilustração do que o produto faz (lead chegando,
                 página indexável), montados com dados da demo — não afirmam
                 volume nem resultado. -->
            <div class="float f-lead bob" aria-hidden="true">
              <b>Novo contato no WhatsApp</b>
              <span>"Olá! Tenho interesse no Sobrado NC-0339."</span>
            </div>
            <div class="float f-google bob2" aria-hidden="true">
              <b>Sobrado em Quinta da Lagoa</b>
              <span>Página própria, pronta para o Google</span>
            </div>
          </div>
        </section>

        <div class="band" aria-label="O que vem incluso">
          <div v-for="(i, k) in incluso" :key="i.t" class="rv" :class="atraso[k]">
            <i>0{{ k + 1 }}</i>
            <b>{{ i.t }}</b>
            <span>{{ i.d }}</span>
          </div>
        </div>

        <!-- ============ O SITE ============ -->
        <section id="vitrine" class="section vitrine">
          <div class="head sticky">
            <span class="lp-eyebrow">O que o seu cliente vê</span>
            <h2>Um site de imobiliária de verdade, não um perfil com link na bio.</h2>
            <p>
              Estes são prints do site de demonstração, sem retoque. Busca por
              bairro, preço e quartos, fotos grandes e o botão de WhatsApp
              sempre à mão.
            </p>
            <div class="ctas">
              <a class="btn dark" :href="demoUrl" target="_blank" rel="noopener">Abrir o site de demonstração<svg aria-hidden="true"><use href="#lp-i-arrow" /></svg></a>
            </div>
          </div>
          <div class="vitrine-media">
            <div class="tela-pc grow">
              <img src="/moradi/print-catalogo.webp" alt="Catálogo do site de demonstração no computador, com cards de imóveis e filtros" width="1400" height="532" loading="lazy" decoding="async">
              <div class="phone par"><img src="/moradi/print-imovel.webp" alt="Página de um imóvel no celular, com preço, fotos e botão Tenho interesse" width="700" height="1371" loading="lazy" decoding="async"></div>
            </div>
            <div class="notes">
              <div class="rv"><i>BUSCA</i><b>O cliente filtra, não rola feed</b><span>Tipo, bairro, faixa de preço e quartos, rápido no celular e sem recarregar a página.</span></div>
              <div class="rv rv2"><i>GOOGLE</i><b>Cada imóvel tem endereço próprio</b><span>Quem pesquisa "sobrado em Quinta da Lagoa" pode cair direto no seu anúncio.</span></div>
              <div class="rv rv3"><i>CONTATO</i><b>O lead chega com contexto</b><span>A mensagem já vem com o código do imóvel. Você sabe do que se trata antes de responder.</span></div>
            </div>
          </div>
        </section>

        <!-- ============ UM DIA ============ -->
        <!-- Seção alta (2800px) com um palco preso na tela: a rolagem vira o
             relógio, o sol cruza o céu e as portas acendem à noite. Sem
             suporte a animation-timeline, ou com movimento reduzido, a seção
             tem a altura do conteúdo e os cinco momentos viram uma lista — a
             alternativa em JS (observer de rolagem) pagaria script em toda
             visita para um enfeite que o CSS já resolve nos navegadores que
             suportam. -->
        <section id="dia" class="dia bleed">
          <div class="dstage">
            <div class="ceu" aria-hidden="true">
              <span class="ceu-t">Um dia com o Moradi</span>
              <div class="moon" />
              <div class="arco">
                <div class="arco-linha" />
                <div class="sunarm"><div class="sol" /></div>
              </div>
              <svg class="skyline" viewBox="0 0 1440 130" preserveAspectRatio="xMidYMax slice">
                <g v-for="tf in skyline" :key="tf" :transform="tf">
                  <path d="M13 2 24 10.5V23a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V10.5Z" fill="#16181b" />
                  <path class="luz" d="M8 24V15.5A5 5 0 0 1 18 15.5V24Z" fill="#3d4248" />
                </g>
                <path d="M0 129H1440" stroke="#16181b" stroke-width="2" />
              </svg>
            </div>
            <ol class="moms">
              <li v-for="m in momentos" :key="m.hora" :class="m.cls" :style="{ animationRange: m.range }">
                <em class="s hora">{{ m.hora }}</em>
                <h3>{{ m.t }}</h3>
                <p>{{ m.d }}</p>
              </li>
            </ol>
          </div>
        </section>

        <!-- ============ IA ============ -->
        <section id="ia" class="section">
          <div class="split">
            <!-- Réplica da tela do painel, não print: a tela real fica atrás do
                 login e o texto de exemplo precisa ser legível neste tamanho.

                 ⚠️ Réplica tem de ser FIEL: ela já mostrou pastilhas de tom
                 clicáveis e "Usar este texto" quando o painel não tinha nenhum
                 dos dois. Mudou o bloco em app/pages/admin/imoveis/[id].vue,
                 muda aqui junto. -->
            <div class="ai-card rv" aria-hidden="true">
              <div class="ai-top">
                <span class="ai-title"><svg><use href="#lp-i-spark" /></svg>Descrição por IA</span>
                <span class="ai-quota">Restam 63 de {{ COTA_MENSAL_DESCRICAO }} este mês</span>
              </div>
              <div class="ai-tone-line">Tom: <b>Caloroso</b> · <u>alterar</u></div>
              <div class="ai-field">
                <span class="ai-label">Dicas para a IA</span>
                <div class="ai-input">Rua tranquila, perto da escola, quintal com churrasqueira, reformado em 2024</div>
              </div>
              <div class="ai-out">
                <span class="ai-out-t">Sugestão da IA — confira antes de usar</span>
                <p>Sobrado de 3 quartos em rua tranquila do Quinta da Lagoa, a poucos minutos da escola. A reforma de 2024 deixou a casa pronta para morar, e o quintal com churrasqueira é o lugar dos fins de semana em família.</p>
                <div class="ai-actions"><span class="btn dark sm">Usar este texto</span><span class="ai-undo">Descartar</span></div>
              </div>
            </div>
            <div class="copy">
              <span class="lp-eyebrow">Descrição por IA</span>
              <h2>A descrição do anúncio, escrita em segundos.</h2>
              <p class="lp-lead">
                A IA lê os dados e as fotos do imóvel, junta com as suas dicas e
                escreve a descrição no tom da sua imobiliária. Você lê, ajusta e
                só então publica.
              </p>
              <ul class="checks">
                <li class="rv"><svg aria-hidden="true"><use href="#lp-i-check" /></svg><div><b>Três tons para escolher</b><span>Sóbrio, caloroso ou alto padrão, definido uma vez no painel.</span></div></li>
                <li class="rv rv2"><svg aria-hidden="true"><use href="#lp-i-check" /></svg><div><b>Nada vai ao ar sem você</b><span>A IA sugere o texto. Quem publica é sempre o corretor, depois de ler.</span></div></li>
                <li class="rv rv3"><svg aria-hidden="true"><use href="#lp-i-check" /></svg><div><b>Gerar, reescrever ou desfazer</b><span>Não gostou? Peça outra versão ou volte ao texto anterior com um clique.</span></div></li>
              </ul>
              <p class="ai-note">Até {{ COTA_MENSAL_DESCRICAO }} descrições por mês no plano Imobiliária.</p>
            </div>
          </div>
        </section>

        <!-- ============ RECURSOS ============ -->
        <section id="recursos" class="section">
          <div class="head">
            <span class="lp-eyebrow">Tudo o que vem pronto</span>
            <h2>O site na frente, a operação por trás.</h2>
            <p>Não é só vitrine. O painel cuida dos contatos, dos portais e dos contratos, no mesmo login.</p>
          </div>
          <div class="bento">
            <div class="feat feat-hi rv">
              <svg class="bento-spiral" viewBox="0 0 144 89" aria-hidden="true">
                <path d="M89 0V89M89 55H144M110 55V89M89 68H110M102 55V68M102 63H110" fill="none" stroke="#3d4248" stroke-width=".5" />
                <rect x=".5" y=".5" width="143" height="88" fill="none" stroke="#3d4248" stroke-width=".5" />
                <path class="spiral" pathLength="1" stroke-dasharray="1" d="M0 89 A89 89 0 0 1 89 0 A55 55 0 0 1 144 55 A34 34 0 0 1 110 89 A21 21 0 0 1 89 68 A13 13 0 0 1 102 55 A8 8 0 0 1 110 63 A5 5 0 0 1 105 68" fill="none" stroke="#f4b400" stroke-width="1.2" />
              </svg>
              <div><b>{{ recursoDestaque.t }}</b><span>{{ recursoDestaque.d }}</span></div>
            </div>
            <div v-for="(r, k) in recursosResto" :key="r.t" class="feat rv" :class="atraso[k % 3 + 1]">
              <b>{{ r.t }}</b>
              <span>{{ r.d }}</span>
            </div>
          </div>
        </section>

        <!-- ============ GESTÃO ============ -->
        <!-- Separada de "recursos": lá está o painel do site (imóveis, leads,
             tema); aqui, a gestão de contratos, que começa no Essencial.
             Misturar as duas faria o Corretor parecer levar a gestão. Área do
             Cliente e permissões aparecem aqui, mas são só do Imobiliária, e
             por isso cada frase diz o plano. -->
        <section id="gestao" class="section noite bleed">
          <div class="head">
            <span class="lp-eyebrow">A partir do Essencial · Gestão de contratos</span>
            <h2>Da proposta à chave entregue, cada contrato num lugar só.</h2>
            <p>Vendas e locações andam por etapas, com documentos, prazos e pendências à vista. No plano Imobiliária, o seu cliente também acompanha pela Área do Cliente, sem ligar para perguntar.</p>
          </div>
          <div class="gestao-stage">
            <div class="tela-pc grow"><img src="/moradi/gestao-dashboard.webp" alt="Dashboard do painel de gestão de demonstração, com vendas em andamento, locações ativas, aluguéis em atraso e a lista do que precisa de atenção" width="1400" height="875" loading="lazy" decoding="async"></div>
            <div class="phone par"><img src="/moradi/area-cliente.webp" alt="Início da Área do Cliente no celular, visto como inquilino, com o que fazer agora: responder à vistoria de saída e o aluguel em atraso" width="700" height="1400" loading="lazy" decoding="async"></div>
          </div>
          <div class="telas">
            <figure v-for="(t, k) in telasGestao" :key="t.t" class="tela rv" :class="atraso[k]">
              <div class="janela"><img :src="t.img" :alt="t.alt" width="1200" height="750" loading="lazy" decoding="async"></div>
              <figcaption><b>{{ t.t }}</b><span>{{ t.d }}</span></figcaption>
            </figure>
          </div>
          <!-- Cada frase é o recorte do mapper (server/mappers/portal-locacao.mapper.ts,
               `paraInquilino`/`paraProprietario`/`paraFiador`), não o que seria bom
               ter. O fiador, por exemplo, vê o total em atraso e não o boleto. -->
          <h3 class="papeis-t">Na Área do Cliente, cada pessoa da locação entra com o próprio login e vê só a sua parte</h3>
          <div class="papeis">
            <div class="rv"><i>INQUILINO</i><span>Boleto do mês, segunda via, envio de comprovante e os documentos da locação.</span></div>
            <div class="rv rv2"><i>PROPRIETÁRIO</i><span>Aluguéis pagos e em aberto, a taxa da imobiliária e cada repasse, mês a mês.</span></div>
            <div class="rv rv3"><i>FIADOR</i><span>Se a locação está em dia e, quando não está, quanto falta pagar.</span></div>
          </div>
          <p class="fine">
            Prints do painel de demonstração, com dados fictícios.
            <a :href="waGestao" target="_blank" rel="noopener">Peça para ver o painel funcionando</a>.
          </p>
        </section>

        <!-- ============ VISTORIA ============ -->
        <!-- Logo depois da gestão porque é a mesma locação: a
             vistoria de entrada sai do contrato e a de saída o encerra. Cada
             frase da ciência é regra do servidor (spec 2026-12-02-vistorias),
             não promessa: o prazo de 5 dias corridos e o silêncio como aceite
             têm efeito jurídico, e a landing não pode dizer outra coisa. -->
        <section id="vistoria" class="section">
          <div class="vistoria">
            <div class="vistoria-media">
              <div class="phone fan"><img src="/moradi/vistoria-campo.webp" alt="App de campo do vistoriador no celular, com o progresso por ambiente e o próximo item a avaliar" width="700" height="1400" loading="lazy" decoding="async"></div>
            </div>
            <div class="copy">
              <span class="lp-eyebrow">Plano Imobiliária · Vistoria digital</span>
              <h2>Vistoria feita no celular, laudo com foto e a resposta do inquilino registrada.</h2>
              <p class="lp-lead">O vistoriador preenche e fotografa pelo app, mesmo sem sinal: as fotos sobem quando a rede volta. A imobiliária revisa, publica e acompanha cada vistoria até a ciência do inquilino.</p>
              <!-- As barras crescem em 38,2%, 61,8% e 100% (as frações áureas):
                   é o caminho da vistoria até a ciência, não uma medida. -->
              <ol class="etapas">
                <li><div><b>Publicada</b><span>O aviso chega por e-mail, e o laudo abre com as fotos de cada item. Fica registrado quando ele abriu.</span></div><i><i class="fill" style="width: 38.2%" /></i></li>
                <li><div><b>5 dias</b><span>Pela Área do Cliente, ele aceita ou contesta item por item, com foto. Sem resposta no prazo, a vistoria vale como aceita.</span></div><i><i class="fill" style="width: 61.8%" /></i></li>
                <li><div><b>Na saída</b><span>A vistoria de saída vem comparada com a de entrada, para ninguém discutir de memória.</span></div><i><i class="fill ipe" style="width: 100%" /></i></li>
              </ol>
            </div>
          </div>
          <div class="telas telas-3">
            <figure class="tela rv">
              <div class="janela"><img src="/moradi/vistoria-lista.webp" alt="Lista de vistorias do painel de demonstração, com uma vistoria de saída em campo, uma publicada aguardando o inquilino e uma aceita" width="1400" height="875" loading="lazy" decoding="async"></div>
              <figcaption><b>Cada vistoria na sua etapa</b><span>Em campo, publicada aguardando o inquilino ou aceita, numa lista só.</span></figcaption>
            </figure>
            <figure v-for="(t, k) in telasVistoria" :key="t.t" class="tela rv" :class="atraso[k + 1]">
              <div class="janela"><img :src="t.img" :alt="t.alt" width="1200" height="750" loading="lazy" decoding="async"></div>
              <figcaption><b>{{ t.t }}</b><span>{{ t.d }}</span></figcaption>
            </figure>
          </div>
          <p class="fine">
            Prints do painel de demonstração, com dados fictícios.
            <a :href="waVistoria" target="_blank" rel="noopener">Peça para ver uma vistoria de ponta a ponta</a>.
          </p>
        </section>

        <!-- ============ PLANTAS (LAYOUTS) ============ -->
        <!-- Antes das fachadas porque é a ordem da escolha: primeiro como a
             casa é por dentro, depois a cor dela. -->
        <section id="layouts" class="section">
          <div class="head">
            <span class="lp-eyebrow">Layouts do site</span>
            <h2 class="big">Primeiro, <em class="s">escolha a planta.</em></h2>
            <p>O layout muda a estrutura do site: o que aparece primeiro, como se busca e o tamanho das fotos. Imóveis, cores e textos continuam os mesmos.</p>
          </div>
          <div class="plantas" role="group" aria-label="Layouts do site">
            <button
              v-for="(l, k) in layouts"
              :key="l.chave"
              type="button"
              class="planta-btn"
              :aria-pressed="layoutAtivo === k"
              @click="layoutAtivo = k"
            >
              <svg viewBox="0 0 89 55" aria-hidden="true">
                <g v-if="l.chave === 'vitrine'"><rect x="0" y="0" width="55" height="8" /><rect class="ac" x="0" y="13" width="89" height="13" /><rect x="0" y="31" width="27" height="24" /><rect x="31" y="31" width="27" height="24" /><rect x="62" y="31" width="27" height="24" /></g>
                <g v-else-if="l.chave === 'editorial'"><rect class="ac" x="0" y="0" width="42" height="55" /><rect x="46" y="0" width="19.5" height="25.5" /><rect x="69.5" y="0" width="19.5" height="25.5" /><rect x="46" y="29.5" width="19.5" height="25.5" /><rect x="69.5" y="29.5" width="19.5" height="25.5" /></g>
                <g v-else><rect class="ac" x="0" y="0" width="89" height="21" /><rect x="0" y="25" width="19.5" height="13" /><rect x="23.2" y="25" width="19.5" height="13" /><rect x="46.3" y="25" width="19.5" height="13" /><rect x="69.5" y="25" width="19.5" height="13" /><rect x="0" y="42" width="19.5" height="13" /><rect x="23.2" y="42" width="19.5" height="13" /><rect x="46.3" y="42" width="19.5" height="13" /><rect x="69.5" y="42" width="19.5" height="13" /></g>
              </svg>
              <span><b>{{ l.nome }}</b><small>{{ l.resumo }}</small></span>
            </button>
          </div>
          <figure class="planta-preview lift">
            <div class="planta-telas">
              <div class="tela-pc"><img :key="layoutSel.chave" :src="`/moradi/layout-${layoutSel.chave}-pc.webp`" :alt="layoutSel.alt.pc" width="1400" height="875" loading="lazy" decoding="async"></div>
              <div class="phone"><img :key="layoutSel.chave" :src="`/moradi/layout-${layoutSel.chave}-celular.webp`" :alt="layoutSel.alt.celular" width="700" height="1400" loading="lazy" decoding="async"></div>
            </div>
            <figcaption>
              <span aria-live="polite">Layout <b>{{ layoutSel.nome }}</b>, no computador e no celular</span>
              <a class="btn outline sm" :href="layoutSel.url" target="_blank" rel="noopener">Ver o {{ layoutSel.nome }} ao vivo<svg aria-hidden="true"><use href="#lp-i-arrow" /></svg></a>
            </figcaption>
          </figure>
          <!-- O seletor mora no painel de gestão, que o Corretor não tem: sem a
               ressalva, a seção prometeria a ele uma troca que ele não acha. -->
          <p class="fine">A troca é feita no painel de gestão, com prévia antes de publicar, a partir do plano Imobiliária Essencial.</p>
        </section>

        <!-- ============ FACHADAS ============ -->
        <!-- Botões de verdade, e não três celulares lado a lado: escolher a
             fachada é o gesto que o cliente faz no painel, e o clique conta
             isso melhor que a comparação parada. -->
        <section id="fachada" class="section">
          <div class="fachada">
            <div class="copy">
              <span class="lp-eyebrow">Sua marca, não a nossa</span>
              <h2 class="big">A mesma casa, <em class="s">com a sua fachada.</em></h2>
              <p class="lp-lead">Tema, cores, logo e textos você troca no painel, em um clique. O cliente vê o seu nome do começo ao fim, sem selo da Moradi atravessando o anúncio. Escolha uma casa:</p>
              <div class="casas" role="group" aria-label="Temas do site">
                <button
                  v-for="(t, k) in temas"
                  :key="t.nome"
                  type="button"
                  class="casa-btn"
                  :aria-pressed="temaAtivo === k"
                  @click="temaAtivo = k"
                >
                  <svg :width="temaAtivo === k ? 110 : 89" :height="temaAtivo === k ? 110 : 89" viewBox="0 0 26 26" aria-hidden="true">
                    <path d="M13 2 24 10.5V23a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V10.5Z" :fill="t.cores[0]" />
                    <path d="M8 24V15.5A5 5 0 0 1 18 15.5V24Z" :fill="temaAtivo === k ? '#f4b400' : '#fbfbf9'" />
                  </svg>
                  <span>{{ t.nome }}</span>
                </button>
              </div>
            </div>
            <figure class="fachada-preview lift">
              <div class="phone"><img :key="temaSel.img" :src="temaSel.img" :alt="temaSel.alt" width="700" height="1400" loading="lazy" decoding="async"></div>
              <figcaption aria-live="polite"><span class="chips"><i v-for="c in temaSel.cores" :key="c" :style="{ background: c }" /></span><span><b>{{ temaSel.nome }}</b> · {{ temaSel.sub }}</span></figcaption>
            </figure>
          </div>
          <p class="fine">
            O mesmo site de demonstração em três temas, trocados no painel em um clique.
            <a :href="demoUrl" target="_blank" rel="noopener">Abra a demo e clique em tudo</a>.
          </p>
        </section>

        <!-- ============ COMO FUNCIONA ============ -->
        <section id="como" class="section">
          <div class="head">
            <span class="lp-eyebrow">Como funciona</span>
            <h2>Do primeiro contato ao site no ar.</h2>
          </div>
          <svg class="caminho" viewBox="0 0 1000 89" preserveAspectRatio="none" aria-hidden="true"><path class="spiral" pathLength="1" stroke-dasharray="1" d="M0 70 C 140 70, 200 13, 333 13 S 530 76, 666 40 S 880 8, 1000 30" fill="none" stroke="#f4b400" stroke-width="3" stroke-linecap="round" vector-effect="non-scaling-stroke" /></svg>
          <ol class="steps">
            <li v-for="(p, i) in passos" :key="p.t" class="step rv" :class="atraso[i * 2]">
              <em class="s n" aria-hidden="true">{{ i + 1 }}</em>
              <h3>{{ p.t }}</h3>
              <p>{{ p.d }}</p>
              <small>{{ p.nota }}</small>
            </li>
          </ol>
        </section>

        <!-- ============ PLANOS ============ -->
        <section id="planos" class="section noite bleed">
          <div class="chave-head">
            <div class="chave-arte" aria-hidden="true">
              <svg viewBox="-10 -10 360 140"><g class="keyturn"><path class="chave" pathLength="1" d="M55 21A34 34 0 1 0 55 89A34 34 0 1 0 55 21ZM89 55H320M262 55V89M292 55V80M320 55V89" fill="none" stroke="#f4b400" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" /><circle cx="55" cy="55" r="11" fill="#f4b400" /></g></svg>
            </div>
            <div class="copy">
              <span class="lp-eyebrow">Planos</span>
              <h2 class="big">A chave <em class="s ipe">fica com você.</em></h2>
              <p class="lp-lead">Os imóveis, as fotos e o domínio são seus. Se um dia sair, nada fica preso aqui. E o preço está à vista, antes de qualquer conversa: primeiro você testa grátis por 3 dias; gostou, escolhe o plano, mensal ou anual.</p>
              <div class="term" role="group" aria-label="Período de pagamento">
                <button type="button" :class="{ 'is-on': periodo === 'mensal' }" :aria-pressed="periodo === 'mensal'" @click="periodo = 'mensal'">Mensal</button>
                <button type="button" :class="{ 'is-on': periodo === 'anual' }" :aria-pressed="periodo === 'anual'" @click="periodo = 'anual'">Anual, 10% menos</button>
              </div>
            </div>
          </div>
          <div class="plans">
            <div v-for="(p, k) in planos" :key="p.nome" class="plan rv" :class="[{ hi: p.destaque }, atraso[k]]">
              <span v-if="p.destaque" class="lp-badge">Para equipes</span>
              <h3>{{ p.nome }}</h3>
              <p class="for">{{ p.para }}</p>
              <div class="lp-price" aria-live="polite">
                <template v-if="cartaoDePreco(p.chave)"><b>{{ cartaoDePreco(p.chave)!.valor }}</b><span>/mês</span></template>
                <b v-else>Consulte</b>
              </div>
              <p class="alt">
                <template v-if="cartaoDePreco(p.chave)">{{ cartaoDePreco(p.chave)!.nota }}</template>
                <template v-else>Valor combinado com você</template>
              </p>
              <ul>
                <li v-for="it in p.itens" :key="it"><svg aria-hidden="true"><use href="#lp-i-tick" /></svg>{{ it }}</li>
              </ul>
              <a class="btn" :class="p.destaque ? 'primary' : 'light'" :href="waSite" target="_blank" rel="noopener"><AppIcon name="wa" />{{ p.cta }}</a>
            </div>
          </div>
          <p class="plans-note">{{ REGRA_ANUAL }} Passou do limite no Imobiliária Essencial ou no Imobiliária? Pacote de +{{ ADICIONAIS.pacoteImoveis.quantidade }} imóveis por {{ brl(ADICIONAIS.pacoteImoveis.preco) }}/mês e usuário extra por {{ brl(ADICIONAIS.usuarioExtra.preco) }}/mês. Imóvel ativo é o que está publicado no site.</p>
        </section>

        <!-- ============ DÚVIDAS ============ -->
        <section id="duvidas" class="section">
          <div class="faq">
            <div class="head">
              <span class="lp-eyebrow">Dúvidas</span>
              <h2>O que perguntam antes de fechar.</h2>
              <p>Não achou a sua? Chame no WhatsApp: quem responde é quem faz o site.</p>
            </div>
            <div class="faq-list">
              <details v-for="(f, i) in faq" :key="f.q" :open="i === 0">
                <summary>{{ f.q }}<svg aria-hidden="true"><use href="#lp-i-plus" /></svg></summary>
                <p>{{ f.a }}</p>
              </details>
            </div>
          </div>
        </section>

        <!-- ============ CTA FINAL ============ -->
        <section class="final">
          <img class="grow" src="/moradi/chaves.webp" alt="" width="1600" height="1067" loading="lazy" decoding="async">
          <div class="final-in">
            <h2>O próximo cliente vai procurar no Google. Esteja lá com o seu nome.</h2>
            <p>Peça seu acesso pelo WhatsApp e teste grátis por 3 dias, com os seus imóveis, antes de assinar qualquer coisa.</p>
            <div class="ctas">
              <a class="btn primary" :href="waTeste" target="_blank" rel="noopener"><AppIcon name="wa" />Testar grátis por 3 dias</a>
              <a class="btn outline" :href="demoUrl" target="_blank" rel="noopener">Ver um site no ar<svg aria-hidden="true"><use href="#lp-i-arrow" /></svg></a>
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div class="foot">
          <div>
            <a class="logo" href="#topo"><svg aria-hidden="true"><use href="#lp-mark" /></svg>moradi</a>
            <p>Sites de imóveis para corretores e imobiliárias, com a sua marca e no seu domínio.</p>
          </div>
          <div><h4>Produto</h4><ul><li><a href="#vitrine">O site</a></li><li><a href="#recursos">Recursos</a></li><li><a href="#planos">Planos</a></li></ul></div>
          <div><h4>Ajuda</h4><ul><li><a href="#como">Como funciona</a></li><li><a href="#duvidas">Dúvidas</a></li><li><a :href="waSite" target="_blank" rel="noopener">Falar no WhatsApp</a></li></ul></div>
          <div><h4>Teste</h4><ul><li><a :href="waTeste" target="_blank" rel="noopener">Pedir meus 3 dias de teste grátis</a></li><li><a :href="demoUrl" target="_blank" rel="noopener">Site de demonstração</a></li></ul></div>
        </div>
        <div class="legal">
          <span>© {{ year }} Moradi</span>
          <span>Desenvolvido por <a :href="waSite" target="_blank" rel="noopener">{{ builtByName }}</a></span>
        </div>
      </footer>
    </div>

    <MoradiChat :agora="agora" :wa="wa" :demo-url="demoUrl" />
  </div>
</template>

<style scoped>
/* ============================================================
   Tokens da landing.
   Escopo local (.lp) e não :root: o resto do app pinta por tenant (--brand
   injetado no SSR), e misturar os dois faria a cor do último cliente vazar
   para cá. Tema único claro, de propósito — ver a spec.

   Espaçamentos e proporções seguem Fibonacci (8, 13, 21, 34, 55, 89, 144) e
   a razão áurea (1,618 : 1). Não é superstição: uma escala só, com saltos
   que o olho percebe, evita o 24/28/32 que não se distingue um do outro.
   ============================================================ */
.lp {
  --ink: #16181b;
  --ink-2: #3d4248;
  --muted: #6a7076;
  --paper: #fbfbf9;
  --stone: #efeee9;
  --stone-2: #e4e2db;
  --line: #dcdad3;
  /* Amarelo-ipê: só CTA principal e marcas pontuais. Texto por cima é sempre
     --ink — branco sobre este amarelo reprova em contraste. */
  --ipe: #f4b400;
  /* Ipê escurecido para texto pequeno sobre fundo claro: o --ipe puro some
     em 13px sobre o papel. */
  --ipe-ink: #a77700;
  --ipe-soft: #fff3cc;
  --night: #1c1f23;
  --r-lg: 34px;
  --r-md: 21px;
  --r-sm: 13px;
  --shadow: 0 1px 2px rgba(22, 24, 27, 0.06), 0 13px 34px -13px rgba(22, 24, 27, 0.22);
  --shadow-hi: 0 34px 55px -21px rgba(22, 24, 27, 0.45);
  --display: "Schibsted Grotesk", system-ui, sans-serif;
  --body: "Figtree", "Figtree Fallback: sans-serif", system-ui, sans-serif;
  --serif: "Instrument Serif", Georgia, serif;

  background: var(--paper);
  color: var(--ink);
  font: 17px/1.6 var(--body);
  padding-inline: 16px;
  /* O layout não tem overflow controlado e a faixa de topo sangra até a borda
     com margem negativa: sem isto, um arredondamento vira rolagem lateral.
     `clip` e não `hidden`: `hidden` cria contêiner de rolagem e mata o
     `position: sticky` da vitrine e do palco do "Um dia". */
  overflow-x: clip;
}
.lp-sprite { position: absolute; }
/* Classes com prefixo `lp-` onde o nome óbvio (.eyebrow, .badge, .price,
   .wrap, .lead) já existe no main.css global: `scoped` protege o global do
   componente, não o componente do global — o eyebrow herdava a pílula do
   Hero dos clientes. */
/* Schibsted e Instrument por extenso, além das variáveis acima: o @nuxt/fonts
   só detecta a família num `font-family` literal. Via `var()` ele não gera o
   @font-face e a página cai na fonte de sistema, sem erro nenhum.

   A Figtree é a exceção, de propósito: o tema "Moderno" já a declara no
   main.css, e o @font-face dela vem no entry.css que toda página baixa.
   Escrita aqui por extenso, o módulo repetia as 5 regras inline no HTML da
   raiz, na frente do conteúdo. Por isso vai por `var(--body)`, com a
   substituta de métricas ajustadas escrita à mão, como no main.css. Se o
   "Moderno" deixar de usar a Figtree, a landing perde a fonte em silêncio —
   `pnpm test:css-inline` confere que a raiz ainda recebe a Figtree. */
.lp { font-family: var(--body); }
.lp :where(h1, h2, h3, h4, .logo) { font-family: "Schibsted Grotesk", system-ui, sans-serif; }
/* Só itálico: o nuxt.config carrega a Instrument Serif apenas em itálico, e
   um `font-style: normal` aqui faria o navegador inventar a versão reta. */
em.s { font-family: "Instrument Serif", Georgia, serif; font-style: italic; font-weight: 400; letter-spacing: -0.01em; }
.lp img { display: block; max-width: 100%; height: auto; }
.lp :where(h1, h2, h3, h4) {
  font-family: var(--display);
  margin: 0;
  letter-spacing: -0.025em;
  line-height: 1.05;
  text-wrap: balance;
}
.lp p { margin: 0; text-wrap: pretty; }
.lp a { color: inherit; }
.lp :where(a, button, summary):focus-visible { outline: 3px solid var(--ink); outline-offset: 3px; border-radius: 6px; }
/* Ipê só no fundo escuro: sobre o papel ele dá ~1,9:1 e o foco some. */
.lp :where(.noite, .final, .trialbar) :where(a, button, summary):focus-visible,
.lp .trialbar:focus-visible { outline-color: var(--ipe); }
.lp-wrap { max-width: 1220px; margin: 0 auto; }

.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 50px; padding: 0 21px; border-radius: 99px; border: 0;
  font: 600 16px/1 var(--body); text-decoration: none; white-space: nowrap; cursor: pointer;
  transition: background-color 0.21s ease, color 0.21s ease, transform 0.21s ease;
}
.btn :deep(svg), .btn > svg { width: 19px; height: 19px; flex: none; }
.btn.primary { background: var(--ipe); color: var(--ink); box-shadow: 0 8px 21px -10px rgba(217, 154, 0, 0.9); }
.btn.primary:hover { background: #ffc21a; }
.btn.outline { background: transparent; color: var(--ink); box-shadow: inset 0 0 0 1.5px var(--ink); }
.btn.outline:hover { background: var(--ink); color: var(--paper); }
.btn.dark { background: var(--ink); color: var(--paper); }
.btn.dark:hover { background: var(--ink-2); }
.btn.light { background: var(--paper); color: var(--ink); }
.btn.light:hover { background: #fff; }
.btn.sm { min-height: 42px; padding: 0 18px; font-size: 15px; }
@media (prefers-reduced-motion: no-preference) {
  .btn:hover { transform: translateY(-2px); }
  .btn:active { transform: scale(0.97); }
}

.lp-eyebrow { display: inline-flex; align-items: center; gap: 8px; font: 600 13px/1.3 var(--body); letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-2); }
.lp-eyebrow::before { content: ""; flex: none; width: 8px; height: 8px; background: var(--ipe); transform: rotate(45deg); }
.section { padding-block: 144px 0; scroll-margin-top: 55px; }
.head { display: grid; gap: 13px; max-width: 760px; margin-bottom: 55px; }
.head h2, .copy h2 { font-size: clamp(34px, 4vw, 55px); font-weight: 700; }
.lp h2.big { font-size: clamp(34px, 4.4vw, 68px); font-weight: 800; }
.head p { color: var(--ink-2); font-size: 18px; max-width: 58ch; }
.ctas { display: flex; gap: 13px; flex-wrap: wrap; }
.copy { display: grid; gap: 21px; justify-items: start; align-content: center; min-width: 0; }
.lp-lead { color: var(--ink-2); font-size: 18px; max-width: 34em; }

/* Seção escura de ponta a ponta dentro de um contêiner de 1220px: a margem
   negativa leva o fundo até a borda e o padding devolve o conteúdo à
   coluna. O `100vw` conta a barra de rolagem no desktop, e o excesso cai no
   `overflow-x: clip` do .lp. */
.bleed {
  margin-inline: calc(50% - 50vw);
  padding-inline: max(34px, calc(50vw - 610px));
}
.noite { background: var(--ink); color: var(--paper); margin-top: 144px; padding-block: 144px; }
.noite .head p, .noite .lp-lead { color: #c9ccd0; }
.noite .lp-eyebrow { color: var(--ipe); }
em.s.ipe { color: var(--ipe); }

/* ---------- faixa do teste ---------- */
/* `.lp` na frente: `.lp a { color: inherit }` ganharia de uma classe sozinha
   e o texto da faixa sumiria no fundo escuro. */
.lp .trialbar {
  display: flex; align-items: center; justify-content: center; gap: 13px; flex-wrap: wrap;
  background: var(--ink); color: #f2f1ec; text-decoration: none;
  margin-inline: -16px; padding: 10px 16px; font-size: 14.5px; line-height: 1.35; text-align: center;
}
.tb-tag { background: var(--ipe); color: var(--ink); font: 700 12.5px var(--body); letter-spacing: 0.04em; text-transform: uppercase; padding: 4px 10px; border-radius: 99px; white-space: nowrap; }
.tb-go { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; color: var(--ipe); white-space: nowrap; }
.tb-go svg { width: 16px; height: 16px; }
.trialbar:hover .tb-go { text-decoration: underline; text-underline-offset: 3px; }

/* ---------- barra de leitura ---------- */
.prog { position: fixed; top: 0; left: 0; right: 0; height: 3px; background: var(--ipe); z-index: 30; transform-origin: 0 50%; transform: scaleX(0); }

/* ---------- logo e menu ---------- */
.logo { display: inline-flex; align-items: center; gap: 8px; text-decoration: none; font: 800 24px/1 var(--display); letter-spacing: -0.045em; color: var(--ink); }
.logo svg { width: 26px; height: 26px; }
.nav { position: sticky; top: 0; z-index: 20; background: rgba(251, 251, 249, 0.86); backdrop-filter: saturate(1.4) blur(13px); border-bottom: 1px solid var(--stone-2); margin-inline: calc(50% - 50vw); padding-inline: max(16px, calc(50vw - 610px)); }
.nav-in { display: flex; align-items: center; gap: 34px; min-height: 68px; }
.nav-links { display: flex; gap: 21px; font: 500 15px var(--body); }
.nav-links a { text-decoration: none; color: var(--ink-2); }
.nav-links a:hover { color: var(--ink); }
.nav-cta { margin-left: auto; }

/* ---------- hero ---------- */
.hero { display: flex; flex-wrap: wrap; gap: 55px; align-items: center; padding-block: 89px 55px; }
.hero-copy { flex: 1.618 1 460px; display: grid; gap: 21px; justify-items: start; min-width: 0; }
.hero h1 { font-size: clamp(44px, 6.2vw, 89px); font-weight: 700; letter-spacing: -0.04em; line-height: 0.98; }
.hero h1 em.s { font-size: 1.06em; }
.hero .sub { font-size: 20px; color: var(--ink-2); max-width: 34em; }
.hero .ctas { padding-top: 8px; }
.micro { display: flex; flex-wrap: wrap; gap: 5px 21px; font-size: 14.5px; color: var(--ink-2); }
.micro span { display: inline-flex; align-items: center; gap: 6px; }
.micro svg { width: 16px; height: 16px; color: var(--ink); }
.hero-media { flex: 1 1 320px; position: relative; min-width: 0; }
.hero-frame { position: relative; aspect-ratio: 89 / 144; border-radius: var(--r-md); overflow: hidden; box-shadow: var(--shadow-hi); }
.lp .hero-frame img { width: 100%; height: 100%; object-fit: cover; object-position: 38% 50%; }
.hero-frame svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.float { position: absolute; display: grid; gap: 2px; padding: 13px 16px; border-radius: var(--r-sm); font-size: 13.5px; line-height: 1.4; }
.float b { font: 700 14px var(--body); }
.f-lead { left: -34px; top: 13%; max-width: 233px; background: #fff; box-shadow: 0 13px 34px -13px rgba(22, 24, 27, 0.35); }
.f-lead span { color: var(--ink-2); }
.f-google { right: -21px; bottom: 21%; max-width: 220px; background: var(--ink); color: var(--paper); }
.f-google span { color: #c9ccd0; }

/* ---------- aparelhos ---------- */
.phone { background: #0e0f11; border-radius: 30px; padding: 8px; box-shadow: var(--shadow-hi); }
.lp .phone img { border-radius: 22px; width: 100%; aspect-ratio: 1 / 2; object-fit: cover; object-position: top; }
.tela-pc { background: var(--night); border-radius: var(--r-sm) var(--r-sm) 5px 5px; padding: 13px 13px 21px; box-shadow: var(--shadow-hi); }
.lp .tela-pc img { border-radius: 5px; width: 100%; }

/* ---------- faixa do incluso ---------- */
.band { display: grid; grid-template-columns: repeat(4, 1fr); border-block: 1px solid var(--line); }
.band > div { padding: 34px 21px; display: grid; gap: 5px; align-content: start; }
.band > div:first-child { padding-left: 0; }
.band > div + div { border-left: 1px solid var(--line); }
.band i { font: normal 700 13px var(--body); color: var(--ipe-ink); letter-spacing: 0.08em; }
.band b { font: 700 18px var(--display); letter-spacing: -0.01em; }
.band span { color: var(--ink-2); font-size: 15.5px; line-height: 1.45; }

/* ---------- o que o cliente vê ---------- */
/* Texto preso à esquerda enquanto os prints passam: a frase fica na tela o
   tempo que a pessoa leva olhando as imagens, sem precisar voltar. */
.vitrine { display: flex; flex-wrap: wrap; gap: 55px; align-items: flex-start; }
.vitrine .head { flex: 1 1 320px; margin: 0; min-width: 0; }
.head.sticky { position: sticky; top: 110px; }
.vitrine-media { flex: 1.618 1 460px; display: grid; gap: 34px; min-width: 0; }
.vitrine-media .tela-pc { position: relative; }
.vitrine-media .phone { position: absolute; right: -13px; bottom: -89px; width: 26%; min-width: 110px; padding: 6px; border-radius: 26px; }
.lp .vitrine-media .phone img { border-radius: 20px; }
.notes { display: grid; gap: 13px; padding-top: 89px; max-width: 70%; }
.notes div { padding: 21px 24px; border-radius: var(--r-sm); background: var(--stone); display: grid; gap: 3px; }
.notes i, .papeis i { font: normal 700 12px var(--body); letter-spacing: 0.1em; color: var(--ipe-ink); }
.notes b { font: 700 18px var(--display); letter-spacing: -0.01em; }
.notes span { color: var(--ink-2); font-size: 15.5px; }

/* ---------- um dia ---------- */
.lp .dia { margin-top: 144px; padding-inline: 0; }
.dstage { position: relative; padding: 89px 34px; background: var(--ipe-soft); color: var(--ink); }
.ceu { position: relative; height: 340px; overflow: hidden; }
.ceu-t { position: absolute; top: 34px; left: 34px; font-size: 13px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
.moon { position: absolute; top: 55px; right: 13%; width: 55px; height: 55px; border-radius: 50%; box-shadow: -13px 8px 0 0 var(--paper); opacity: 0; }
.arco { position: absolute; left: 50%; bottom: 0; width: 0; height: 0; }
.arco-linha { position: absolute; left: -260px; bottom: 0; width: 520px; height: 260px; box-sizing: border-box; border: 1.5px dashed currentColor; border-bottom: 0; border-radius: 260px 260px 0 0; opacity: 0.3; }
.sunarm { position: absolute; left: 0; bottom: 0; width: 0; height: 0; }
.sol { position: absolute; left: -34px; top: -294px; width: 68px; height: 68px; border-radius: 50%; background: var(--ipe); box-shadow: 0 0 0 13px rgba(244, 180, 0, 0.25), 0 0 55px 13px rgba(244, 180, 0, 0.45); }
.skyline { position: absolute; left: 0; right: 0; bottom: 0; width: 100%; height: 130px; }
.moms { list-style: none; padding: 0; display: grid; gap: 34px; max-width: 760px; margin: 34px auto 0; text-align: center; }
.mom { display: grid; gap: 8px; justify-items: center; align-content: start; }
.mom .hora { font-size: 55px; line-height: 1; }
.mom h3 { font-size: clamp(26px, 3vw, 40px); font-weight: 800; max-width: 18em; }
.mom p { opacity: 0.78; max-width: 32em; }

/* ---------- descrição por IA ---------- */
.split { display: flex; flex-wrap: wrap; gap: 55px; align-items: center; }
.split > * { flex: 1 1 400px; }
.split > .copy { flex-grow: 1.618; }
.ai-card { background: var(--night); color: #eceae4; border-radius: var(--r-lg); padding: 34px; display: grid; gap: 21px; box-shadow: var(--shadow-hi); }
.ai-top { display: flex; justify-content: space-between; align-items: center; gap: 13px; flex-wrap: wrap; }
.ai-title { display: inline-flex; align-items: center; gap: 8px; font: 700 17px var(--display); color: #fff; }
.ai-title svg { width: 20px; height: 20px; color: var(--ipe); }
.ai-quota { font-size: 13px; color: #a9adb1; background: #2a2e33; padding: 5px 10px; border-radius: 99px; font-variant-numeric: tabular-nums; }
.ai-field { display: grid; gap: 8px; }
.ai-label { font-size: 13px; font-weight: 600; color: #a9adb1; }
.ai-input { background: #26292e; border: 1px solid #3a3f45; border-radius: var(--r-sm); padding: 13px; font-size: 15px; }
.ai-tone-line { font-size: 14px; color: #a9adb1; }
.ai-tone-line b { color: #fff; }
.ai-out-t { font-size: 12.5px; font-weight: 700; color: var(--muted); }
.ai-out { background: #fff; color: var(--ink); border-radius: var(--r-md); padding: 21px; display: grid; gap: 13px; font-size: 15.5px; line-height: 1.6; }
.ai-actions { display: flex; align-items: center; gap: 21px; }
.ai-undo { font-size: 14.5px; font-weight: 600; color: var(--muted); text-decoration: underline; text-underline-offset: 3px; }
.ai-note { font-size: 14.5px; color: var(--muted); }
.checks { list-style: none; margin: 0; padding: 0; display: grid; gap: 13px; }
.checks li { display: grid; grid-template-columns: 26px 1fr; gap: 13px; align-items: start; }
.checks svg { width: 22px; height: 22px; margin-top: 3px; }
.checks b { display: block; font-weight: 700; }
.checks span { color: var(--ink-2); font-size: 16px; }

/* ---------- recursos ---------- */
.bento { display: grid; grid-template-columns: repeat(4, 1fr); gap: 13px; }
.feat { padding: 24px; border-radius: var(--r-md); background: var(--stone); display: grid; gap: 5px; align-content: start; }
.feat b { font: 700 17.5px var(--display); letter-spacing: -0.01em; }
.feat span { color: var(--ink-2); font-size: 15px; line-height: 1.5; }
/* O último ocupa a fileira inteira: são 11 cartões mais o grande, e sem isto
   sobraria um sozinho no fim da grade. */
.feat:last-child { grid-column: 1 / -1; background: var(--ipe-soft); }
.feat-hi { grid-row: span 2; padding: 34px; background: var(--ink); color: var(--paper); display: flex; flex-direction: column; justify-content: space-between; gap: 34px; min-height: 377px; }
.feat-hi > div { display: grid; gap: 8px; }
.feat-hi b { font-size: 26px; letter-spacing: -0.02em; line-height: 1.15; }
.feat-hi span { color: #c9ccd0; }
.bento-spiral { width: 100%; opacity: 0.9; }

/* ---------- gestão ---------- */
.gestao-stage { position: relative; margin-bottom: 89px; }
.gestao-stage .tela-pc { width: 80%; background: #2a2e33; padding: 13px; border-radius: var(--r-sm); box-shadow: 0 55px 89px -34px rgba(0, 0, 0, 0.8); }
.gestao-stage .phone { position: absolute; right: 0; top: 13%; width: 23%; min-width: 130px; background: #2a2e33; }
.telas { display: grid; grid-template-columns: repeat(3, 1fr); gap: 34px; }
.tela { margin: 0; display: grid; gap: 13px; align-content: start; }
.janela { background: #fff; border: 1px solid var(--line); border-radius: var(--r-md); overflow: hidden; box-shadow: var(--shadow); }
.noite .janela { border-color: #34383d; }
.tela figcaption { display: grid; gap: 3px; }
.tela b { font: 700 17.5px var(--display); letter-spacing: -0.01em; }
.tela span { color: var(--ink-2); font-size: 15px; line-height: 1.5; }
.noite .tela span { color: #c9ccd0; }
.papeis-t { margin: 89px 0 21px; font-size: 21px; font-weight: 700; letter-spacing: -0.01em; max-width: 40ch; }
.papeis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px; background: var(--ink-2); border-radius: var(--r-sm); overflow: hidden; }
.papeis div { background: var(--night); padding: 34px; display: grid; gap: 8px; align-content: start; }
.papeis i { color: var(--ipe); }
.papeis span { color: var(--line); }
.lp .fine { margin-top: 34px; text-align: center; color: var(--muted); font-size: 15px; }
.fine a { color: var(--ink); font-weight: 600; }
.noite .fine { color: #a3a8ad; }
.noite .fine a { color: var(--ipe); }

/* ---------- vistoria ---------- */
.vistoria { display: flex; flex-wrap: wrap; gap: 55px; align-items: center; }
.vistoria-media { flex: 1 1 320px; display: flex; justify-content: center; min-width: 0; }
.vistoria-media .phone { width: 61.8%; max-width: 300px; transform: rotate(-5deg); }
.vistoria .copy { flex: 1.618 1 460px; }
.etapas { list-style: none; margin: 0; padding: 13px 0 0; display: grid; gap: 21px; width: 100%; }
.etapas li { display: grid; gap: 8px; }
.etapas li > div { display: grid; grid-template-columns: 89px 1fr; gap: 13px; align-items: baseline; }
.etapas span { color: var(--ink-2); font-size: 15px; }
.etapas li > i { display: block; height: 5px; background: var(--stone-2); border-radius: 3px; }
.fill { display: block; height: 100%; background: var(--ink); border-radius: 3px; transform-origin: 0 50%; }
.fill.ipe { background: var(--ipe); }
.telas-3 { margin-top: 89px; }

/* ---------- plantas (layouts) ---------- */
.plantas { display: grid; grid-template-columns: repeat(3, 1fr); gap: 13px; }
.planta-btn { display: flex; align-items: center; gap: 21px; min-width: 0; padding: 21px; border: 0; border-radius: var(--r-md); background: var(--stone); box-shadow: inset 0 0 0 1px transparent; cursor: pointer; text-align: left; font: 15px/1.45 var(--body); color: var(--ink); transition: background-color 0.21s ease, box-shadow 0.21s ease; }
.planta-btn:hover { background: var(--stone-2); }
.planta-btn[aria-pressed="true"] { background: #fff; box-shadow: inset 0 0 0 2px var(--ink); }
.planta-btn svg { flex: none; width: 89px; height: 55px; fill: #c4c1b8; }
.planta-btn .ac { fill: var(--muted); }
.planta-btn[aria-pressed="true"] .ac { fill: var(--ipe); }
.planta-btn > span { display: grid; gap: 3px; min-width: 0; }
.planta-btn b { font: 700 18px var(--display); letter-spacing: -0.01em; }
.planta-btn small { font-size: 14.5px; color: var(--ink-2); }
.planta-preview { margin: 34px 0 0; display: grid; gap: 34px; }
.planta-telas { position: relative; padding-bottom: 34px; }
.planta-telas .tela-pc { width: 89%; }
/* Proporção reservada no CSS: a troca monta um <img> novo, e sem ela a página
   daria um pulo até o print seguinte chegar. */
.lp .planta-telas .tela-pc img { aspect-ratio: 1400 / 875; object-fit: cover; object-position: top; }
.planta-telas .phone { position: absolute; right: 0; bottom: 0; width: 21%; min-width: 110px; padding: 6px; border-radius: 26px; }
.lp .planta-telas .phone img { border-radius: 20px; }
.planta-preview figcaption { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 13px 21px; color: var(--ink-2); }
.planta-preview figcaption b { color: var(--ink); }

/* ---------- fachadas ---------- */
.fachada { display: flex; flex-wrap: wrap; gap: 55px; align-items: center; }
.fachada .copy { flex: 1.618 1 440px; }
.casas { display: flex; gap: 34px; align-items: flex-end; padding-top: 21px; border-bottom: 2px solid var(--ink); }
.casa-btn { background: none; border: 0; padding: 0; cursor: pointer; display: grid; justify-items: center; gap: 8px; font: 600 15px var(--body); color: var(--ink); }
.casa-btn span { padding-bottom: 8px; }
.casa-btn[aria-pressed="true"] span { text-decoration: underline; text-decoration-color: var(--ipe); text-decoration-thickness: 3px; text-underline-offset: 5px; }
.casa-btn svg { transition: width 0.34s ease, height 0.34s ease; }
.fachada-preview { flex: 1 1 280px; margin: 0; display: grid; justify-items: center; gap: 13px; }
.fachada-preview .phone { width: min(300px, 100%); }
.fachada-preview figcaption { display: flex; align-items: center; gap: 8px; font-size: 15px; color: var(--ink-2); }
.fachada-preview figcaption b { color: var(--ink); }
.chips { display: flex; gap: 5px; }
.chips i { width: 18px; height: 18px; border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.1); }

/* ---------- como funciona ---------- */
.caminho { display: block; width: 100%; height: 55px; margin: -21px 0 21px; }
.steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 34px; }
.step { display: grid; gap: 8px; align-content: start; }
.step .n { font-size: 89px; line-height: 1; color: var(--ipe-ink); }
.step h3 { font-size: 24px; font-weight: 700; }
.step p { color: var(--ink-2); }
.step small { font-size: 13.5px; color: var(--muted); font-weight: 600; }

/* ---------- planos ---------- */
.chave-head { display: flex; flex-wrap: wrap; gap: 55px; align-items: center; margin-bottom: 89px; }
.chave-arte { flex: 1 1 300px; display: grid; place-items: center; min-height: 200px; }
.chave-arte svg { width: 100%; max-width: 420px; overflow: visible; }
.keyturn { transform-box: fill-box; transform-origin: 0% 50%; }
.chave-head .copy { flex: 1.618 1 440px; }
.term { display: inline-flex; gap: 5px; padding: 5px; background: #2a2e33; border-radius: 99px; }
.term button { border: 0; background: transparent; font: 600 15px var(--body); color: #c9ccd0; min-height: 44px; padding: 0 21px; border-radius: 99px; cursor: pointer; }
.term button.is-on { background: var(--ipe); color: var(--ink); }
/* Centro alinhado e não esticado: o Imobiliária, mais alto, sobra para cima e
   para baixo dos outros dois — é ele que a página quer que a pessoa leia. */
.plans { display: flex; flex-wrap: wrap; gap: 13px; align-items: center; }
.plan { flex: 1 1 220px; padding: 28px; border-radius: var(--r-lg); background: #2a2e33; display: flex; flex-direction: column; gap: 13px; position: relative; }
.plan.hi { flex: 1.3 1 280px; padding: 44px 28px; background: var(--ink); box-shadow: 0 0 0 2px var(--ipe), 0 0 55px -8px rgba(244, 180, 0, 0.55); }
.lp-badge { align-self: flex-start; background: var(--ipe); color: var(--ink); font: 700 12.5px var(--body); letter-spacing: 0.04em; text-transform: uppercase; padding: 4px 11px; border-radius: 99px; }
.plan h3 { font-size: 22px; font-weight: 700; }
.plan.hi h3 { font-size: 26px; }
/* `.plan` na frente: `.lp p` zera a margem e ganharia de uma classe sozinha. */
.plan .for { color: #c9ccd0; font-size: 15px; }
.lp-price { display: flex; align-items: baseline; gap: 5px; font-family: var(--display); }
/* 34px e sem quebra: o preço com centavos e o "/mês" precisam caber nos 220px úteis do
   cartão estreito; maior que isso, o "R$" ficava sozinho na linha de cima. */
.lp-price b { font-size: 34px; font-weight: 800; line-height: 1; letter-spacing: -0.04em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.plan.hi .lp-price b { font-size: 68px; letter-spacing: -0.05em; color: var(--ipe); }
.lp-price span { color: #c9ccd0; font: 500 16px var(--body); }
.plan .alt { font-size: 13.5px; color: #a3a8ad; }
.plan ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; font-size: 15px; color: var(--stone-2); }
.plan.hi ul { color: var(--paper); }
.plan li { display: grid; grid-template-columns: 18px 1fr; gap: 8px; }
.plan li svg { width: 16px; height: 16px; margin-top: 4px; color: var(--ipe); }
.plan .btn { width: 100%; margin-top: 8px; }
/* `.lp` na frente: `.lp p` zera a margem e ganharia de uma classe sozinha. */
.lp .plans-note { margin-top: 21px; color: #c9ccd0; font-size: 14.5px; max-width: 72ch; }

/* ---------- dúvidas ---------- */
.faq { display: flex; flex-wrap: wrap; gap: 55px; align-items: flex-start; }
.faq .head { flex: 1 1 300px; margin: 0; }
.faq-list { flex: 1.618 1 460px; min-width: 0; border-top: 1px solid var(--line); }
.faq details { border-bottom: 1px solid var(--line); }
.faq summary { list-style: none; cursor: pointer; display: flex; justify-content: space-between; gap: 21px; padding: 21px 0; font: 600 18px/1.35 var(--display); letter-spacing: -0.01em; }
.faq summary::-webkit-details-marker { display: none; }
.faq summary svg { width: 21px; height: 21px; flex: none; transition: transform 0.21s ease; }
.faq details[open] summary svg { transform: rotate(45deg); }
.faq details p { padding: 0 34px 21px 0; color: var(--ink-2); font-size: 16.5px; }

/* ---------- CTA final ---------- */
.final { position: relative; border-radius: var(--r-lg); overflow: hidden; min-height: 520px; display: flex; align-items: flex-end; color: #fff; margin-top: 144px; }
.lp .final img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 45%; }
.final::before { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, rgba(22, 24, 27, 0.9) 38.2%, rgba(22, 24, 27, 0.2)); z-index: 1; }
.final-in { position: relative; z-index: 2; padding: 55px; display: grid; gap: 21px; justify-items: start; max-width: 680px; }
.final h2 { font-size: clamp(34px, 4.4vw, 55px); font-weight: 700; color: #fff; }
.final p { color: var(--line); font-size: 18px; max-width: 46ch; }
.final .btn.outline { color: #fff; box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.7); }
.final .btn.outline:hover { background: #fff; color: var(--ink); }

/* ---------- rodapé ---------- */
.foot { display: grid; grid-template-columns: 1.618fr repeat(3, 1fr); gap: 34px; padding-block: 89px 34px; border-bottom: 1px solid var(--line); }
.foot p { color: var(--ink-2); font-size: 15px; margin-top: 13px; max-width: 34ch; }
.foot h4 { font: 700 14px var(--body); letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); margin-bottom: 13px; }
.foot ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; font-size: 15.5px; }
.foot a { text-decoration: none; color: var(--ink-2); }
.foot a:hover { color: var(--ink); }
.legal { display: flex; justify-content: space-between; gap: 13px; flex-wrap: wrap; padding-block: 21px 55px; color: var(--muted); font-size: 13.5px; }

/* ============================================================
   Movimento.
   Tudo preso à rolagem por CSS (animation-timeline), sem JS: o navegador
   anima fora da thread principal e a página não baixa biblioteca nenhuma. A
   alternativa (GSAP + ScrollTrigger, ou um IntersectionObserver por
   elemento) somava script na raiz para enfeite. Navegador sem suporte vê a
   página parada e completa, que é o mesmo que quem pede menos movimento vê.
   Faixas por "entry" e não por "cover": com "cover", o elemento só termina
   de animar quando já está saindo da tela, e quem para de rolar vê tudo
   pela metade.
   ============================================================ */
@keyframes rise { from { opacity: 0; transform: translateY(55px); } }
@keyframes draw { from { stroke-dashoffset: 1; } }
@keyframes grow { from { transform: scale(0.618); opacity: 0.4; } }
@keyframes par { from { transform: translateY(89px); } to { transform: translateY(-89px); } }
@keyframes fan { from { transform: rotate(0deg) translateY(89px); } }
@keyframes bar { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes bob { 50% { transform: translateY(-8px); } }
@keyframes lift { from { opacity: 0; transform: translateY(55px); } }
@keyframes turn { from { transform: translateX(-89px) rotate(-34deg); } }
@keyframes sky { 0% { background: #fff3cc; } 45% { background: #fbfbf9; } 72% { background: #f4b400; } 88%, 100% { background: #1c1f23; } }
@keyframes ink { 0%, 78% { color: #16181b; } 88%, 100% { color: #fbfbf9; } }
@keyframes sunarc { 0% { transform: rotate(-80deg); } 80% { transform: rotate(80deg); } 100% { transform: rotate(112deg); } }
@keyframes luz { 0%, 80% { fill: #3d4248; } 92%, 100% { fill: #f4b400; } }
@keyframes moon { 0%, 84% { opacity: 0; transform: translateY(21px); } 100% { opacity: 1; transform: none; } }
@keyframes mom { 0% { opacity: 0; transform: translateY(34px); } 25%, 75% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(-34px); } }
@keyframes mom0 { 0%, 75% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(-34px); } }
@keyframes momN { 0% { opacity: 0; transform: translateY(34px); } 25%, 100% { opacity: 1; transform: none; } }

/* Sem suporte, a barra de leitura não tem o que medir: some em vez de ficar
   parada em zero. */
@supports not (animation-timeline: scroll()) { .prog { display: none; } }

@media (prefers-reduced-motion: no-preference) {
  .hero-spiral { animation: draw 2.6s cubic-bezier(0.62, 0, 0.38, 1) both 0.3s; }
  .bob { animation: bob 5s ease-in-out infinite; }
  .bob2 { animation: bob 8s ease-in-out infinite; }
  .casa-btn { transition: transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1); }
  .casa-btn:hover { transform: translateY(-8px); }

  @supports (animation-timeline: view()) {
    .rv { animation: rise linear both; animation-timeline: view(); animation-range: entry 0% entry 80%; }
    /* Depois de .rv de propósito: o shorthand `animation` de uma regra
       posterior zeraria o animation-range destas. */
    .rv2 { animation-range: entry 8% entry 89%; }
    .rv3 { animation-range: entry 13% entry 95%; }
    .rv5 { animation-range: entry 21% entry 100%; }
    .spiral { animation: draw linear both; animation-timeline: view(); animation-range: entry 0% entry 100%; }
    .grow { animation: grow linear both; animation-timeline: view(); animation-range: entry 0% entry 100%; }
    .par { animation: par linear both; animation-timeline: view(); }
    .fan { animation: fan linear both; animation-timeline: view(); animation-range: entry 0% entry 100%; }
    .prog { animation: bar linear both; animation-timeline: scroll(root); }
    .fill { animation: bar linear both; animation-timeline: view(); animation-range: entry 34% entry 100%; }
    .lift { animation: lift linear both; animation-timeline: view(); animation-range: entry 0% entry 90%; }
    .chave { stroke-dasharray: 1; animation: draw linear both; animation-timeline: view(); animation-range: entry 0% entry 100%; }
    .keyturn { animation: turn linear both; animation-timeline: view(); animation-range: entry 10% entry 100%; }

    /* O palco do "Um dia": 2800px de rolagem para cinco momentos, ~560px
       cada, que é o que a pessoa rola lendo uma frase sem pressa. Só em
       janelas com 560px de altura ou mais: abaixo disso (celular deitado) o
       céu e a frase não cabem juntos na tela presa, e a lista parada lê
       melhor que um palco cortado. */
    @media (min-height: 560px) {
      .dia { height: 2800px; view-timeline: --dia; }
      .dstage {
        position: sticky; top: 0; height: min(100svh, 960px); padding: 0; overflow: hidden; box-sizing: border-box;
        animation: sky linear both, ink linear both;
        animation-timeline: --dia, --dia;
        animation-range: contain 0% contain 100%, contain 0% contain 100%;
      }
      .ceu { position: absolute; left: 0; right: 0; top: 0; bottom: 46%; height: auto; }
      /* O palco fica preso em top: 0, por baixo do menu fixo: o rótulo desce
         a altura dele para não sumir atrás. */
      .ceu-t { top: 89px; }
      .moms { position: absolute; left: 34px; right: 34px; top: 57%; bottom: 0; margin: 0 auto; display: block; }
      .mom { position: absolute; inset: 0; animation: mom linear both; animation-timeline: --dia; }
      .mom.m0 { animation-name: mom0; }
      .mom.mN { animation-name: momN; }
      .sunarm { animation: sunarc linear both; animation-timeline: --dia; animation-range: contain 0% contain 100%; }
      .luz { animation: luz linear both; animation-timeline: --dia; animation-range: contain 0% contain 100%; }
      .moon { animation: moon linear both; animation-timeline: --dia; animation-range: contain 0% contain 100%; }
    }
  }
}
/* Sem movimento, o sol fica no alto do arco em vez de escondido atrás do
   horizonte, onde o `transform` inicial o deixaria. */
@media (prefers-reduced-motion: reduce) { .sunarm { transform: none; } .prog { display: none; } }

/* ---------- responsivo ---------- */
@media (max-width: 1000px) {
  .nav-links { display: none; }
  .head.sticky { position: static; }
  .notes { max-width: none; }
  .telas, .papeis, .steps, .plantas { grid-template-columns: 1fr; }
  .bento { grid-template-columns: 1fr 1fr; }
  .foot { grid-template-columns: 1fr 1fr; }
  .section { padding-top: 89px; }
  .noite { margin-top: 89px; padding-block: 89px; }
  .final { margin-top: 89px; }
  .final-in { padding: 34px 21px; }
  .final::before { background: linear-gradient(0deg, rgba(22, 24, 27, 0.92) 10%, rgba(22, 24, 27, 0.45) 100%); }
}
@media (max-width: 760px) {
  .band { grid-template-columns: 1fr 1fr; }
  .band > div:nth-child(3) { padding-left: 0; border-left: 0; }
  .band > div:nth-child(n + 3) { border-top: 1px solid var(--line); }
  .hero { padding-top: 55px; }
  .hero-media { max-width: 420px; margin-inline: auto; }
  .f-lead { left: -8px; }
  .f-google { right: -8px; }
  .gestao-stage .tela-pc { width: 100%; }
  .gestao-stage .phone { position: relative; top: auto; width: 45%; margin: -55px 8px 0 auto; }
  .casas { gap: 21px; }
  .planta-telas .tela-pc { width: 100%; }
  .planta-telas { padding-bottom: 89px; }
  .bleed { padding-inline: 21px; }
  .dstage { padding-inline: 21px; }
  .moms { left: 21px; right: 21px; }
  .mom .hora { font-size: 44px; }
  /* Com "slice", 130px de altura no celular mostram só as três casas do
     meio, enormes; mais baixo, o recorte cabe umas oito, como no desktop. */
  .skyline { height: 55px; }
}
@media (max-width: 560px) {
  .nav-cta { font-size: 14px; padding: 0 13px; }
  .band, .foot, .bento { grid-template-columns: 1fr; }
  .band > div { padding: 21px 0 !important; border-left: 0 !important; }
  .band > div + div { border-top: 1px solid var(--line); }
  .float { max-width: 200px; font-size: 12.5px; }
  .etapas li > div { grid-template-columns: 1fr; gap: 2px; }
  .casa-btn svg { max-width: 72px; max-height: 72px; }
  .plan.hi .lp-price b { font-size: 56px; }
}
</style>
