<script setup lang="ts">
import { corSobre } from '~~/shared/utils/editorial-vitrine'
import { fundoDoCabecalho, logoPorFundo } from '~~/shared/utils/logo-por-fundo'

/**
 * Cabeçalho do layout Editorial.
 *
 * A cor é a que o cliente escolheu no painel (`headerStyle`: claro, cor da marca
 * ou escuro), a mesma da Vitrine. Este layout a ignorava e pintava tudo com a cor
 * da marca: quem tinha escolhido "claro", com logo escuro, via o logo sumir.
 *
 * Na home, os estilos de texto branco flutuam, transparentes, por cima da capa, e
 * ganham fundo ao rolar. O claro não: o logo dele é escuro e sumiria na foto, então
 * a barra fica sólida e a capa começa abaixo. Nas outras páginas é uma barra comum, sólida e `sticky`:
 * `fixed` ali exigiria compensar a altura em cada página (e em cada página que
 * o layout herda sem desenhar — quem somos, privacidade, quero vender), e um
 * `padding-top` esquecido esconde o título sob a barra.
 *
 * O estado "rolou" é lido no cliente, sem animação de rolagem nem timer: um
 * `scroll` passivo que só liga e desliga uma classe. No SSR a home nasce
 * transparente (a capa está logo abaixo), então não há troca na hidratação.
 *
 * Este componente também carrega o CSS-base do layout (`.ed-wrap`, `.ed-btn`,
 * `.ed-d`...), usado pelos outros componentes do Editorial. É o único que está
 * em toda página do layout; repetir o bloco nos cinco só incharia o HTML.
 * Todos os seletores levam `[data-layout="editorial"]`, então nada vaza para a
 * Vitrine, que também carrega este arquivo.
 *
 * As cores vêm de `--brand` e `--accent`, as variáveis que o tema do tenant já
 * injeta no SSR (`temaCss`). O mock chamava de `--brand-primary`/`--brand-accent`;
 * essas duas não existem no app, e criar um segundo par duplicaria a fonte da
 * cor da marca.
 */
const tenant = useTenant()
const route = useRoute()
const { whatsappLink } = useContact()

/** Só os estilos de texto branco leem sobre a foto da capa. */
const flutua = computed(() => route.path === '/' && tenant.value?.headerStyle !== 'claro')
const rolou = ref(false)
const aberto = ref(false)
const barra = ref<HTMLElement | null>(null)

function medirRolagem() {
  rolou.value = window.scrollY > 24
}
onMounted(() => {
  medirRolagem()
  window.addEventListener('scroll', medirRolagem, { passive: true })
})
onBeforeUnmount(() => window.removeEventListener('scroll', medirRolagem))

watch(() => route.fullPath, () => {
  aberto.value = false
})
onClickOutside(barra, () => {
  aberto.value = false
})
onKeyStroke('Escape', () => {
  aberto.value = false
})

/** Transparente só flutuando sobre a capa, no topo e com o menu fechado. */
const solido = computed(() => !flutua.value || rolou.value || aberto.value)

/** Transparente, o fundo é a sombra escura sobre a capa, seja qual for a cor da marca. */
const logo = computed(() => logoPorFundo(tenant.value, solido.value ? fundoDoCabecalho(tenant.value) : 'escuro'))

const itens = computed(() => {
  const t = tenant.value
  const lista = [
    { label: 'Comprar', to: '/imoveis/a-venda' },
    { label: 'Alugar', to: '/imoveis/para-alugar' },
  ]
  if (t?.aboutEnabled) lista.push({ label: 'Quem somos', to: '/quem-somos' })
  lista.push({ label: 'Anunciar', to: '/quero-vender' })
  if (t?.portalEnabled) lista.push({ label: 'Área do Cliente', to: '/area-cliente' })
  return lista
})

const estilo = computed(() => ({ '--ed-on-accent': corSobre(tenant.value?.brandAccent) }))
</script>

