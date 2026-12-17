<script setup lang="ts">
import { corSobre } from '~~/shared/utils/editorial-vitrine'

/**
 * Cabeçalho do layout Editorial.
 *
 * Na home ele flutua, transparente, por cima da capa em tela cheia, e ganha
 * fundo ao rolar. Nas outras páginas é uma barra comum, sólida e `sticky`:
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

const naHome = computed(() => route.path === '/')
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

/** Transparente só na home, no topo e com o menu fechado. */
const solido = computed(() => !naHome.value || rolou.value || aberto.value)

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
  <header class="ed-hd" :class="{ 'ed-hd--fixo': naHome, 'ed-hd--solido': solido }" :style="estilo">
    <div ref="barra" class="ed-hd-in ed-wrap">
      <NuxtLink class="ed-logo" to="/" :aria-label="`${tenant?.name || 'Imóveis'} — início`">
        <img v-if="tenant?.logoUrl" :src="tenant.logoUrl" alt="" height="40" />
        <b v-else>{{ tenant?.name || 'Imóveis' }}</b>
      </NuxtLink>

      <!-- Sempre no DOM, como no cabeçalho da Vitrine: os links existem no HTML
           do SSR e valem como navegação interna mesmo com o menu fechado. -->
      <nav id="ed-menu" class="ed-nav" :class="{ aberto }" aria-label="Menu do site">
        <NuxtLink v-for="i in itens" :key="i.to" :to="i.to">{{ i.label }}</NuxtLink>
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
}
[data-layout='editorial'] body {
  background: var(--ed-paper);
  color: var(--ed-ink);
}
[data-layout='editorial'] .ed-wrap {
  max-width: var(--ed-wrap);
  margin: 0 auto;
  padding: 0 20px;
}
@media (min-width: 900px) {
  [data-layout='editorial'] .ed-wrap {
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
    background 0.2s,
    color 0.2s;
}
[data-layout='editorial'] .ed-btn--accent {
  background: var(--accent);
  color: var(--ed-on-accent, #fff);
}
[data-layout='editorial'] .ed-btn--accent:hover {
  filter: brightness(1.07);
}
[data-layout='editorial'] .ed-btn--line {
  border-color: #fff;
  color: #fff;
  background: transparent;
}
[data-layout='editorial'] .ed-btn--line:hover {
  background: #fff;
  color: var(--ed-ink);
}
[data-layout='editorial'] .ed-btn--dark {
  border-color: var(--ed-ink);
  color: var(--ed-ink);
  background: transparent;
}
[data-layout='editorial'] .ed-btn--dark:hover {
  background: var(--ed-ink);
  color: #fff;
}
[data-layout='editorial'] .ed-lnk {
  font-weight: 600;
  text-decoration: none;
  border-bottom: 1px solid currentColor;
  padding-bottom: 2px;
}
[data-layout='editorial'] .ed-lnk:hover {
  border-bottom-width: 2px;
}
/* Foco visível em qualquer fundo: contorno claro sobre superfície escura. */
[data-layout='editorial'] :is(.ed-hd, .ed-capa, .ed-escuro) :focus-visible {
  outline: 3px solid #fff;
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
@media (prefers-reduced-motion: reduce) {
  [data-layout='editorial'] * {
    transition: none !important;
    scroll-behavior: auto !important;
  }
}

/* ---------- Cabeçalho ---------- */
.ed-hd {
  z-index: 50;
  height: var(--ed-hh, 68px);
  color: #fff;
  background: transparent;
  position: sticky;
  top: 0;
  transition:
    background-color 0.25s,
    box-shadow 0.25s;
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
/* O fundo escuro só some quando há capa embaixo; fora da home a barra é sempre sólida. */
.ed-hd--solido {
  background: var(--brand);
  box-shadow: 0 1px 0 rgba(255, 255, 255, 0.12);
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
/* Cabeçalho transparente sobre a foto: um logo escuro (comum) some. Chapa clara
   discreta atrás dele, só enquanto a barra está transparente; sem detectar a cor
   do logo por script. Na barra sólida (verde da marca) o logo claro/escuro é
   problema do cadastro do cliente, como já era. */
.ed-hd--fixo:not(.ed-hd--solido) .ed-logo img {
  box-sizing: content-box;
  padding: 6px 12px;
  background: rgba(255, 255, 255, 0.9);
}
.ed-nav {
  display: none;
}
.ed-nav a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: inherit;
  text-decoration: none;
  font-size: 15px;
  font-weight: 500;
}
.ed-nav a:hover {
  text-decoration: underline;
  text-underline-offset: 6px;
}
.ed-nav a.router-link-exact-active {
  text-decoration: underline;
  text-underline-offset: 6px;
}
[data-layout='editorial'] .ed-hd-cta {
  min-height: 42px;
  padding: 0 20px;
}
.ed-burger {
  width: 44px;
  height: 44px;
  border: 1px solid rgba(255, 255, 255, 0.6);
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
  background: #fff;
}
.ed-nav.aberto {
  display: flex;
  flex-direction: column;
  position: absolute;
  top: var(--ed-hh, 68px);
  left: 0;
  right: 0;
  background: var(--brand);
  padding: 8px 20px 24px;
}
.ed-nav.aberto a {
  padding: 8px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.18);
  font-size: 18px;
}
@media (min-width: 900px) {
  .ed-nav {
    display: flex;
    gap: 30px;
  }
  .ed-burger {
    display: none;
  }
}
</style>
