<script setup lang="ts">
/**
 * Moldura de todas as telas de `/anunciar`: título, navegação do painel e os estilos de formulário (`.an-*`).
 *
 * Os estilos ficam aqui, sem `scoped` e sob `.an`, pelo mesmo motivo do `AuthShell` (`.pa-*`): são nove páginas e
 * quatro componentes com o mesmo botão e o mesmo campo, e a cópia por arquivo é o que faz telas irmãs divergirem.
 *
 * Cores: as variáveis `--pl-*` do Portal quando o layout as define, e a marca do tenant quando não. O fallback
 * final é o café e o ipê da submarca para a tela não nascer cinza se o layout mudar. Regra de cor: texto branco
 * só sobre a primária (café), nunca sobre o ipê (1,9:1); o ipê é UM elemento por tela, o botão principal.
 *
 * Fora do tenant de classificados a página não existe: os endpoints respondem 404 e uma tela de login que leva a
 * um cadastro que falha seria pior que dizer logo que não há nada aqui.
 */
const props = withDefaults(defineProps<{
  titulo: string
  subtitulo?: string
  /** `larga` para listas e formulário do anúncio; `estreita` (padrão) para entrar, cadastrar e confirmar. */
  largura?: 'estreita' | 'larga'
  /** Mostra a barra do painel (Meus anúncios, Anunciar, Sair). */
  painel?: boolean
}>(), { largura: 'estreita', subtitulo: undefined, painel: false })

const tenant = useTenant()
const { signOut } = useAnuncianteAuth()
const saindo = ref(false)
const habilitado = computed(() => tenant.value?.classificados === true)

async function sair() {
  saindo.value = true
  try {
    await signOut()
  } finally {
    saindo.value = false
  }
  await navigateTo('/anunciar/entrar')
}

useHead(() => ({
  title: props.titulo,
  // Painel de conta não é conteúdo de catálogo: fora do índice e fora do sitemap (que só lista anúncios e categorias).
  meta: [
    { name: 'robots', content: 'noindex, nofollow' },
    // Os links de e-mail trazem o token na URL até o clique em "Continuar"; zera o Referer inteiro nestas telas.
    { name: 'referrer', content: 'no-referrer' },
  ],
}))
</script>

<template>
  <div class="an">
    <div class="an-miolo" :class="{ 'an-larga': largura === 'larga' }">
      <template v-if="habilitado">
        <nav v-if="painel" class="an-nav" aria-label="Painel do anunciante">
          <NuxtLink to="/anunciar" class="an-nav-link" exact-active-class="an-nav-ativo">Meus anúncios</NuxtLink>
          <NuxtLink to="/anunciar/novo" class="an-nav-link" active-class="an-nav-ativo">Novo anúncio</NuxtLink>
          <button type="button" class="an-nav-sair" :disabled="saindo" @click="sair">Sair</button>
        </nav>
        <h1 id="titulo-pagina" class="an-h1" tabindex="-1">{{ titulo }}</h1>
        <p v-if="subtitulo" class="an-sub">{{ subtitulo }}</p>
        <slot />
      </template>
      <template v-else>
        <h1 class="an-h1">Página não encontrada</h1>
        <p class="an-sub">Esta página não existe neste site.</p>
        <NuxtLink to="/" class="an-btn an-btn-contorno">Voltar ao início</NuxtLink>
      </template>
    </div>
  </div>
</template>

