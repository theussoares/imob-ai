<script setup lang="ts">
import type { PropertyCard, PropertyPurpose } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import { propertyPath } from '~~/shared/utils/property-url'
import { formatArea } from '~~/shared/utils/property-specs'
import { cardQualifier, CARD_QUALIFIER_LABELS } from '~~/shared/utils/property-badges'
import { quartosEfetivos } from '~~/shared/utils/quartos'
import ScrollCarousel from '~/components/ScrollCarousel.vue'

/**
 * Vitrine dos imóveis marcados como destaque, no topo da home.
 *
 * Até aqui "Destaque" era um checkbox que quase não mudava nada no site (só a
 * ordem em "Relevância"), e o acervo mostra o efeito: um cliente nunca marcou,
 * outro marcou 17 de 20. Esta seção é o lugar onde o destaque passa a existir.
 *
 * Layout diferente da grade de propósito: se fosse o mesmo card, na mesma
 * grade, logo acima da grade, a pessoa não saberia dizer onde acaba a seleção
 * e onde começa o catálogo.
 *
 * Segue o Comprar/Alugar da busca logo acima, em vez de ter abas próprias
 * (como a Daterra, concorrente em Três Lagoas, faz): seriam dois controles de
 * finalidade na mesma tela, e a aba de aluguel ficaria quase sempre vazia —
 * a OLMI tem 3 imóveis para alugar contra 59 à venda.
 */
const tenant = useTenant()
/**
 * As duas seções vêm do payload do tenant (valor efetivo: a plataforma liberou o
 * recurso). Lidas aqui, e não por prop, porque a faixa aparece em mais de uma
 * página e todas seguem o mesmo interruptor.
 */
const secaoEditorial = computed(() => tenant.value?.siteSections?.editorialFeatured === true)
const tourLigado = computed(() => tenant.value?.siteSections?.hoverTour === true)

const props = withDefaults(
  defineProps<{
    properties: PropertyCard[]
    purpose: PropertyPurpose
    limite?: number
  }>(),
  { limite: 6 },
)

/**
 * Grade editorial só com cinco ou mais destaques. O cartão grande ocupa duas
 * linhas e a grade `2fr 1fr 1fr` só fecha sem buraco com exatamente cinco; com
 * 2 a 4 sobrariam células vazias ao lado do cartão grande. Quem tem menos
 * continua no carrossel de sempre, mesmo com a seção ligada.
 */
const editorial = computed(() => secaoEditorial.value && destaquesDaFinalidade.value.length >= LIMITE_EDITORIAL)

/** Mesmo conteúdo, outro contêiner: grade no editorial, carrossel no padrão. */
const contentor = computed(() =>
  editorial.value ? { is: 'div', attrs: { class: 'dq-grid' } } : { is: ScrollCarousel, attrs: { label: titulo.value } },
)

const titulo = computed(() => (props.purpose === 'aluguel' ? 'Destaques para alugar' : 'Destaques à venda'))

/**
 * Seção só com dois ou mais. Um card sozinho numa faixa horizontal parece
 * sobra de layout, não seleção, e o imóvel já está na grade logo abaixo.
 */
const MINIMO = 2

/**
 * Seção "destaques editoriais" (liberada por cliente): cartões grandes em grade,
 * o primeiro maior, no lugar do carrossel. Mesmos imóveis e o mesmo link real
 * para a página de cada um — a demo concorrente abria um modal sem URL, que não
 * vale como link interno nem pode ser compartilhado.
 *
 * Cinco: um grande e quatro em volta fecham a grade sem buraco.
 */
const LIMITE_EDITORIAL = 5

const destaquesDaFinalidade = computed(() => props.properties.filter((p) => p.featured && p.purpose === props.purpose))
const itens = computed(() => destaquesDaFinalidade.value.slice(0, editorial.value ? LIMITE_EDITORIAL : props.limite))
const visivel = computed(() => itens.value.length >= MINIMO)

function tituloCard(p: PropertyCard) {
  const tipo = PROPERTY_TYPE_LABELS[p.type]
  const q = quartosEfetivos(p)
  if (q > 0) return `${tipo} · ${q} ${q === 1 ? 'quarto' : 'quartos'}`
  return p.area > 0 ? `${tipo} · ${formatArea(p.area)} m²` : tipo
}

function local(p: PropertyCard) {
  return [(p.neighborhood || '').trim(), (p.city || '').trim()].filter(Boolean).join(', ')
}

// Sem "Venda"/"Aluguel": o título da faixa já diz, e repetir em todo card
// seria o selo que não informa nada.
function rotulo(p: PropertyCard) {
  const q = cardQualifier(p)
  return q ? CARD_QUALIFIER_LABELS[q] : null
}

