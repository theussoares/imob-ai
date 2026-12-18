<script setup lang="ts">
import type { PropertyPurpose, PropertyType } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS, PROPERTY_TYPES } from '~~/shared/models/property'
import {
  FAIXAS_DE_PRECO,
  buscaHref,
  novosDaSemana,
  resumoPorBairro,
} from '~~/shared/utils/portal-layout'

/**
 * Home do layout Portal: a busca é a primeira dobra.
 *
 * A página (`app/pages/index.vue`) segue dona do SEO e do JSON-LD; aqui é só
 * desenho. `useCatalogCards` tem chave fixa e não busca de novo.
 *
 * A busca não tem rota própria: monta uma das URLs que já existem
 * (`buscaHref`) e navega — a Busca do layout lê os parâmetros de
 * `catalog-query.ts`. Bairros e contagens saem do catálogo em memória, por
 * finalidade, para a contagem do atalho bater com o que a pessoa vai ver.
 *
 * Sem número que conta do zero nem animação de entrada: a primeira dobra é o
 * LCP, e o rastreador lê o HTML como ele chega.
 */
const tenant = useTenant()
const { data } = await useCatalogCards()
const lista = computed(() => data.value ?? [])

const finalidade = ref<PropertyPurpose>('venda')
const bairro = ref('')
const tipo = ref<'' | PropertyType>('')
const quartos = ref(0)
const ate = ref(0)

const daFinalidade = computed(() => lista.value.filter((p) => p.purpose === finalidade.value))
const bairros = computed(() => resumoPorBairro(daFinalidade.value))
// Só tipos que existem nesta finalidade: opção que leva a zero resultado é um beco.
const tipos = computed(() => {
  const presentes = new Set(daFinalidade.value.map((p) => p.type))
  return PROPERTY_TYPES.filter((t) => presentes.has(t))
})

// Trocar de aba pode deixar de existir o bairro, o tipo ou o teto escolhidos.
watch(finalidade, () => {
  if (bairro.value && !bairros.value.some((b) => b.slug === bairro.value)) bairro.value = ''
  if (tipo.value && !tipos.value.includes(tipo.value)) tipo.value = ''
  ate.value = 0
})

function buscar() {
  const alvo = buscaHref(
    { finalidade: finalidade.value, bairro: bairro.value, tipo: tipo.value, quartos: quartos.value, ate: ate.value },
    bairros.value,
  )
  navigateTo({ path: alvo.path, query: alvo.query })
}

/** Atalho: bairro com página leva a ela; sem página, filtra a busca da finalidade. */
function hrefDoBairro(b: { slug: string; label: string; temPagina: boolean }) {
  const a = buscaHref({ finalidade: finalidade.value, bairro: b.slug, tipo: '', quartos: 0, ate: 0 }, [b])
  return { path: a.path, query: a.query }
}

const atalhos = computed(() => bairros.value.slice(0, 6))
const grade = computed(() => bairros.value.slice(0, 8))

// `new Date()` no SSR e no cliente difere por milissegundos, nunca por dia
// inteiro na prática; a lista só muda quando passa da fronteira dos 7 dias.
const novos = computed(() => novosDaSemana(lista.value, new Date()))
const ordenarDestaque = <T extends { featured: boolean }>(xs: T[]) =>
  [...xs].sort((a, b) => Number(b.featured) - Number(a.featured))
const destaquesAluguel = computed(() =>
  ordenarDestaque(lista.value.filter((p) => p.purpose === 'aluguel')).slice(0, 4),
)
const destaquesVenda = computed(() =>
  ordenarDestaque(lista.value.filter((p) => p.purpose === 'venda')).slice(0, 6),
)

const cidade = computed(() => tenant.value?.city)
const titulo = computed(
  () => tenant.value?.heroTitle || (cidade.value ? `Encontre seu imóvel em ${cidade.value}` : 'Encontre seu imóvel'),
)
const subtitulo = computed(
  () => tenant.value?.heroSubtitle || 'Compre ou alugue com quem conhece cada bairro.',
)
const fundo = computed(() => tenant.value?.heroImage || '')

const brl = (n: number) => formatBRL(n)
const rotuloFaixa = (n: number) => `Até ${brl(n)}${finalidade.value === 'aluguel' ? '/mês' : ''}`
</script>

