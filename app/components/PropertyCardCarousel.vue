<script setup lang="ts">
import type { CardPhoto } from "~~/shared/models/property";

/**
 * Carrossel de fotos dentro do card do catálogo (grid da home, categorias e
 * `quero-vender`). Mostra uma foto por vez — trocar de foto troca o `src`, não
 * baixa as até 5 fotos do card de uma vez.
 *
 * A foto fica ACIMA da camada invisível que torna o `.prop` inteiro clicável
 * (ver `.ttl::after` em main.css, z-index 1) — senão o toque/arraste do swipe
 * nunca chegaria até aqui: só os 30px de cada seta ficariam sensíveis ao
 * gesto, porque só elas tinham esse z-index antes. Com a foto elevada, tocar
 * nela deixa de "cair" na camada do card por conta própria, então quem abre o
 * imóvel num tap simples é o `onTap` abaixo — não mais de graça pelo overlay.
 */
const props = withDefaults(
  defineProps<{
    images: CardPhoto[];
    alt: string;
    to: string;
    index?: number;
    /**
     * A página permite que o primeiro card dispute `fetchpriority="high"`?
     *
     * Só um elemento por página é o LCP. Na home existe o hero, que já se
     * marca como alta prioridade (ver Hero.vue) — com o primeiro card fazendo
     * o mesmo, os dois disputam banda e o navegador não tem como saber qual
     * dos dois a pessoa vai ver. Nas páginas sem hero (categoria, bairro) o
     * primeiro card É o LCP, e aí a dica vale.
     *
     * Padrão `true` para não mudar o comportamento de quem não passa nada:
     * quem tem hero é que precisa abrir mão.
     */
    lcpCandidate?: boolean;
    /** Seção "tour de fotos": as fotos passam sozinhas sob o mouse. */
    tour?: boolean;
  }>(),
  { index: 99, lcpCandidate: true, tour: false },
);

const {
  activeIndex,
  activeImage,
  activeSrc,
  activeSrcset,
  hasMany,
  go,
  imageLoading,
  onImageLoad,
  bindImg,
} = useImageCarousel(() => props.images);
// Cards acima da dobra não podem ser lazy: em tenant sem hero image, a capa do
// primeiro card É o elemento de LCP, e lazy adia o download pro pós-layout.
const isAboveFold = computed(() => props.index < 3);

const stage = ref<HTMLElement | null>(null);
// Sinaliza que o gesto foi um arraste, não um toque: sem isto, um swipe lento
// (que o navegador às vezes ainda sintetiza como clique ao soltar o dedo)
// trocaria a foto E navegaria pro imóvel no mesmo gesto.
let justSwiped = false;
// Com 1 foto só não há pra onde arrastar — sem essa guarda, toda listagem
// registraria um listener de swipe por card à toa (o `images` de um card não
// muda depois de montado, então checar isto uma vez no setup já basta).
if (hasMany.value) {
  useSwipe(stage, {
    onSwipeEnd(_e, direction) {
      justSwiped = true;
      if (direction === "left") go(1);
      else if (direction === "right") go(-1);
    },
  });
}

/**
 * Tour no hover: com o mouse parado sobre a foto, ela troca sozinha.
 *
 * Só com mouse de verdade (`hover: hover` e `pointer: fine`): no celular o
 * "hover" é emulado no toque, e o tour começaria justamente no toque que abre o
 * imóvel. Ali vale o arraste de sempre. E não com movimento reduzido pedido
 * pelo sistema — troca de imagem automática é o que essa preferência desliga.
 *
 * O intervalo não roda em segundo plano: começa no `mouseenter` e para no
 * `mouseleave`. Uma grade de 24 cards com timers próprios gastaria CPU com
 * fotos que ninguém está olhando. Cada troca baixa uma foto só (a do `src`),
 * então o custo de rede é o mesmo de clicar nas setas.
 */
const TOUR_MS = 1400;
const tourLigado = computed(() => props.tour && hasMany.value);
let tourTimer: ReturnType<typeof setInterval> | null = null;
function iniciarTour() {
  if (!tourLigado.value || tourTimer) return;
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  tourTimer = setInterval(() => go(1), TOUR_MS);
}
function pararTour() {
  if (tourTimer) clearInterval(tourTimer);
  tourTimer = null;
}
onBeforeUnmount(pararTour);

function onTap() {
  if (justSwiped) {
    justSwiped = false;
    return;
  }
  navigateTo(props.to);
}
</script>

<template>
  <div
    v-if="activeImage"
    ref="stage"
    class="cc"
    @click="onTap"
    @mouseenter="iniciarTour"
    @mouseleave="pararTour"
  >
    <img
      :ref="bindImg"
      :src="activeSrc"
      :srcset="activeSrcset"
      sizes="(min-width: 1040px) 360px, (min-width: 820px) 50vw, 100vw"
      :alt="alt"
      :loading="isAboveFold ? 'eager' : 'lazy'"
      :fetchpriority="lcpCandidate && index === 0 ? 'high' : 'auto'"
      decoding="async"
      @load="onImageLoad"
      @error="onImageLoad"
    />
    <div class="img-spinner" :class="{ on: imageLoading }" aria-hidden="true" />
    <template v-if="hasMany">
      <!--
        Contador sempre visível. No desktop as setas só aparecem no hover, e
        nada no card dizia que havia mais de uma foto: quem não passava o
        mouse por cima via uma foto só e decidia por ela. `aria-hidden` porque
        para o leitor de tela as setas já são a informação — "Próxima foto".
      -->
      <span class="cc-count" aria-hidden="true">
        <template v-if="tourLigado">Tour · </template>{{ activeIndex + 1 }}/{{ images.length }}
      </span>
      <button
        type="button"
        class="cc-nav cc-prev"
        aria-label="Foto anterior"
        @click.stop="go(-1)"
      >
        <AppIcon name="chevron-left" />
      </button>
      <button
        type="button"
        class="cc-nav cc-next"
        aria-label="Próxima foto"
        @click.stop="go(1)"
      >
        <AppIcon name="chevron-right" />
      </button>
    </template>
  </div>
</template>