/**
 * Tour de fotos (seção `hoverTour`): com o mouse parado sobre o cartão, a foto
 * troca sozinha. Vale SÓ aqui, nos destaques — na grade do catálogo o card tem
 * carrossel próprio e o tour competiria com ele, além de rodar em dezenas de
 * cards por tela. Nos destaques cada cartão é um link com uma foto só, então o
 * tour é a única forma de ver o imóvel sem abrir a página.
 *
 * Só com mouse de verdade (`hover: hover` e `pointer: fine`): no celular o
 * "hover" é emulado no toque, e o tour começaria justamente no toque que abre o
 * imóvel. E não com movimento reduzido pedido pelo sistema — troca automática de
 * imagem é o que essa preferência desliga.
 *
 * O intervalo existe só enquanto o mouse está em cima (um timer por cartão
 * rodando em segundo plano gastaria CPU com foto que ninguém olha) e há um único
 * ativo por vez. Cada troca baixa uma foto só. Limitado a `MAX_FOTOS_TOUR`: o
 * tour é amostra, e passar 30 fotos de um imóvel cansa antes de convencer.
 */
const TOUR_MS = 1400
const MAX_FOTOS_TOUR = 6
const emTour = ref<{ id: string; i: number } | null>(null)
let tourTimer: ReturnType<typeof setInterval> | null = null

function fotosDoTour(p: PropertyCard) {
  return p.images.slice(0, MAX_FOTOS_TOUR)
}
function iniciarTour(p: PropertyCard) {
  pararTour()
  if (!tourLigado.value || fotosDoTour(p).length < 2) return
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  emTour.value = { id: p.id, i: 0 }
  pre(p, 1)
  tourTimer = setInterval(() => {
    const t = emTour.value
    if (!t) return
    t.i = (t.i + 1) % fotosDoTour(p).length
    pre(p, t.i + 1)
  }, TOUR_MS)
}
/** Baixa a próxima foto antes da troca: sem isto o cartão pisca em branco a cada passo em rede lenta. */
function pre(p: PropertyCard, i: number) {
  const fotos = fotosDoTour(p)
  const img = fotos[i % fotos.length]
  if (img) new Image().src = (ehGrande(p) ? img.url : img.urlSm || img.url)
}
function ehGrande(p: PropertyCard) {
  return editorial.value && itens.value[0]?.id === p.id
}
function pararTour() {
  if (tourTimer) clearInterval(tourTimer)
  tourTimer = null
  emTour.value = null
}
onBeforeUnmount(pararTour)

/** Foto mostrada agora: a do tour se este cartão está em tour, senão a capa. */
function fotoAtual(p: PropertyCard, grande: boolean) {
  const t = emTour.value
  const img = t && t.id === p.id ? fotosDoTour(p)[t.i] : p.images[0]
  if (!img) return null
  return grande ? img.url : img.urlSm || img.url
}
function posicaoTour(p: PropertyCard) {
  const t = emTour.value
  return t && t.id === p.id ? `${t.i + 1}/${fotosDoTour(p).length}` : null
}
</script>

<template>
  <section v-if="visivel" class="destaques" aria-labelledby="destaques-titulo">
    <h2 id="destaques-titulo" class="destaques-t">{{ titulo }}</h2>
    <component :is="contentor.is" v-bind="contentor.attrs">
      <!--
        Uma foto só, sem o carrossel de fotos do card da grade: carrossel dentro
        de carrossel faz o mesmo arraste significar duas coisas (trocar de foto
        ou trocar de imóvel), e no celular sempre acerta a errada.
      -->
      <NuxtLink
        v-for="(p, i) in itens"
        :key="p.id"
        class="dq"
        :class="{ 'dq-maior': editorial && i === 0 }"
        :to="propertyPath(p)"
        @mouseenter="iniciarTour(p)"
        @mouseleave="pararTour"
      >
        <div class="dq-ph">
          <img
            v-if="fotoAtual(p, editorial && i === 0)"
            :src="fotoAtual(p, editorial && i === 0)!"
            :alt="local(p) ? `${PROPERTY_TYPE_LABELS[p.type]} em ${local(p)}` : PROPERTY_TYPE_LABELS[p.type]"
            loading="lazy"
            decoding="async"
            width="640"
            height="800"
          />
          <AppIcon v-else name="home" />
          <!-- aria-hidden: o leitor de tela não tem hover, e o contador só informa quem vê o tour. -->
          <span v-if="posicaoTour(p)" class="dq-tour" aria-hidden="true">Tour · {{ posicaoTour(p) }}</span>
        </div>
        <div class="dq-body">
          <span v-if="rotulo(p)" class="dq-tag">{{ rotulo(p) }}</span>
          <span class="dq-price">
            {{ formatBRL(p.price) }}<small v-if="p.purpose === 'aluguel'"> /mês</small>
          </span>
          <span class="dq-ttl">{{ tituloCard(p) }}</span>
          <span v-if="local(p)" class="dq-loc"><AppIcon name="pin" />{{ local(p) }}</span>
        </div>
      </NuxtLink>
    </component>
  </section>
