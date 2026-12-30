<script setup lang="ts">
import type { Property, PropertyCard } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import { neighborhoodMapsEmbedSrc } from '~~/shared/utils/address'
import { formatPropertyCode, propertySpecs } from '~~/shared/utils/property-specs'
import { similarProperties } from '~~/shared/utils/similar-properties'
import { trilhaDoImovel } from '~~/shared/utils/property-trilha'
import { propertyTitle } from '~~/shared/utils/property-title'
import { corSobre } from '~~/shared/utils/editorial-vitrine'

/**
 * Ficha do imóvel ATIVO no layout Editorial, em formato de matéria: galeria
 * grande, título e preço em tipo de revista, o texto do corretor como leitura
 * (a primeira linha em destaque), características e o bairro em seguida.
 *
 * O imóvel encerrado (410) continua o mesmo em todos os layouts.
 *
 * Reaproveitados, só com cantos retos por variável: `PropertyGallery` (tela cheia e
 * navegação por teclado), `PropertyCaptador`, `LeadForm` e `PropertyStickyCta`
 * (a barra de contato fixa do celular).
 *
 * Cada informação aparece uma vez: o código do imóvel só na trilha, o CRECI só
 * no rodapé, o mapa por um único botão (o link "abrir no Google Maps" levava
 * ao mesmo mapa) e o caminho para a lista como link, não como segundo botão.
 *
 * Fora desta ficha, por ser dado novo (fase 2): "Agendar visita", texto do
 * bairro e condomínio/IPTU. O bloco do bairro é só o que já existe — o mapa do
 * bairro e o caminho para a lista.
 */
const props = defineProps<{ property: Property }>()

const route = useRoute()
const router = useRouter()
const tenant = useTenant()
const requestFetch = useRequestFetch()
const { whatsappLink, telLink } = useContact()
const code = computed(() => String(route.params.codigo))

// Lido uma vez, sem reatividade, como o `ImovelAtivo`: a página recria o
// componente a cada imóvel.
const p = props.property
const isRent = p.purpose === 'aluguel'

// O head (title, canônico, JSON-LD, og) é da página; aqui só a trilha visível.
const crumbMeio = trilhaDoImovel(p)
const locality = [p.neighborhood, p.city].filter(Boolean).join(', ')

/**
 * Semelhantes: mesma chave, mesma fonte e mesmo `getCachedData` do `ImovelAtivo`
 * (até quatro cards escolhidos no servidor; quem veio da home reaproveita o
 * catálogo em cache). Duas implementações da regra divergiriam, e a chave
 * igual faz as duas dividirem o cache se o visitante trocar de layout.
 * Falha vira lista vazia: não derruba a ficha.
 */
const { data: semelhantes } = await useAsyncData(
  `semelhantes:${code.value}`,
  () =>
    requestFetch<PropertyCard[]>(`/api/properties/${code.value}/semelhantes`).catch(() => [] as PropertyCard[]),
  {
    default: () => [] as PropertyCard[],
    getCachedData: (key, nuxtApp) => {
      const pronto = nuxtApp.payload.data[key] as PropertyCard[] | undefined
      if (pronto) return pronto
      const catalogo = nuxtApp.payload.data.properties as PropertyCard[] | undefined
      return catalogo?.length ? similarProperties(p, catalogo) : undefined
    },
  },
)

function voltar() {
  if (import.meta.client && window.history.state?.back) router.back()
  else navigateTo(crumbMeio.href)
}

const tipo = PROPERTY_TYPE_LABELS[p.type]
const titulo = `${tipo}${p.neighborhood ? ' em ' + p.neighborhood : ''}`
const medidas = propertySpecs(p)
const paragrafos = (p.description || '')
  .split(/\n\s*\n/)
  .map((t) => t.trim())
  .filter(Boolean)

const mapSrc = neighborhoodMapsEmbedSrc(p)
/**
 * O mapa só entra quando a pessoa pede. O iframe do Google Maps traz o
 * JavaScript do Maps inteiro (a Vitrine mediu o custo no rodapé); o bloco no
 * lugar tem a mesma proporção, então a página não pula quando ele entra.
 */
const mapaAberto = ref(false)
const mapaPronto = ref(false)

/** Passado à barra fixa, que se recolhe enquanto este cartão estiver à vista. */
const contactCard = ref<HTMLElement | null>(null)

const estilo = computed(() => ({ '--ed-on-accent': corSobre(tenant.value?.brandAccent) }))
</script>