<template>
  <header class="ed-hd" :class="{ 'ed-hd--fixo': flutua, 'ed-hd--solido': solido }" :style="estilo">
    <div ref="barra" class="ed-hd-in ed-wrap">
      <NuxtLink class="ed-logo" to="/" :aria-label="`${tenant?.name || 'Imóveis'} — início`">
        <img v-if="logo" :src="logo" alt="" height="40" />
        <b v-else>{{ tenant?.name || 'Imóveis' }}</b>
      </NuxtLink>

      <!-- Sempre no DOM, como no cabeçalho da Vitrine: os links existem no HTML
           do SSR e valem como navegação interna mesmo com o menu fechado. -->
      <nav id="ed-menu" class="ed-nav" :class="{ aberto }" aria-label="Menu do site">
        <NuxtLink v-for="(i, n) in itens" :key="i.to" :to="i.to" :style="{ '--i': n }">{{ i.label }}</NuxtLink>
      </nav>

      <a
        v-if="tenant?.whatsapp"
        class="ed-btn ed-btn--accent ed-hd-cta"
        :href="whatsappLink()"
        target="_blank"
        rel="noopener"
        >WhatsApp</a
      >
      <button
        class="ed-burger"
        type="button"
        :aria-expanded="aberto"
        aria-controls="ed-menu"
        :aria-label="aberto ? 'Fechar menu' : 'Abrir menu'"
        @click="aberto = !aberto"
      >
        <span aria-hidden="true" />
        <span aria-hidden="true" />
      </button>
    </div>
  </header>
</template>