<style>
.an {
  --an-primary: var(--pl-primary, var(--brand-primary, #2b2420));
  --an-accent: var(--pl-accent, var(--brand-accent, #f4b400));
  --an-ink: var(--pl-ink, #241e1a);
  --an-ink2: var(--pl-ink2, #4a4039);
  --an-ink3: var(--pl-ink3, #6b6158);
  --an-line: var(--pl-line, #e6dccb);
  --an-line2: var(--pl-line2, #d9ccb4);
  --an-bg: var(--pl-bg, #faf6ee);
  --an-sf: var(--pl-sf, #fff);
  --an-erro: #b3261e;
  --an-erro-bg: #f9e1de;
  --an-ok: #2e7d4f;
  --an-ok-bg: #e3f1e8;
  --an-aviso: #a3540b;
  --an-aviso-bg: #fbebd9;
  background: var(--an-bg);
  color: var(--an-ink);
  min-height: 60vh;
  padding: 20px 16px 96px;
}
.an-miolo {
  max-width: 520px;
  margin: 0 auto;
}
.an-miolo.an-larga {
  max-width: 880px;
}
.an-h1 {
  margin: 0 0 6px;
  font-size: 24px;
  line-height: 1.2;
  font-weight: 800;
  color: var(--an-ink);
}
.an-h1:focus {
  outline: none;
}
.an-h2 {
  margin: 0 0 10px;
  font-size: 17px;
  font-weight: 700;
}
.an-sub {
  margin: 0 0 18px;
  color: var(--an-ink2);
  font-size: 15px;
  line-height: 1.5;
}
.an-nav {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0 0 16px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--an-line);
}
.an-nav-link,
.an-nav-sair {
  min-height: 40px;
  padding: 0 12px;
  display: inline-flex;
  align-items: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--an-ink2);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}
.an-nav-ativo {
  background: color-mix(in srgb, var(--an-primary) 8%, #fff);
  color: var(--an-ink);
}
.an-nav-sair {
  margin-left: auto;
}
.an a:focus-visible,
.an button:focus-visible,
.an input:focus-visible,
.an select:focus-visible,
.an textarea:focus-visible,
.an summary:focus-visible {
  outline: 2px solid var(--an-primary);
  outline-offset: 2px;
}
.an-card {
  background: var(--an-sf);
  border: 1px solid var(--an-line);
  border-radius: 12px;
  padding: 16px;
  box-shadow: var(--pl-sh, 0 1px 2px rgba(43, 36, 32, 0.06));
}
.an-lbl {
  display: block;
  margin: 14px 0 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--an-ink);
}
.an-dica {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--an-ink3);
}
.an-inp {
  width: 100%;
  min-height: 46px;
  padding: 0 12px;
  border: 1px solid var(--an-line2);
  border-radius: 10px;
  background: #fff;
  color: var(--an-ink);
  font: inherit;
  /* 16px: abaixo disso o Safari do iPhone dá zoom ao focar o campo. */
  font-size: 16px;
}
textarea.an-inp {
  min-height: 140px;
  padding: 10px 12px;
  line-height: 1.5;
  resize: vertical;
}
.an-inp[aria-invalid='true'] {
  border-color: var(--an-erro);
}
.an-grade {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 12px;
}
.an-erro-campo {
  margin: 6px 0 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--an-erro);
}
.an-caixa {
  margin: 0 0 14px;
  padding: 12px 14px;
  border-radius: 10px;
  font-size: 14px;
  line-height: 1.5;
}
.an-caixa p {
  margin: 0;
}
.an-caixa-erro {
  background: var(--an-erro-bg);
  color: #7a1912;
}
.an-caixa-ok {
  background: var(--an-ok-bg);
  color: #1d5535;
}
.an-caixa-aviso {
  background: var(--an-aviso-bg);
  color: #6e3807;
}
.an-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 48px;
  padding: 0 18px;
  border: 1px solid transparent;
  border-radius: 10px;
  /* Café com texto branco: é a combinação do Portal para botão comum. */
  background: var(--an-primary);
  color: #fff;
  font: inherit;
  font-size: 15px;
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}
.an-btn:disabled,
.an-btn[aria-disabled='true'] {
  opacity: 0.6;
  cursor: not-allowed;
}
/* O ipê é o botão PRINCIPAL da tela, um só, com texto café. */
.an-btn-ipe {
  background: var(--an-accent);
  color: var(--an-primary);
}
.an-btn-contorno {
  background: transparent;
  color: var(--an-ink);
  border-color: var(--an-line2);
}
.an-btn-perigo {
  background: transparent;
  color: var(--an-erro);
  border-color: var(--an-erro);
}
.an-acoes {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 20px;
}
.an-link {
  color: var(--an-primary);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.an-selo {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  background: var(--an-line);
  color: var(--an-ink);
}
.an-selo-ok {
  background: var(--an-ok-bg);
  color: #1d5535;
}
.an-selo-aviso {
  background: var(--an-aviso-bg);
  color: #6e3807;
}
.an-selo-erro {
  background: var(--an-erro-bg);
  color: #7a1912;
}
.an-vazio {
  padding: 28px 16px;
  text-align: center;
  color: var(--an-ink2);
}
.an-check {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin: 16px 0 0;
  font-size: 14px;
  line-height: 1.45;
}
.an-check input {
  width: 22px;
  height: 22px;
  margin: 0;
  flex: none;
  accent-color: var(--an-primary);
}
@media (min-width: 720px) {
  .an {
    padding-top: 36px;
  }
  .an-acoes {
    flex-direction: row;
  }
  .an-acoes .an-btn {
    width: auto;
  }
  .an-h1 {
    font-size: 28px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .an-btn {
    transition: filter 0.15s;
  }
  .an-btn:hover:not(:disabled) {
    filter: brightness(1.06);
  }
}
</style>