<template>
  <div class="ed-im" :style="estilo">
    <div class="ed-wrap">
      <nav class="ed-crumb" aria-label="Trilha de navegação">
        <a href="/" class="ed-voltar" @click.prevent="voltar">← Voltar</a>
        <span class="ed-crumb-trilha">
          <NuxtLink to="/">Início</NuxtLink>
          <span aria-hidden="true"> / </span>
          <NuxtLink :to="crumbMeio.href">{{ crumbMeio.label }}</NuxtLink>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{{ formatPropertyCode(p.code) }}</span>
        </span>
      </nav>

      <PropertyGallery :images="p.images" :title="propertyTitle(p)" dissolve />

      <div class="ed-im-lay">
        <article>
          <header class="ed-tt">
            <p class="ed-tt-rotulo">
              {{ isRent ? 'Para alugar' : 'À venda' }}<template v-if="p.highStandard"> · Alto padrão</template>
            </p>
            <h1 class="ed-d">{{ titulo }}</h1>
            <p v-if="locality" class="ed-tt-local">
              {{ locality }}<template v-if="p.state"> · {{ p.state }}</template>
            </p>
            <p class="ed-tt-preco ed-d">
              <template v-if="p.price > 0">{{ formatBRL(p.price) }}<small v-if="isRent"> /mês</small></template>
              <template v-else>Sob consulta</template>
            </p>
          </header>

          <ul v-if="medidas.length" class="ed-sp" aria-label="Medidas do imóvel">
            <li v-for="m in medidas" :key="m.icon">
              <b class="ed-d">{{ m.value }}</b>
              <span>{{ m.long }}</span>
            </li>
          </ul>

          <div v-if="paragrafos.length" class="ed-rd">
            <h2 class="sr-only">Sobre o imóvel</h2>
            <p v-for="(t, i) in paragrafos" :key="i" :class="{ 'ed-rd-lede ed-d': i === 0 && paragrafos.length > 1 }">
              {{ t }}
            </p>
          </div>

          <template v-if="p.features.length">
            <h2 class="ed-d ed-s">Características</h2>
            <ul class="ed-feat">
              <li v-for="f in p.features" :key="f">{{ f }}</li>
            </ul>
          </template>

          <!-- O bairro logo em seguida, como na matéria. Só o que há de dado:
               o texto de apresentação do bairro é fase 2. -->
          <section v-if="p.neighborhood" class="ed-bairro" aria-labelledby="ed-bairro-t">
            <h2 id="ed-bairro-t" class="ed-d">{{ p.neighborhood }}</h2>
            <p v-if="mapSrc" class="ed-bairro-nota">
              Mapa do bairro. O endereço exato é informado pelo corretor.
            </p>
            <div v-if="mapSrc" class="ed-mapa">
              <!-- Desenho genérico de ruas, não o bairro: por isso sem nome, sem
                   alfinete e fora do leitor de tela. Fica por baixo até o mapa carregar. -->
              <svg
                class="ed-mapa-ruas"
                viewBox="0 0 640 360"
                preserveAspectRatio="xMidYMid slice"
                aria-hidden="true"
                focusable="false"
              >
                <g class="ed-mapa-finas">
                  <path d="M60-10 130 370M170-10 240 370M390-10 460 370M500-10 570 370M610-10 680 370" />
                  <path d="M-10 62 650-8M-10 132 650 62M-10 272 650 202M-10 342 650 272" />
                </g>
                <g class="ed-mapa-largas">
                  <path d="M280-10 350 370M-10 202 650 132" />
                  <path d="M-10 330C120 300 190 240 316 184S520 60 650 40" />
                </g>
                <circle class="ed-mapa-area" cx="316" cy="180" r="92" />
              </svg>
              <iframe
                v-if="mapaAberto"
                :src="mapSrc"
                :class="{ pronto: mapaPronto }"
                referrerpolicy="no-referrer-when-downgrade"
                :title="`Mapa do bairro ${p.neighborhood}`"
                @load="mapaPronto = true"
              />
              <div v-else class="ed-mapa-capa">
                <button class="ed-btn ed-btn--dark" type="button" @click="mapaAberto = true">Ver mapa do bairro</button>
              </div>
            </div>
            <p class="ed-bairro-mais">
              <NuxtLink class="ed-lnk ed-seta" :to="crumbMeio.href">{{ crumbMeio.label }}</NuxtLink>
            </p>
          </section>
        </article>

        <aside class="ed-ag">
          <div ref="contactCard" class="ed-ag-cartao" aria-label="Fale sobre este imóvel">
            <PropertyCaptador v-if="p.capturedBy" :broker="p.capturedBy" />
            <a
              class="ed-btn ed-btn--accent"
              :href="whatsappLink(p)"
              :data-imovel="p.code"
              data-wa-origem="imovel"
              target="_blank"
              rel="noopener"
              >Falar no WhatsApp</a
            >
            <a v-if="tenant?.phone" class="ed-btn ed-btn--dark" :href="telLink()">Ligar para a imobiliária</a>
            <hr />
            <LeadForm
              :property-code="p.code"
              source="property_page"
              :heading-level="2"
              ok-message="Recebemos seu contato! Retornaremos em breve."
              secondary
            />
          </div>
        </aside>
      </div>
    </div>

    <section v-if="semelhantes.length" class="ed-sim" aria-labelledby="ed-sim-t">
      <div class="ed-wrap">
        <h2 id="ed-sim-t" class="ed-d">Imóveis parecidos</h2>
        <ul class="ed-sg">
          <li v-for="s in semelhantes" :key="s.id">
            <LayoutEditorialCartao :property="s" revela />
          </li>
        </ul>
      </div>
    </section>

    <PropertyStickyCta :property="p" :contact-card="contactCard" />
  </div>