<template>
  <div class="pl-home">
    <section class="pl-hero" :class="{ 'com-foto': fundo }" aria-labelledby="pl-h1">
      <img v-if="fundo" class="pl-hero-bg" :src="fundo" alt="" fetchpriority="high" decoding="async" />
      <div class="pl-wrap pl-hero-in">
        <h1 id="pl-h1">{{ titulo }}</h1>
        <p class="pl-lead">{{ subtitulo }}</p>

        <form class="pl-busca" role="search" aria-label="Buscar imóveis" @submit.prevent="buscar">
          <div class="pl-tabs" role="group" aria-label="Finalidade">
            <button type="button" :aria-pressed="finalidade === 'venda'" @click="finalidade = 'venda'">Comprar</button>
            <button type="button" :aria-pressed="finalidade === 'aluguel'" @click="finalidade = 'aluguel'">Alugar</button>
          </div>

          <div class="pl-campos">
            <div class="pl-fld pl-fld-bairro">
              <label for="pl-b">Bairro</label>
              <select id="pl-b" v-model="bairro">
                <option value="">Todos os bairros</option>
                <option v-for="b in bairros" :key="b.slug" :value="b.slug">{{ b.label }} ({{ b.count }})</option>
              </select>
            </div>
            <div class="pl-fld">
              <label for="pl-t">Tipo</label>
              <select id="pl-t" v-model="tipo">
                <option value="">Todos os tipos</option>
                <option v-for="t in tipos" :key="t" :value="t">{{ PROPERTY_TYPE_LABELS[t] }}</option>
              </select>
            </div>
            <div class="pl-fld">
              <label for="pl-q">Quartos</label>
              <select id="pl-q" v-model.number="quartos">
                <option :value="0">Qualquer</option>
                <option v-for="n in 4" :key="n" :value="n">{{ n }}+</option>
              </select>
            </div>
            <div class="pl-fld">
              <label for="pl-p">Preço</label>
              <select id="pl-p" v-model.number="ate">
                <option :value="0">Qualquer valor</option>
                <option v-for="v in FAIXAS_DE_PRECO[finalidade]" :key="v" :value="v">{{ rotuloFaixa(v) }}</option>
              </select>
            </div>
            <button class="pl-go" type="submit"><AppIcon name="search" /> Ver imóveis</button>
          </div>

          <nav v-if="atalhos.length" class="pl-atalhos" aria-label="Atalhos por bairro">
            <span class="pl-atalhos-t">Atalhos</span>
            <NuxtLink v-for="b in atalhos" :key="b.slug" :to="hrefDoBairro(b)">
              {{ b.label }} <small>{{ b.count }}</small>
            </NuxtLink>
          </nav>
        </form>
      </div>
    </section>

    <section v-if="grade.length" class="pl-wrap pl-sec" aria-labelledby="pl-bairros">
      <div class="pl-sec-h">
        <h2 id="pl-bairros">Explore por bairro</h2>
      </div>
      <ul class="pl-bgrid">
        <li v-for="b in grade" :key="b.slug">
          <NuxtLink class="pl-bt" :to="hrefDoBairro(b)">
            <span class="pl-bt-nome">{{ b.label }}</span>
            <span class="pl-bt-n">{{ b.count }} <small>{{ b.count === 1 ? 'imóvel' : 'imóveis' }}</small></span>
            <span class="pl-bt-f">
              <template v-if="b.min === b.max">{{ brl(b.min) }}</template>
              <template v-else>de {{ brl(b.min) }} a {{ brl(b.max) }}</template>
              <template v-if="finalidade === 'aluguel'">/mês</template>
            </span>
          </NuxtLink>
        </li>
      </ul>
    </section>

    <!-- Some sozinha enquanto o catálogo não trouxer `created_at`: sem a data, "novo" seria palpite. -->
    <section v-if="novos.length" class="pl-wrap pl-sec" aria-labelledby="pl-novos">
      <div class="pl-sec-h"><h2 id="pl-novos">Novos esta semana</h2></div>
      <ul class="pl-rail">
        <li v-for="(p, i) in novos" :key="p.id"><LayoutPortalCartao :property="p" :index="i + 4" /></li>
      </ul>
    </section>

    <section v-if="destaquesAluguel.length" class="pl-wrap pl-sec" aria-labelledby="pl-alugar">
      <div class="pl-sec-h">
        <h2 id="pl-alugar">Para alugar</h2>
        <NuxtLink to="/imoveis/para-alugar">Ver todos os aluguéis</NuxtLink>
      </div>
      <ul class="pl-g4">
        <li v-for="(p, i) in destaquesAluguel" :key="p.id"><LayoutPortalCartao :property="p" :index="i + 4" /></li>
      </ul>
    </section>

    <section class="pl-wrap pl-sec">
      <div class="pl-band">
        <div>
          <template v-if="tenant?.classificados">
            <h2>Tem um imóvel para vender ou alugar?</h2>
            <p>Anuncie de graça e receba o contato direto no seu WhatsApp, sem intermediário.</p>
          </template>
          <template v-else>
            <h2>Tem um imóvel para vender ou alugar?</h2>
            <p>A gente cuida do anúncio e das visitas. Conte o que você tem e receba um retorno.</p>
          </template>
        </div>
        <NuxtLink v-if="tenant?.classificados" class="pl-band-bt" to="/anunciar">Anuncie grátis</NuxtLink>
        <NuxtLink v-else class="pl-band-bt" to="/quero-vender">Anuncie seu imóvel</NuxtLink>
      </div>
    </section>

    <section v-if="destaquesVenda.length" class="pl-wrap pl-sec" aria-labelledby="pl-vender">
      <div class="pl-sec-h">
        <h2 id="pl-vender">À venda</h2>
        <NuxtLink to="/imoveis/a-venda">Ver todos à venda</NuxtLink>
      </div>
      <ul class="pl-g3">
        <li v-for="(p, i) in destaquesVenda" :key="p.id"><LayoutPortalCartao :property="p" :index="i + 4" /></li>
      </ul>
    </section>

    <NuxtLink v-if="tenant?.classificados" class="pl-fab" to="/anunciar"><AppIcon name="plus" /> Anuncie grátis</NuxtLink>
    <NuxtLink v-else class="pl-fab" to="/quero-vender"><AppIcon name="plus" /> Anuncie seu imóvel</NuxtLink>
  </div>
