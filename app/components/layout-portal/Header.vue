<script setup lang="ts">
import { itensDoMenu } from '~~/shared/utils/header-menu'

/**
 * Cabeçalho do layout Portal: barra comum no topo da página e, depois de rolar,
 * barra de busca (o campo de busca da home já saiu da tela e a pessoa não
 * precisa voltar ao topo para procurar de novo).
 *
 * A busca daqui só tem texto livre e a finalidade, de propósito: bairros viriam
 * do catálogo, e puxar o catálogo no cabeçalho poria o payload inteiro no HTML
 * da página do imóvel (ela evita isso de propósito, ver `ImovelAtivo.vue`).
 * Leva a `/imoveis/a-venda` ou `/imoveis/para-alugar` com `?q=`, que a Busca lê.
 *
 * O estado "rolou" só existe no navegador: o SSR sempre entrega a barra comum,
 * então não há troca na hidratação. Sem animação de rolagem — é uma troca de
 * estado, não um efeito.
 *
 * Tokens `--pl-*` ficam no bloco global no fim: os outros componentes do layout
 * os herdam do `<html data-layout="portal">`.
 */
const tenant = useTenant()
const route = useRoute()
const { whatsappLink } = useContact()

const itens = computed(() => itensDoMenu(tenant.value, whatsappLink(), route.path))

const compacto = ref(false)
const aberto = ref(false)
const barra = ref<HTMLElement | null>(null)
const burger = ref<HTMLButtonElement | null>(null)

// Histerese (liga em 260, desliga em 160): com um limiar só, parar de rolar
// exatamente nele faz a barra piscar entre os dois estados.
if (import.meta.client) {
  useEventListener(
    window,
    'scroll',
    () => {
      const y = window.scrollY
      if (!compacto.value && y > 260) compacto.value = true
      else if (compacto.value && y < 160) compacto.value = false
    },
    { passive: true },
  )
}

watch(
  () => route.fullPath,
  () => {
    aberto.value = false
  },
)
onClickOutside(barra, () => {
  aberto.value = false
})
onKeyStroke('Escape', () => {
  if (!aberto.value) return
  aberto.value = false
  burger.value?.focus()
})

const finalidade = ref<'venda' | 'aluguel'>('venda')
const termo = ref('')
function buscar() {
  const q = termo.value.trim()
  navigateTo({
    path: finalidade.value === 'aluguel' ? '/imoveis/para-alugar' : '/imoveis/a-venda',
    query: q ? { q } : {},
  })
}
</script>

<template>
  <header ref="barra" class="pl-hd" :class="{ compacto }">
    <div class="pl-wrap pl-hd-in">
      <!--
        Com logo, só o logo: a arte já carrega o nome, e repeti-lo em texto ao
        lado o deixava pequeno. O nome vai no `alt`, que é o nome acessível do
        link da home. Sem logo, ícone + nome em texto, como antes.
      -->
      <NuxtLink v-if="tenant?.logoUrl" class="pl-logo so-logo" to="/">
        <img :src="tenant.logoUrl" :alt="tenant.name || 'Página inicial'" />
      </NuxtLink>
      <NuxtLink v-else class="pl-logo" to="/">
        <span class="pl-logo-mark" aria-hidden="true"><AppIcon name="home" /></span>
        <span class="pl-logo-nome">{{ tenant?.name || 'Imóveis' }}</span>
      </NuxtLink>

      <nav class="pl-nav" aria-label="Menu do site">
        <template v-for="item in itens" :key="item.label">
          <a
            v-if="item.externo"
            class="pl-nav-wa"
            :href="item.to"
            target="_blank"
            rel="noopener"
          >
            <AppIcon name="wa" /> {{ item.label }}
          </a>
          <NuxtLink v-else :to="item.to" :class="{ 'pl-nav-anuncie': item.destaque }">{{ item.label }}</NuxtLink>
        </template>
      </nav>

      <form class="pl-mini" role="search" @submit.prevent="buscar">
        <label class="pl-sr" for="pl-mini-fin">Finalidade</label>
        <select id="pl-mini-fin" v-model="finalidade">
          <option value="venda">Comprar</option>
          <option value="aluguel">Alugar</option>
        </select>
        <label class="pl-sr" for="pl-mini-q">Buscar bairro, tipo ou código</label>
        <input id="pl-mini-q" v-model="termo" type="search" placeholder="Bairro, tipo ou código" autocomplete="off" />
        <button type="submit" aria-label="Buscar imóveis"><AppIcon name="search" /></button>
      </form>

      <button
        ref="burger"
        class="pl-burger"
        type="button"
        :aria-expanded="aberto"
        aria-controls="pl-menu"
        :aria-label="aberto ? 'Fechar menu' : 'Abrir menu'"
        @click="aberto = !aberto"
      >
        <AppIcon :name="aberto ? 'close' : 'menu'" />
      </button>
    </div>

    <!-- Sempre no DOM: os links existem no HTML do SSR com o menu fechado. -->
    <nav id="pl-menu" class="pl-menu" :class="{ aberto }" aria-label="Menu do site (painel)">
      <div class="pl-wrap">
        <template v-for="item in itens" :key="item.label">
          <a v-if="item.externo" :href="item.to" target="_blank" rel="noopener">{{ item.label }}</a>
          <NuxtLink v-else :to="item.to" :class="{ 'pl-nav-anuncie': item.destaque }">{{ item.label }}</NuxtLink>
        </template>
      </div>
    </nav>
  </header>