<style>
/* ---------- Base do layout Editorial (compartilhada) ---------- */
[data-layout='editorial'] {
  --ed-hh: 68px;
  --ed-paper: color-mix(in srgb, var(--brand) 3%, #f6f6f3);
  --ed-paper-2: color-mix(in srgb, var(--brand) 7%, #ecece7);
  --ed-ink: #1c1e1b;
  --ed-muted: #565a53;
  --ed-line: #d6d7d0;
  --ed-field: #6b6f66;
  --ed-wrap: 1280px;
  --ed-ease: cubic-bezier(0.16, 1, 0.3, 1);
}
[data-layout='editorial'] body {
  background: var(--ed-paper);
  color: var(--ed-ink);
}
/* `:where` como em `.ed-sec`, logo abaixo. Sem ele o `padding` daqui empatava com o
   da capa (`.ed-capa-in`), vencia pela ordem e o zerava: o subtítulo da home
   ficava escondido atrás da busca. */
:where([data-layout='editorial']) .ed-wrap {
  max-width: var(--ed-wrap);
  margin: 0 auto;
  padding: 0 20px;
}
@media (min-width: 900px) {
  :where([data-layout='editorial']) .ed-wrap {
    padding: 0 40px;
  }
}
/* `:where` zera a especificidade do prefixo: o CSS com escopo de cada componente
   (um nível acima) sempre vence, sem depender da ordem em que os blocos chegam. */
:where([data-layout='editorial']) .ed-sec {
  padding: clamp(64px, 9vw, 128px) 0;
}
/* Título editorial: a fonte vem do tema (`--font-display`), não de uma fonte de terceiro. */
[data-layout='editorial'] .ed-d {
  font-family: var(--font-display);
  font-weight: 500;
  line-height: 1.04;
  letter-spacing: -0.01em;
}
[data-layout='editorial'] :where(h2.ed-d) {
  font-size: clamp(32px, 4.4vw, 56px);
}
[data-layout='editorial'] .ed-lead {
  color: var(--ed-muted);
  max-width: 56ch;
  margin-top: 14px;
}
/* Botões retos: coerente com a grade reta, em qualquer tema. */
[data-layout='editorial'] .ed-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 48px;
  padding: 0 26px;
  border: 1px solid transparent;
  border-radius: 0;
  font: 600 15px/1 var(--font-body);
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 0.2s,
    background-size 0.35s var(--ed-ease),
    border-color 0.2s,
    color 0.2s,
    filter 0.2s,
    scale 0.1s;
}
[data-layout='editorial'] .ed-btn:active {
  scale: 0.98;
}
[data-layout='editorial'] .ed-btn--accent {
  background: var(--accent);
  color: var(--ed-on-accent, #fff);
}
/* A cor preenche da esquerda para a direita. É `background-size`, e não um
   pseudo-elemento por trás do texto: não pede `z-index` nem `overflow`. */
[data-layout='editorial'] .ed-btn--dark {
  border-color: var(--ed-ink);
  color: var(--ed-ink);
  background: linear-gradient(var(--ed-ink), var(--ed-ink)) 0 0 / 0 100% no-repeat;
}
/* Seta em máscara, e não o caractere "→": texto em `content` é lido em voz alta
   por alguns leitores de tela, e a máscara herda a cor do botão. O `-webkit-` não é
   enfeite: Chrome e Samsung Internet só aceitam `mask` puro desde o fim de 2023, e
   antes disso a seta virava um bloco cheio. */
[data-layout='editorial'] .ed-seta::after {
  content: '';
  flex: none;
  display: inline-block;
  width: 16px;
  height: 12px;
  margin-left: 10px;
  background: currentColor;
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 12' fill='none' stroke='%23000' stroke-width='1.6'%3E%3Cpath d='M0 6h14M9.5 1.2 14.3 6l-4.8 4.8'/%3E%3C/svg%3E") center / contain no-repeat;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 12' fill='none' stroke='%23000' stroke-width='1.6'%3E%3Cpath d='M0 6h14M9.5 1.2 14.3 6l-4.8 4.8'/%3E%3C/svg%3E") center / contain no-repeat;
  transition: translate 0.3s var(--ed-ease);
}
/* Dois traços no mesmo lugar: um claro, sempre visível (sem ele o link pareceria
   texto), e um forte que se desenha por cima. */
[data-layout='editorial'] .ed-lnk {
  font-weight: 600;
  text-decoration: none;
  padding-bottom: 4px;
  background:
    linear-gradient(currentColor, currentColor) 0 100% / 0 2px no-repeat,
    linear-gradient(
        color-mix(in srgb, currentColor 45%, transparent),
        color-mix(in srgb, currentColor 45%, transparent)
      )
      0 100% / 100% 1px no-repeat;
  transition: background-size 0.35s var(--ed-ease);
}
/* Só com mouse de verdade: no toque o `:hover` fica preso no último botão tocado. */
@media (hover: hover) {
  [data-layout='editorial'] .ed-btn--accent:hover {
    filter: brightness(1.07);
  }
  [data-layout='editorial'] .ed-btn--dark:hover {
    background-size: 100% 100%;
    color: #fff;
  }
  [data-layout='editorial'] .ed-seta:hover::after {
    translate: 4px 0;
  }
  [data-layout='editorial'] .ed-lnk:hover {
    background-size:
      100% 2px,
      100% 1px;
  }
}

/* ---------- Alternador (Comprar | Alugar) ---------- */
/* Serve a duas marcações: rádios (busca da home, filtro do bairro) e links (venda
   e locação são páginas diferentes). O fundo é um só e desliza; pintar cada opção
   faria a cor sumir de um lado e nascer do outro. */
[data-layout='editorial'] .ed-seg {
  position: relative;
  /* Grade, e não flex: as duas metades ficam iguais à MAIOR. Com flex, a largura
     vinha da média das duas e "Comprar" encostava na borda. */
  display: grid;
  grid-template-columns: 1fr 1fr;
  border: 1px solid var(--ed-ink);
  background: #fff;
}
[data-layout='editorial'] .ed-seg::before {
  content: '';
  position: absolute;
  inset: 0 50% 0 0;
  background: var(--brand);
  transition: translate 0.35s var(--ed-ease);
}
[data-layout='editorial'] .ed-seg:has(> :last-child > input:checked, > a:last-child[aria-current])::before {
  translate: 100% 0;
}
[data-layout='editorial'] .ed-seg label {
  position: relative;
}
[data-layout='editorial'] .ed-seg input {
  position: absolute;
  opacity: 0;
}
[data-layout='editorial'] .ed-seg :is(label > span, a) {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 46px;
  padding: 0 22px;
  color: var(--ed-ink);
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: color 0.2s;
}
[data-layout='editorial'] .ed-seg :is(input:checked + span, a[aria-current]) {
  color: #fff;
}
/* Sem `:has()` (Firefox até a versão 120) o fundo não sabe para onde deslizar, e
   "Alugar" marcado ficava branco no branco. Ali cada opção pinta o próprio fundo. */
@supports not selector(:has(a)) {
  [data-layout='editorial'] .ed-seg::before {
    content: none;
  }
  [data-layout='editorial'] .ed-seg :is(input:checked + span, a[aria-current]) {
    background: var(--brand);
  }
}
[data-layout='editorial'] .ed-seg input:focus-visible + span {
  outline: 3px solid var(--ed-ink);
  outline-offset: 2px;
}

/* ---------- Campos ---------- */
/* Seta própria: a do sistema muda de forma, cor e margem em cada navegador. */
[data-layout='editorial'] :is(.ed-campo, .ed-at-campo, .ed-f) select {
  appearance: none;
  padding-right: 28px;
  text-overflow: ellipsis;
  color: var(--ed-ink);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8' fill='none' stroke='%231c1e1b' stroke-width='1.6'%3E%3Cpath d='m1 1.5 5 5 5-5'/%3E%3C/svg%3E");
  background-position: right 10px center;
  background-size: 11px 8px;
  background-repeat: no-repeat;
}
[data-layout='editorial'] :is(.ed-campo, .ed-at-campo, .ed-f) :is(select, input) {
  transition:
    border-color 0.2s,
    box-shadow 0.2s;
}
[data-layout='editorial'] :is(.ed-campo, .ed-at-campo, .ed-f) :is(select, input):focus {
  border-color: var(--brand);
}
@media (hover: hover) {
  [data-layout='editorial'] :is(.ed-campo, .ed-at-campo, .ed-f) :is(select, input):hover {
    border-color: var(--ed-ink);
  }
}
/* ---------- Formulário de contato e tela cheia ---------- */
/* `LeadForm` e a tela cheia da galeria são de todos os layouts. Aqui só ganham a
   cara deste: cantos retos, campos de 48px e botão como os outros. */
[data-layout='editorial'] :is(.lead, .lightbox) {
  --r-sm: 0px;
  --r-md: 0px;
  --r-pill: 0px;
}
[data-layout='editorial'] .lead .lead-title {
  font-size: 22px;
  font-weight: 500;
  line-height: 1.2;
}
[data-layout='editorial'] .lead :is(.admin-input, .admin-textarea) {
  min-height: 48px;
  border-width: 1px;
  border-color: var(--ed-field);
  transition:
    border-color 0.2s,
    box-shadow 0.2s;
}
[data-layout='editorial'] .lead .admin-input[aria-invalid] {
  border-width: 2px;
  border-color: #b91c1c;
}
[data-layout='editorial'] .lead :is(.admin-input, .admin-textarea):focus {
  border-color: var(--brand);
}
[data-layout='editorial'] .lead .admin-btn {
  min-height: 48px;
  font-size: 15px;
  transition:
    background-color 0.2s,
    background-size 0.35s var(--ed-ease),
    color 0.2s,
    scale 0.1s;
}
[data-layout='editorial'] .lead .admin-btn:active {
  scale: 0.98;
}
[data-layout='editorial'] .lead .admin-btn.ghost {
  border: 1px solid var(--ed-ink);
  color: var(--ed-ink);
  background: linear-gradient(var(--ed-ink), var(--ed-ink)) 0 0 / 0 100% no-repeat;
}
@media (hover: hover) {
  [data-layout='editorial'] .lead .admin-btn.ghost:hover {
    background-size: 100% 100%;
    color: #fff;
  }
}
/* Confirmação do envio: o quadro assenta e o "certo" se desenha da esquerda para a
   direita. O texto nasce visível, porque é ele que diz que deu certo. */
@keyframes ed-ok-quadro {
  from {
    scale: 0.6;
  }
}
@keyframes ed-ok-traco {
  from {
    clip-path: inset(0 100% 0 0);
  }
}
[data-layout='editorial'] .lead .lead-ok {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 52px;
  margin: 8px 0;
  padding-left: 68px;
  color: var(--ed-ink);
  font-size: 17px;
}
[data-layout='editorial'] .lead .lead-ok::before,
[data-layout='editorial'] .lead .lead-ok::after {
  content: '';
  position: absolute;
  left: 0;
  top: calc(50% - 26px);
  width: 52px;
  height: 52px;
}
[data-layout='editorial'] .lead .lead-ok::before {
  background: var(--brand);
  animation: ed-ok-quadro 0.4s var(--ed-ease);
}
[data-layout='editorial'] .lead .lead-ok::after {
  background: #fff;
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2'%3E%3Cpath d='m5 12.5 4.7 4.7L19 7.5'/%3E%3C/svg%3E") center / 30px no-repeat;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2'%3E%3Cpath d='m5 12.5 4.7 4.7L19 7.5'/%3E%3C/svg%3E") center / 30px no-repeat;
  animation: ed-ok-traco 0.45s ease-out 0.2s backwards;
}
/* Foco visível em qualquer fundo: contorno claro sobre superfície escura. */
[data-layout='editorial'] :is(.ed-capa, .ed-escuro) :focus-visible {
  outline: 3px solid #fff;
  outline-offset: 3px;
}
[data-layout='editorial'] .ed-hd :focus-visible {
  outline: 3px solid var(--hd-fg);
  outline-offset: 3px;
}
/* `:where` no prefixo (especificidade 0,1,0): `position: relative` é só o
   padrão do contêiner de foto. Com 0,2,0 ele empatava com o
   `.ed-capa-foto { position: absolute }` da capa e, vindo depois, vencia: o
   contêiner ficava com altura 0 e a foto da capa sumia. */
:where([data-layout='editorial']) .ed-ph {
  position: relative;
  overflow: hidden;
  background: linear-gradient(135deg, var(--brand), color-mix(in srgb, var(--brand) 55%, var(--accent)));
}
[data-layout='editorial'] .ed-ph img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
/* `*` não alcança pseudo-elemento: o véu do cabeçalho seguia animando. */
@media (prefers-reduced-motion: reduce) {
  [data-layout='editorial'] *,
  [data-layout='editorial'] *::before,
  [data-layout='editorial'] *::after {
    animation: none !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
}

/* ---------- Cabeçalho ---------- */
.ed-hd {
  --hd-bg: var(--ed-paper);
  --hd-fg: var(--ed-ink);
  --hd-line: var(--ed-line);
  z-index: 50;
  height: var(--ed-hh, 68px);
  color: var(--hd-fg);
  background: transparent;
  position: sticky;
  top: 0;
  transition:
    background-color 0.25s,
    box-shadow 0.25s;
}
[data-cabecalho='marca'] .ed-hd {
  --hd-bg: var(--brand);
  --hd-fg: #fff;
  --hd-line: rgba(255, 255, 255, 0.18);
}
[data-cabecalho='escuro'] .ed-hd {
  --hd-bg: var(--ed-ink);
  --hd-fg: #fff;
  --hd-line: rgba(255, 255, 255, 0.18);
}
/* Véu sob o cabeçalho transparente: logo e menu em branco precisam de
   contraste AA mesmo sobre uma foto de céu. Some quando a barra fica sólida.
   É pseudo-elemento, então não ocupa espaço e a altura da barra não muda. */
.ed-hd::before {
  content: '';
  position: absolute;
  inset: 0 0 -28px;
  z-index: -1;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(10, 14, 12, 0.55), rgba(10, 14, 12, 0));
  opacity: 0;
  transition: opacity 0.25s;
}
.ed-hd--fixo:not(.ed-hd--solido)::before {
  opacity: 1;
}
.ed-hd--fixo {
  position: fixed;
  inset: 0 0 auto 0;
}
/* O fundo só some quando há capa embaixo; fora da home a barra é sempre sólida. */
.ed-hd--solido {
  background: var(--hd-bg);
  box-shadow: 0 1px 0 var(--hd-line);
}
.ed-hd-in {
  height: 100%;
  display: flex;
  align-items: center;
  gap: 14px;
}
@media (min-width: 900px) {
  .ed-hd-in {
    gap: 36px;
  }
}
.ed-logo {
  margin-right: auto;
  display: flex;
  align-items: center;
  min-height: 44px;
  color: inherit;
  text-decoration: none;
}
.ed-logo b {
  font: 600 26px/1 var(--font-display);
  letter-spacing: -0.01em;
}
.ed-logo img {
  height: 40px;
  width: auto;
}
/* O logo sai como o cliente enviou. Combinar com a cor da barra é escolha dele, no
   painel. Descartados: chapa branca atrás do logo, que virava uma caixa solta
   sobre a foto, e inverter a cor por CSS, que estraga logo colorido. */
.ed-nav a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: inherit;
  text-decoration: none;
  font-size: 15px;
  font-weight: 500;
}
[data-layout='editorial'] .ed-hd-cta {
  min-height: 42px;
  padding: 0 20px;
}
/* Marca e destaque podem ser quase a mesma cor (dois azuis): sem o fio, o botão
   some na barra. */
[data-layout='editorial']:is([data-cabecalho='marca'], [data-cabecalho='escuro']) .ed-hd-cta {
  border-color: rgba(255, 255, 255, 0.6);
}
.ed-burger {
  width: 44px;
  height: 44px;
  border: 1px solid color-mix(in srgb, var(--hd-fg) 60%, transparent);
  border-radius: 0;
  background: transparent;
  display: grid;
  place-content: center;
  gap: 6px;
  cursor: pointer;
}
.ed-burger span {
  display: block;
  width: 20px;
  height: 2px;
  background: var(--hd-fg);
  transition:
    translate 0.22s var(--ed-ease),
    rotate 0.22s var(--ed-ease);
}
/* 4px é metade da distância entre os dois traços: eles se cruzam no centro. */
.ed-burger[aria-expanded='true'] span:first-child {
  translate: 0 4px;
  rotate: 45deg;
}
.ed-burger[aria-expanded='true'] span:last-child {
  translate: 0 -4px;
  rotate: -45deg;
}
/* Fechado, o menu do celular é `visibility: hidden`, e não `display: none`: sai do
   Tab e do leitor de tela do mesmo jeito, e consegue animar a saída. */
@media (max-width: 899.98px) {
  .ed-nav {
    position: absolute;
    top: var(--ed-hh, 68px);
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - var(--ed-hh, 68px));
    overflow-y: auto;
    padding: 8px 20px 24px;
    background: var(--hd-bg);
    border-bottom: 1px solid var(--hd-line);
    visibility: hidden;
    opacity: 0;
    translate: 0 -8px;
    transition:
      opacity 0.16s,
      translate 0.16s,
      visibility 0s 0.16s;
  }
  .ed-nav a {
    padding: 8px 0;
    border-bottom: 1px solid var(--hd-line);
    font-size: 18px;
    opacity: 0;
    translate: 0 8px;
  }
  .ed-nav a:last-child {
    border-bottom: 0;
  }
  .ed-nav a.router-link-exact-active {
    font-weight: 700;
  }
  .ed-nav.aberto {
    visibility: visible;
    opacity: 1;
    translate: none;
    transition:
      opacity 0.22s,
      translate 0.22s var(--ed-ease);
  }
  /* O atraso só existe na entrada: na saída o painel leva os itens junto. */
  .ed-nav.aberto a {
    opacity: 1;
    translate: none;
    transition:
      opacity 0.22s calc(var(--i) * 30ms),
      translate 0.3s var(--ed-ease) calc(var(--i) * 30ms);
  }
}
@media (min-width: 900px) {
  .ed-nav {
    display: flex;
    gap: 30px;
  }
  .ed-nav a {
    background: linear-gradient(currentColor, currentColor) 0 calc(100% - 9px) / 0 1px no-repeat;
    transition: background-size 0.35s var(--ed-ease);
  }
  .ed-nav a:is(:hover, .router-link-exact-active) {
    background-size: 100% 1px;
  }
  .ed-burger {
    display: none;
  }
}
</style>
