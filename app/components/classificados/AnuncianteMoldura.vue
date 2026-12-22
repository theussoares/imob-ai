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
 * um cadastro que falha seria pior que dizer logo que não há nada aqui. E 404 de verdade, como o `/termos`: antes era
 * um texto "Página não encontrada" com HTTP 200, que o buscador indexava em toda imobiliária. O erro sai daqui, e não
 * de um middleware de rota, porque o tenant só é carregado no `app.vue`, depois dos middlewares: lá ele ainda é nulo
 * e o 404 valeria também no tenant certo. Toda página de `pages/anunciar/` usa esta moldura (o teste confere).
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
if (tenant.value?.classificados !== true) {
  throw createError({ statusCode: 404, statusMessage: 'Página não encontrada.', fatal: true })
}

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
      <nav v-if="painel" class="an-nav" aria-label="Painel do anunciante">
        <NuxtLink to="/anunciar" class="an-nav-link" exact-active-class="an-nav-ativo">Meus anúncios</NuxtLink>
        <NuxtLink to="/anunciar/novo" class="an-nav-link" active-class="an-nav-ativo">Novo anúncio</NuxtLink>
        <button type="button" class="an-nav-sair" :disabled="saindo" @click="sair">Sair</button>
      </nav>
      <h1 id="titulo-pagina" class="an-h1" tabindex="-1">{{ titulo }}</h1>
      <p v-if="subtitulo" class="an-sub">{{ subtitulo }}</p>
      <slot />
    </div>
  </div>
</template>

<style src="../../assets/css/classificados-an.css"></style>