</template>

<style>
/* Tokens do layout. Global de propósito: `LayoutPortal*` herdam do <html>. */
html[data-layout='portal'] {
  --pl-primary: var(--brand-primary, var(--brand));
  --pl-accent: var(--brand-accent, var(--accent));
  --pl-ink-brand: color-mix(in srgb, var(--pl-primary) 82%, #000);
  --pl-tint: color-mix(in srgb, var(--pl-primary) 8%, #fff);
  --pl-tint2: color-mix(in srgb, var(--pl-primary) 16%, #fff);
  --pl-ink: var(--ink, #14191c);
  --pl-ink2: #4a555c;
  --pl-ink3: #5a656c;
  --pl-line: #e2e7ea;
  --pl-line2: #b9c3c9;
  --pl-bg: #f4f6f7;
  --pl-sf: #fff;
  --pl-r: 8px;
  --pl-sh: 0 1px 2px rgba(20, 25, 28, 0.06), 0 4px 14px rgba(20, 25, 28, 0.05);
}
html[data-layout='portal'] body {
  background: var(--pl-bg);
}
.pl-wrap {
  max-width: 1280px;
  margin: 0 auto;
  padding: 0 16px;
}
.pl-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>

<style scoped>
.pl-hd {
  position: sticky;
  top: 0;
  z-index: 40;
  background: var(--pl-sf);
  border-bottom: 1px solid var(--pl-line);
}
.pl-hd-in {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 60px;
}
@media (min-width: 1024px) {
  .pl-hd-in {
    height: 72px;
  }
}
.pl-logo {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 700;
  font-size: 17px;
  color: var(--pl-ink);
  text-decoration: none;
  min-width: 0;
}
.pl-logo-mark {
  display: grid;
  place-items: center;
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: var(--pl-r);
  background: var(--pl-primary);
  color: #fff;
  overflow: hidden;
}
/*
 * Logo sozinho: altura fixa, largura automática (não distorce) e teto de
 * largura para logo horizontal largo não empurrar o resto. `flex: none` em vez
 * de encolher: um logo espremido pela busca fica ilegível; quem cede é o campo.
 */
.so-logo {
  flex: none;
}
.so-logo img {
  display: block;
  height: 38px;
  width: auto;
  max-width: 150px;
  object-fit: contain;
}
@media (min-width: 1024px) {
  .so-logo img {
    height: 48px;
    max-width: 240px;
  }
}
/* Barra compacta no celular: o logo encolhe para a busca caber (select + campo + botão). */
@media (max-width: 1023px) {
  .compacto .pl-hd-in {
    gap: 8px;
  }
  .compacto .so-logo img {
    height: 30px;
    max-width: 84px;
  }
  .compacto .pl-mini select {
    padding: 0 4px;
    font-size: 14px;
    max-width: 82px;
  }
  .compacto .pl-mini button {
    width: 40px;
  }
}
.pl-logo-nome {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pl-nav {
  display: none;
  gap: 4px;
  margin-left: auto;
}
.pl-nav a {
  padding: 8px 12px;
  border-radius: var(--pl-r);
  font-weight: 500;
  color: var(--pl-ink2);
  text-decoration: none;
}
.pl-nav a:hover {
  background: var(--pl-tint);
  color: var(--pl-ink-brand);
}
.pl-nav .pl-nav-wa {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--wa, #0d7539);
  color: #fff;
  font-weight: 600;
}
.pl-nav .pl-nav-wa:hover {
  background: var(--wa-dark, #0a5f2e);
  color: #fff;
}
/* "Anuncie grátis": o único elemento em ipê (`--pl-accent`) da tela. Texto café, nunca branco: branco sobre ipê dá 1,9:1.
   A classe só existe quando o menu traz um item `destaque`, ou seja, no tenant dos classificados. */
.pl-nav .pl-nav-anuncie,
.pl-menu a.pl-nav-anuncie {
  background: var(--pl-accent);
  color: var(--mi-cafe, #2b2420);
  font-weight: 700;
}
.pl-nav .pl-nav-anuncie:hover,
.pl-menu a.pl-nav-anuncie:hover {
  background: color-mix(in srgb, var(--pl-accent) 88%, #fff);
  color: var(--mi-cafe, #2b2420);
}
.pl-menu a.pl-nav-anuncie {
  padding: 13px 12px;
  margin-top: 8px;
  border-radius: var(--pl-r);
  border-bottom: 0;
}
.pl-mini {
  display: none;
  flex: 1;
  max-width: 560px;
  margin-left: auto;
  height: 40px;
  border: 1px solid var(--pl-line2);
  border-radius: var(--pl-r);
  background: #fff;
  overflow: hidden;
}
.pl-mini select,
.pl-mini input {
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 15px;
  color: var(--pl-ink);
  padding: 0 10px;
  min-width: 0;
}
.pl-mini select {
  border-right: 1px solid var(--pl-line);
  font-weight: 600;
}
.pl-mini input {
  flex: 1;
}
.pl-mini input::placeholder {
  color: var(--pl-ink3);
}
.pl-mini button {
  display: grid;
  place-items: center;
  width: 44px;
  border: 0;
  background: var(--pl-primary);
  color: #fff;
}
.pl-mini :focus-visible,
.pl-burger:focus-visible {
  outline: 2px solid var(--pl-primary);
  outline-offset: -2px;
}
.pl-burger {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  margin-left: auto;
  border: 1px solid var(--pl-line);
  border-radius: var(--pl-r);
  background: var(--pl-sf);
  color: var(--pl-ink);
}
.pl-menu {
  display: none;
  border-top: 1px solid var(--pl-line);
  background: var(--pl-sf);
  padding-bottom: 10px;
}
.pl-menu.aberto {
  display: block;
}
.pl-menu a {
  display: block;
  padding: 13px 0;
  border-bottom: 1px solid var(--pl-line);
  color: var(--pl-ink);
  font-weight: 500;
  text-decoration: none;
}

/* Barra de busca (depois de rolar) */
.compacto .pl-nav {
  display: none;
}
.compacto .pl-mini {
  display: flex;
}
.compacto .pl-burger {
  margin-left: 0;
}
.compacto .pl-logo-nome {
  display: none;
}
@media (min-width: 1024px) {
  .pl-nav {
    display: flex;
  }
  .pl-burger {
    display: none;
  }
  .compacto .pl-burger {
    display: grid;
  }
  .compacto .pl-logo-nome {
    display: inline;
  }
}
/* No desktop o painel só existe com a barra compacta (nav escondida). */
@media (min-width: 1024px) {
  .pl-hd:not(.compacto) .pl-menu {
    display: none;
  }
}
</style>