</template>

<style scoped>
.destaques {
  max-width: 1140px;
  margin: 0 auto;
  padding: 36px 18px 0;
}
.destaques-t {
  font-size: var(--fs-title);
  color: var(--ink);
  font-weight: 600;
  margin-bottom: 14px;
}

/* 82% da largura no celular: o pedaço do próximo card à direita é o que diz
   "tem mais para o lado" sem precisar de legenda. */
.dq {
  position: relative;
  display: block;
  width: min(82vw, 340px);
  border-radius: var(--card-radius);
  overflow: hidden;
  color: #fff;
  text-decoration: none;
  background: var(--ink);
  box-shadow: var(--card-shadow);
  isolation: isolate;
}
@media (min-width: 820px) {
  /* Três por tela dentro dos 1140px da página, com o quarto espiando. */
  .dq {
    width: 336px;
  }
}
.dq:focus-visible {
  outline: 3px solid var(--brand);
  outline-offset: 3px;
}

/* 4:5, mais alta que a foto da grade (16:11): a diferença de formato é o
   primeiro sinal de que esta faixa não é a lista. */
.dq-ph {
  position: relative;
  aspect-ratio: 4 / 5;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, #dfe3de, #c9d3ce);
}
.dq-ph img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.5s;
}
.dq-ph :deep(svg) {
  width: 40px;
  height: 40px;
  color: var(--ink-soft);
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .dq:hover .dq-ph img {
    transform: scale(1.04);
  }
}

/* Contador do tour no canto de cima: o texto do cartão fica embaixo, sob o véu. */
.dq-tour {
  position: absolute;
  top: 12px;
  right: 12px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(12, 14, 16, 0.62);
  color: #fff;
  font-size: var(--fs-caption);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

/* Texto sobre a foto só com véu: foto clara (fachada branca, céu) sem ele
   deixa o preço branco ilegível. O véu cobre só a metade de baixo, onde o
   texto está, e a foto continua limpa em cima. */
.dq-body {
  position: absolute;
  inset: auto 0 0 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 64px 18px 18px;
  background: linear-gradient(to top, rgba(12, 14, 16, 0.86) 0%, rgba(12, 14, 16, 0.6) 55%, transparent 100%);
}
.dq-tag {
  font-size: var(--fs-caption);
  font-weight: 700;
  letter-spacing: 0.04em;
  opacity: 0.92;
}
.dq-price {
  font-family: var(--font-display);
  font-size: var(--fs-title-lg);
  font-weight: 700;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}
.dq-price small {
  font-size: var(--fs-ui);
  font-weight: 500;
}
.dq-ttl {
  font-size: var(--fs-body);
  font-weight: 600;
}
.dq-loc {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: var(--fs-ui);
  opacity: 0.9;
}
.dq-loc :deep(svg) {
  width: 15px;
  height: 15px;
  flex: none;
}

/* Temas: o card já herda raio e sombra pelos tokens; aqui só o que o token não
   alcança. */
:global([data-tema="alto_padrao"] .dq-tag) {
  text-transform: uppercase;
  letter-spacing: 0.14em;
  font-size: 11px;
}
:global([data-tema="alto_padrao"] .dq-price) {
  font-weight: 500;
}
:global([data-tema="alto_padrao"] .dq:hover .dq-ph img) {
  transform: none;
}
:global([data-tema="moderno"] .dq-price) {
  font-weight: 800;
  letter-spacing: -0.03em;
}

/* ---------- Editorial (seção `editorialFeatured`) ----------
   Grade de cartões grandes: no desktop o primeiro ocupa duas linhas e meia
   largura, os outros quatro dividem o resto. No celular, um embaixo do outro —
   sem o carrossel, nada fica escondido para o lado. */
.dq-grid {
  display: grid;
  gap: 14px;
}
.dq-grid .dq {
  width: auto;
}
.dq-grid .dq-ph {
  aspect-ratio: 4 / 3;
}
@media (min-width: 820px) {
  .dq-grid {
    grid-template-columns: 2fr 1fr 1fr;
    grid-auto-rows: 260px;
  }
  .dq-grid .dq-maior {
    grid-row: span 2;
  }
  .dq-grid .dq-ph {
    aspect-ratio: auto;
    height: 100%;
  }
}
</style>