</template>

<style scoped>
/* Espaço para a barra fixa do celular não cobrir o fim do conteúdo. */
.ed-im {
  padding-bottom: 0;
  /* Galeria, captador e barra fixa são compartilhados e arredondam por estas
     variáveis. Zerá-las aqui deixa tudo reto sem tocar neles. */
  --r-sm: 0px;
  --r-md: 0px;
  --r-lg: 0px;
  --r-btn: 0px;
  --r-pill: 0px;
  --shadow: none;
}
.ed-im :deep(.cap-foto) {
  border-radius: 0;
}
/* O botão sobe para o canto da foto, no lugar do ícone de ampliar (que fazia a mesma
   coisa): abaixo dela ele empurrava título e preço para fora da primeira tela. */
.ed-im :deep(.see-all) {
  position: relative;
  z-index: 1;
  display: block;
  margin: -56px 12px 12px auto;
  border-color: transparent;
  background: var(--ed-paper);
  color: var(--ed-ink);
  font-weight: 600;
}
.ed-im :deep(.see-all:hover) {
  background: #fff;
}
/* Só quando o botão existe: com uma foto só, o ícone é a única dica de que ela amplia. */
.ed-im :deep(.gallery:has(+ .see-all) .gallery-zoom) {
  display: none;
}
/* A primeira foto assenta, como a da capa da home. `:not`: a foto que sai na
   dissolução nasce no meio da troca e não pode repetir a entrada. */
@keyframes ed-ficha-assenta {
  from {
    scale: 1.04;
  }
}
.ed-im :deep(.gallery-main:not(.gallery-anterior)) {
  animation: ed-ficha-assenta 1200ms var(--ed-ease);
}
/* Em 16:10 na largura toda, a foto passava da altura da tela. Os 400px são o que
   cabeçalho, trilha, título e preço ocupam: os dois ficam na primeira tela. A foto
   inteira continua a um clique. */