</template>

<style scoped>
.pl-hero {
  position: relative;
  color: #fff;
  padding: 28px 0 36px;
  background: linear-gradient(120deg, var(--pl-ink-brand), var(--pl-primary));
  overflow: hidden;
}
.pl-hero-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.35;
}
/* Véu fixo: o texto branco precisa de contraste sobre QUALQUER foto do cliente. */
.pl-hero.com-foto::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(10, 16, 14, 0.25), rgba(10, 16, 14, 0.6));
}
.pl-hero-in {
  position: relative;
  z-index: 1;
}
.pl-hero h1 {
  margin: 0;
  max-width: 18ch;
  font-size: clamp(28px, 5.2vw, 46px);
  line-height: 1.07;
  letter-spacing: -0.03em;
  font-weight: 700;
}
.pl-lead {
  margin: 10px 0 0;
  max-width: 46ch;
  font-size: 16px;
  color: #eef4f1;
}
.pl-busca {
  margin-top: 22px;
  padding: 14px;
  border-radius: 12px;
  background: var(--pl-sf);
  color: var(--pl-ink);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.28);
}
.pl-tabs {
  display: inline-flex;
  padding: 3px;
  border-radius: 999px;
  background: var(--pl-bg);
  margin-bottom: 12px;
}
.pl-tabs button {
  height: 36px;
  padding: 0 20px;
  border: 0;
  border-radius: 999px;
  background: none;
  font: inherit;
  font-weight: 600;
  color: var(--pl-ink2);
}
.pl-tabs button[aria-pressed='true'] {
  background: var(--pl-primary);
  color: #fff;
}
.pl-campos {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.pl-fld-bairro,
.pl-go {
  grid-column: 1 / -1;
}
.pl-fld {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.pl-fld label {
  font-size: 13px;
  font-weight: 600;
  color: var(--pl-ink2);
}
.pl-fld select {
  height: 44px;
  width: 100%;
  padding: 0 10px;
  border: 1px solid var(--pl-line2);
  border-radius: var(--pl-r);
  background: #fff;
  font: inherit;
  font-size: 16px;
  color: var(--pl-ink);
}
.pl-fld select:focus-visible,
.pl-go:focus-visible,
.pl-tabs button:focus-visible {
  outline: 2px solid var(--pl-primary);
  outline-offset: 2px;
}
.pl-go {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 44px;
  align-self: end;
  padding: 0 22px;
  border: 0;
  border-radius: var(--pl-r);
  background: var(--pl-primary);
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.pl-go:hover {
  background: var(--pl-ink-brand);
}
.pl-atalhos {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--pl-line);
  overflow-x: auto;
  scrollbar-width: none;
}
.pl-atalhos::-webkit-scrollbar {
  display: none;
}
.pl-atalhos-t {
  flex: none;
  font-size: 13px;
  font-weight: 600;
  color: var(--pl-ink2);
}
.pl-atalhos a {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--pl-line);
  border-radius: 999px;
  background: var(--pl-sf);
  color: var(--pl-ink);
  font-size: 14px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
}
.pl-atalhos a:hover {
  border-color: var(--pl-primary);
  background: var(--pl-tint);
}
.pl-atalhos a:focus-visible {
  outline: 2px solid var(--pl-primary);
  outline-offset: 2px;
}
.pl-atalhos small {
  color: var(--pl-ink3);
  font-variant-numeric: tabular-nums;
}
@media (min-width: 900px) {
  .pl-hero {
    padding: 40px 0 48px;
  }
  .pl-campos {
    grid-template-columns: 1.7fr 1fr 0.8fr 1.1fr auto;
    align-items: end;
  }
  .pl-fld-bairro,
  .pl-go {
    grid-column: auto;
  }
}

.pl-sec {
  padding-top: 32px;
  padding-bottom: 8px;
}
.pl-sec-h {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}
.pl-sec-h h2 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
}
.pl-sec-h a {
  font-size: 14px;
  font-weight: 600;
  color: var(--pl-ink-brand);
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.pl-bgrid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
@media (min-width: 900px) {
  .pl-bgrid {
    grid-template-columns: repeat(4, 1fr);
  }
}
.pl-bt {
  display: flex;
  flex-direction: column;
  gap: 2px;
  height: 100%;
  padding: 16px;
  border: 1px solid var(--pl-line);
  border-radius: var(--pl-r);
  background: var(--pl-sf);
  color: var(--pl-ink);
  text-decoration: none;
  transition: border-color 0.15s;
}
.pl-bt:hover {
  border-color: var(--pl-primary);
}
.pl-bt:focus-visible {
  outline: 2px solid var(--pl-primary);
  outline-offset: 2px;
}
.pl-bt-nome {
  font-size: 16px;
  font-weight: 700;
}
.pl-bt-n {
  margin-top: 6px;
  font-size: 28px;
  font-weight: 700;
  line-height: 1;
  color: var(--pl-primary);
  font-variant-numeric: tabular-nums;
}
.pl-bt-n small {
  font-size: 13px;
  font-weight: 500;
  color: var(--pl-ink3);
}
.pl-bt-f {
  margin-top: 8px;
  font-size: 13px;
  color: var(--pl-ink2);
}
.pl-rail {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 78%;
  gap: 14px;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  padding-bottom: 12px;
}
.pl-rail > li {
  scroll-snap-align: start;
}
@media (min-width: 720px) {
  .pl-rail {
    grid-auto-columns: calc((100% - 28px) / 3);
  }
}
@media (min-width: 1100px) {
  .pl-rail {
    grid-auto-columns: calc((100% - 42px) / 4);
  }
}
.pl-g4,
.pl-g3 {
  display: grid;
  gap: 14px;
  grid-template-columns: 1fr;
}
@media (min-width: 620px) {
  .pl-g4,
  .pl-g3 {
    grid-template-columns: 1fr 1fr;
  }
}
@media (min-width: 1100px) {
  .pl-g4 {
    grid-template-columns: repeat(4, 1fr);
  }
  .pl-g3 {
    grid-template-columns: repeat(3, 1fr);
  }
}
.pl-band {
  display: grid;
  gap: 18px;
  align-items: center;
  padding: 28px;
  border-radius: 12px;
  background: var(--pl-primary);
  color: #fff;
}
.pl-band h2 {
  margin: 0;
  max-width: 22ch;
  font-size: 24px;
  line-height: 1.12;
  letter-spacing: -0.02em;
}
.pl-band p {
  margin: 8px 0 0;
  max-width: 44ch;
  color: #e8f0ec;
}
.pl-band-bt,
.pl-fab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 46px;
  padding: 0 20px;
  border-radius: var(--pl-r);
  background: #fff;
  color: var(--pl-ink-brand);
  font-weight: 700;
  text-decoration: none;
}
@media (min-width: 900px) {
  .pl-band {
    grid-template-columns: 1fr auto;
    padding: 34px 40px;
  }
}
/* Botão flutuante: marca na cor, acento na borda (o texto sempre fica legível). */
.pl-fab {
  position: fixed;
  right: 16px;
  bottom: calc(16px + env(safe-area-inset-bottom));
  z-index: 45;
  height: 48px;
  background: var(--pl-primary);
  color: #fff;
  border: 2px solid var(--pl-accent);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.22);
}
.pl-fab:focus-visible,
.pl-band-bt:focus-visible {
  outline: 3px solid var(--pl-ink);
  outline-offset: 2px;
}
</style>