@media (min-width: 960px) {
  .ed-im :deep(.gallery) {
    aspect-ratio: auto;
    height: clamp(420px, calc(100svh - 400px), 760px);
  }
}
@media (max-width: 899px) {
  .ed-im {
    padding-bottom: calc(88px + env(safe-area-inset-bottom));
  }
}
.ed-crumb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 20px;
  padding: 14px 0;
  font-size: 14px;
  color: var(--ed-muted);
}
.ed-crumb a {
  color: inherit;
}
.ed-voltar {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-weight: 600;
  text-decoration: none;
}
.ed-im-lay {
  display: grid;
  gap: 40px;
  padding: 40px 0 clamp(56px, 8vw, 96px);
}
@media (min-width: 960px) {
  .ed-im-lay {
    grid-template-columns: 1fr 380px;
    gap: 72px;
    align-items: start;
  }
}
.ed-tt-rotulo {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ed-muted);
}
.ed-tt h1 {
  margin: 0;
  max-width: 20ch;
  font-size: clamp(34px, 4.6vw, 60px);
}
.ed-tt-local {
  margin: 10px 0 0;
  font-size: 17px;
  color: var(--ed-muted);
}
.ed-tt-preco {
  margin: 22px 0 0;
  font-size: clamp(40px, 5vw, 60px);
  line-height: 1;
  color: var(--brand);
}
.ed-tt-preco small {
  font: 500 17px var(--font-body);
  color: var(--ed-muted);
}
.ed-sp {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 22px 12px;
  margin: 32px 0;
  padding: 24px 0;
  border-top: 1px solid var(--ed-line);
  border-bottom: 1px solid var(--ed-line);
  list-style: none;
}
@media (min-width: 700px) {
  .ed-sp {
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  }
}
.ed-sp b {
  display: block;
  font-size: 40px;
  line-height: 1;
}
.ed-sp span {
  font-size: 14px;
  color: var(--ed-muted);
}
.ed-rd {
  max-width: 65ch;
}
.ed-rd p {
  margin: 0 0 18px;
  font-size: 18px;
  line-height: 1.7;
  white-space: pre-line;
}
.ed-rd .ed-rd-lede {
  font-size: clamp(22px, 2.4vw, 30px);
  line-height: 1.35;
}
.ed-s {
  margin: 48px 0 18px;
  font-size: clamp(28px, 3.2vw, 40px);
}
.ed-feat {
  columns: 2;
  column-gap: 32px;
  max-width: 560px;
  margin: 0;
  padding: 0;
  list-style: none;
}
@media (min-width: 700px) {
  .ed-feat {
    columns: 3;
    max-width: none;
  }
}
.ed-feat li {
  position: relative;
  break-inside: avoid;
  padding: 6px 0 6px 18px;
}
.ed-feat li::before {
  content: '';
  position: absolute;
  left: 0;
  top: 17px;
  width: 8px;
  height: 2px;
  background: var(--brand);
}
.ed-bairro {
  margin-top: 56px;
  padding: 28px;
  background: var(--ed-paper-2);
}
.ed-bairro h2 {
  margin: 0 0 10px;
  font-size: clamp(28px, 3vw, 40px);
}
.ed-bairro-nota {
  margin: 0 0 14px;
  color: var(--ed-muted);
}
.ed-mapa {
  position: relative;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: color-mix(in srgb, var(--brand) 9%, #e4e5de);
}
.ed-mapa-ruas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
}
.ed-mapa-finas {
  stroke: var(--ed-paper);
  stroke-width: 5;
}
.ed-mapa-largas {
  stroke: #fff;
  stroke-width: 13;
}
.ed-mapa-area {
  fill: color-mix(in srgb, var(--brand) 14%, transparent);
  stroke: var(--brand);
  stroke-width: 1.5;
  transform-box: fill-box;
  transform-origin: center;
  transition: scale 0.6s var(--ed-ease);
}
@media (hover: hover) {
  .ed-mapa:hover .ed-mapa-area {
    scale: 1.14;
  }
}
/* O mapa nasce transparente sobre o desenho e aparece quando carrega. `load`
   dispara também em erro, então ele nunca fica escondido. */
.ed-mapa iframe {
  position: relative;
  width: 100%;
  height: 100%;
  border: 0;
  opacity: 0;
  transition: opacity 0.5s;
}
.ed-mapa iframe.pronto {
  opacity: 1;
}
.ed-mapa-capa .ed-btn {
  background-color: var(--ed-paper);
}
.ed-mapa-capa {
  position: relative;
  height: 100%;
  display: flex;
  flex-wrap: wrap;
  gap: 14px 24px;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.ed-bairro-mais {
  margin: 20px 0 0;
}

/* ---------- Cartão do contato ---------- */
.ed-ag-cartao {
  display: grid;
  gap: 12px;
  padding: 24px;
  background: #fff;
  border: 1px solid var(--ed-line);
}
@media (min-width: 960px) {
  .ed-ag-cartao {
    position: sticky;
    top: calc(var(--ed-hh) + 24px);
  }
}
.ed-ag-cartao hr {
  width: 100%;
  margin: 6px 0;
  border: 0;
  border-top: 1px solid var(--ed-line);
}

/* ---------- Parecidos ---------- */
.ed-sim {
  padding: clamp(56px, 8vw, 96px) 0;
  background: #fff;
}
.ed-sim h2 {
  margin: 0 0 36px;
  font-size: clamp(32px, 4vw, 52px);
}
.ed-sg {
  display: grid;
  gap: 40px 28px;
  margin: 0;
  padding: 0;
  list-style: none;
}
@media (min-width: 800px) {
  .ed-sg {
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  }
}
</style>
