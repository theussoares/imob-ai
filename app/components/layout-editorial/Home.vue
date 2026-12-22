<script setup lang="ts">
import type { PropertyPurpose, PropertyType } from '~~/shared/models/property'
import { PROPERTY_TYPES, PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import type { PublicBroker } from '~~/shared/models/broker'
import { qualifyingNeighborhoods } from '~~/shared/utils/neighborhood'
import { slugify } from '~~/shared/utils/property-url'
import {
  colecoesEditorial,
  corSobre,
  faixasDePreco,
  finalidadePrincipal,
  fotoDoCard,
  numerosDaCarteira,
  selecaoDeDestaques,
  tituloDosDestaques,
  type IntencaoEditorial,
} from '~~/shared/utils/editorial-vitrine'

/**
 * Home do layout Editorial.
 *
 * A página (`app/pages/index.vue`) continua dona do SEO e do JSON-LD; aqui é
 * só desenho. Os dados vêm de `useCatalogCards`, que tem chave fixa e não busca
 * de novo — a página já aguardou a mesma requisição.
 *
 * Só o que existe no modelo entra. O mock tinha guia de bairro com texto,
 * equipe com função, avaliações e "avaliação de preço e fotos feitas pela
 * equipe"; nada disso tem fonte de dado hoje (fase 2), e inventar prova social
 * ou texto de bairro em site de cliente real é pior do que a seção não existir.
 * Cada seção abaixo some sozinha quando falta o dado dela.
 *
 * Cada informação e cada ação aparece UMA vez na tela (refino pós-lançamento):
 * os números só na faixa abaixo da capa, "vender ou alugar" só no atendimento,
 * bairro só no guia (a busca da capa é tipo + valor + finalidade) e
 * comprar/alugar só na busca, sem os dois botões que a capa repetia acima dela.
 * O CRECI fica no rodapé e na seção do corretor.
 *
 * O único `<h1>` da página é o da capa.
 */
const tenant = useTenant()
const requestFetch = useRequestFetch()
const { data: lista } = await useCatalogCards()
const cards = computed(() => lista.value ?? [])

// Falha aqui não derruba a home: a seção do corretor simplesmente não aparece.
const { data: corretores } = await useAsyncData(
  'corretores-publicos',
  () => requestFetch<PublicBroker[]>('/api/brokers').catch(() => [] as PublicBroker[]),
  { default: () => [] as PublicBroker[] },
)

const estilo = computed(() => ({ '--ed-on-accent': corSobre(tenant.value?.brandAccent) }))

// ---- Capa ----
/** Cabeçalho claro não flutua sobre a foto (ver `Header.vue`): a capa começa abaixo dele. */
const barraClara = computed(() => tenant.value?.headerStyle === 'claro')
const fotoDaCapa = computed(() => tenant.value?.heroImage || null)
/** Mesma escala de larguras do `Hero` da Vitrine, para o servidor de imagens reaproveitar o cache. */
const capaSrcset = computed(() => {
  const url = fotoDaCapa.value
  if (!url) return undefined
  return [720, 1280, 1920]
    .map((w) => `${supabaseRenderImage(url, { width: w, height: w, quality: 70 })} ${w}w`)
    .join(', ')
})
const titulo = computed(
  () =>
    tenant.value?.heroTitle ||
    (tenant.value?.city
      ? `Casas e apartamentos em ${tenant.value.city}`
      : 'Imóveis à venda e para alugar'),
)
const subtitulo = computed(() => tenant.value?.heroSubtitle || tenant.value?.tagline || null)
const numeros = computed(() => numerosDaCarteira(cards.value))

// ---- Busca compacta ----
const busca = reactive({ finalidade: 'venda' as PropertyPurpose, tipo: '' as '' | PropertyType, ate: 0 })
const faixas = computed(() => faixasDePreco(cards.value, busca.finalidade))
// Trocar de venda para aluguel invalida a faixa escolhida (R$ 800 mil não existe em aluguel).
watch(
  () => busca.finalidade,
  () => {
    busca.ate = 0
  },
)
const idBusca = useId()

function buscar() {
  const query: Record<string, string> = {}
  if (busca.tipo) query.tipo = busca.tipo
  if (busca.ate) query.ate = String(busca.ate)
  return navigateTo({
    path: busca.finalidade === 'aluguel' ? '/imoveis/para-alugar' : '/imoveis/a-venda',
    query,
  })
}

// ---- Destaques 1+4 ----
const finalidade = computed(() => finalidadePrincipal(cards.value))
const destaques = computed(() => selecaoDeDestaques(cards.value, finalidade.value))
const tituloDestaques = computed(() => tituloDosDestaques(destaques.value.soDestaques))
const verTodos = computed(() =>
  finalidade.value === 'aluguel'
    ? { to: '/imoveis/para-alugar', label: 'Ver todos os imóveis para alugar' }
    : { to: '/imoveis/a-venda', label: 'Ver todos os imóveis à venda' },
)

// ---- Coleções e bairros ----
const colecoes = computed(() => colecoesEditorial(cards.value, destaques.value.itens))
const guiaDeBairros = computed(() =>
  qualifyingNeighborhoods(cards.value)
    .slice(0, 6)
    .map((b) => ({
      ...b,
      foto: fotoDoCard(cards.value.find((c) => c.neighborhood && slugify(c.neighborhood) === b.slug)!),
    })),
)

// ---- Corretor ----
const corretor = computed(() => corretores.value[0] ?? null)
const equipe = computed(() => corretores.value.slice(1, 5))
const iniciais = (nome: string) =>
  nome
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')

// ---- Atendimento ----
const intencao = ref<IntencaoEditorial>('comprar')
</script>

<template>
  <div class="ed-home" :class="{ 'ed-home--barra-clara': barraClara }" :style="estilo">
    <section class="ed-capa ed-escuro" aria-label="Capa">
      <div class="ed-ph ed-capa-foto">
        <img
          v-if="fotoDaCapa"
          :src="supabaseRenderImage(fotoDaCapa, { width: 1280, height: 1280, quality: 70 })"
          :srcset="capaSrcset"
          sizes="100vw"
          alt=""
          fetchpriority="high"
          decoding="async"
        />
      </div>
      <div class="ed-capa-in ed-wrap">
        <h1 class="ed-d">{{ titulo }}</h1>
        <p v-if="subtitulo" class="ed-capa-sub">{{ subtitulo }}</p>
      </div>
    </section>

    <!-- Sobre a borda da capa. `role="search"` e rótulo: é a ação principal da
         home, e quem navega por landmarks precisa achá-la. -->
    <div class="ed-sb">
      <div class="ed-wrap">
        <form class="ed-sb-form" role="search" aria-label="Buscar imóveis" @submit.prevent="buscar">
          <fieldset class="ed-sb-fin">
            <legend>Finalidade</legend>
            <div class="ed-seg">
              <label>
                <input v-model="busca.finalidade" type="radio" :name="`fin-${idBusca}`" value="venda" />
                <span>Comprar</span>
              </label>
              <label>
                <input v-model="busca.finalidade" type="radio" :name="`fin-${idBusca}`" value="aluguel" />
                <span>Alugar</span>
              </label>
            </div>
          </fieldset>
          <div class="ed-campo">
            <label :for="`tipo-${idBusca}`">Tipo</label>
            <select :id="`tipo-${idBusca}`" v-model="busca.tipo">
              <option value="">Todos</option>
              <option v-for="t in PROPERTY_TYPES" :key="t" :value="t">{{ PROPERTY_TYPE_LABELS[t] }}</option>
            </select>
          </div>
          <div v-if="faixas.length" class="ed-campo">
            <label :for="`ate-${idBusca}`">Preço até</label>
            <select :id="`ate-${idBusca}`" v-model.number="busca.ate">
              <option :value="0">Qualquer valor</option>
              <option v-for="f in faixas" :key="f" :value="f">{{ formatBRL(f) }}</option>
            </select>
          </div>
          <button class="ed-btn ed-btn--accent ed-seta" type="submit">Buscar</button>
        </form>
      </div>
    </div>

    <section v-if="numeros.length" class="ed-nums" aria-label="A carteira em números">
      <div class="ed-wrap">
        <ul>
          <li v-for="n in numeros" :key="n.rotulo">
            <b>{{ n.valor }}</b
            ><span>{{ n.rotulo }}</span>
          </li>
        </ul>
      </div>
    </section>

    <section v-if="destaques.itens.length" id="destaques" class="ed-sec" aria-labelledby="ed-t-dest">
      <div class="ed-wrap">
        <h2 id="ed-t-dest" class="ed-d">{{ tituloDestaques }}</h2>
        <p v-if="destaques.soDestaques" class="ed-lead">Os que a nossa equipe indicaria primeiro a um amigo.</p>
        <div class="ed-dg" :class="{ 'ed-dg--cinco': destaques.itens.length === 5 }">
          <LayoutEditorialCartao
            v-for="(c, i) in destaques.itens"
            :key="c.id"
            :property="c"
            :grande="i === 0 && destaques.itens.length === 5"
          />
        </div>
        <p class="ed-mais">
          <NuxtLink class="ed-lnk ed-seta" :to="verTodos.to">{{ verTodos.label }}</NuxtLink>
        </p>
      </div>
    </section>

    <section v-if="colecoes.length" id="colecoes" class="ed-sec ed-sec--sem-topo" aria-labelledby="ed-t-col">
      <div class="ed-wrap">
        <h2 id="ed-t-col" class="ed-d">Coleções</h2>
        <p class="ed-lead">Atalhos para quem já sabe como quer viver.</p>
        <ul class="ed-cg">
          <li v-for="c in colecoes" :key="c.chave">
            <NuxtLink class="ed-col ed-escuro" :to="c.href">
              <span class="ed-ph ed-col-foto"><img v-if="c.foto" :src="c.foto" alt="" loading="lazy" decoding="async" /></span>
              <span class="ed-col-t">
                <b class="ed-d">{{ c.titulo }}</b>
                <small class="ed-seta">{{ c.descricao }}</small>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section v-if="guiaDeBairros.length" id="bairros" class="ed-sec ed-bsec" aria-labelledby="ed-t-bai">
      <div class="ed-wrap">
        <h2 id="ed-t-bai" class="ed-d">Escolha o bairro, depois a casa</h2>
        <p class="ed-lead">Cada bairro com os imóveis disponíveis agora.</p>
        <ul class="ed-bl">
          <li v-for="b in guiaDeBairros" :key="b.slug">
            <NuxtLink class="ed-seta" :to="`/imoveis/bairro/${b.slug}`">
              <span class="ed-ph ed-bl-th"><img v-if="b.foto" :src="b.foto" alt="" loading="lazy" decoding="async" /></span>
              <b class="ed-d">{{ b.label }}</b>
              <small>{{ b.count }} {{ b.count === 1 ? 'imóvel' : 'imóveis' }}</small>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section v-if="corretor" id="equipe" class="ed-sec" aria-labelledby="ed-t-eq">
      <div class="ed-wrap ed-eq">
        <div class="ed-ph ed-eq-foto">
          <img
            v-if="corretor.photoUrl"
            :src="supabaseRenderImage(corretor.photoUrl, { width: 800, height: 1000, quality: 75 })"
            :srcset="supabaseSrcset(corretor.photoUrl, [480, 800]) || undefined"
            sizes="(min-width: 900px) 40vw, 100vw"
            :alt="`Foto de ${corretor.name}`"
            loading="lazy"
            decoding="async"
          />
          <span v-else class="ed-eq-iniciais ed-d" aria-hidden="true">{{ iniciais(corretor.name) }}</span>
        </div>
        <div>
          <p class="ed-eq-papel">{{ tenant?.name }}</p>
          <h2 id="ed-t-eq" class="ed-d">{{ corretor.name }}</h2>
          <p v-if="corretor.creci" class="ed-eq-papel">CRECI {{ corretor.creci }}</p>
          <p v-if="corretor.bio" class="ed-eq-bio">{{ corretor.bio }}</p>
          <NuxtLink v-if="tenant?.aboutEnabled" class="ed-btn ed-btn--dark ed-seta" to="/quem-somos">
            Conheça a nossa história
          </NuxtLink>
          <ul v-if="equipe.length" class="ed-team" aria-label="Equipe">
            <li v-for="m in equipe" :key="m.id">
              <i aria-hidden="true">{{ iniciais(m.name) }}</i>
              <span>
                {{ m.name }}
                <small v-if="m.creci">CRECI {{ m.creci }}</small>
              </span>
            </li>
          </ul>
        </div>
      </div>
    </section>

    <LayoutEditorialAtendimento v-model="intencao" :itens="cards" />
  </div>
</template>

<style scoped>
/* ---------- Capa ---------- */
/* Quanto a borda de cima da busca entra na foto. É UMA variável para o padding
   da capa (sempre maior que ela, com folga) e a margem negativa da busca
   saírem do mesmo número: o cartão nunca cobre o subtítulo, seja qual for a
   altura dele (quatro linhas no celular, uma no desktop). Uma sobreposição
   grande com padding fixo foi o bug do iPhone. */
.ed-home {
  --ed-sobe: 48px;
}
@media (min-width: 960px) {
  .ed-home {
    --ed-sobe: 56px;
  }
}
.ed-capa {
  position: relative;
  /* Menos que a tela: a busca, que cruza a borda da capa, precisa caber na
     primeira dobra — com 100svh ela nascia embaixo, fora de vista. No celular
     é ainda mais baixa: título, subtítulo e o começo da busca na mesma tela. */
  min-height: clamp(380px, 62svh, 560px);
  display: flex;
  align-items: flex-end;
  color: #fff;
  background: var(--brand);
}
.ed-ph.ed-capa-foto {
  position: absolute;
  inset: 0;
}
/* Três camadas, para o texto ler em qualquer foto (clara, estourada, cheia de
   céu): véu no topo (cabeçalho transparente), véu geral à esquerda (onde o
   título fica) e um piso escuro forte embaixo, onde o título termina. Um
   gradiente só, calibrado para uma foto, falhava na foto seguinte. */
.ed-capa::after {
  content: '';
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, rgba(10, 14, 12, 0.6) 0%, rgba(10, 14, 12, 0.2) 55%, rgba(10, 14, 12, 0) 80%),
    linear-gradient(180deg, rgba(10, 14, 12, 0.55) 0%, rgba(10, 14, 12, 0.1) 30%, rgba(10, 14, 12, 0.5) 60%, rgba(10, 14, 12, 0.88) 100%);
}
.ed-capa-in {
  position: relative;
  z-index: 2;
  width: 100%;
  padding-top: 104px;
  padding-bottom: calc(var(--ed-sobe) + 24px);
}
@media (min-width: 960px) {
  .ed-capa {
    min-height: clamp(520px, 80svh, 860px);
  }
  .ed-capa-in {
    padding-top: 112px;
    padding-bottom: calc(var(--ed-sobe) + 56px);
  }
}
/* Com a barra clara acima, a capa perde a altura dela (senão a busca sai da
   primeira tela) e dispensa o respiro que existia para o cabeçalho flutuante. */
.ed-home--barra-clara .ed-capa {
  min-height: calc(clamp(380px, 62svh, 560px) - var(--ed-hh));
}
.ed-home--barra-clara .ed-capa-in {
  padding-top: 40px;
}
@media (min-width: 960px) {
  .ed-home--barra-clara .ed-capa {
    min-height: calc(clamp(520px, 80svh, 860px) - var(--ed-hh));
  }
}

/* Entrada da capa: a foto assenta e o texto sobe. Só `scale` e `translate`, sem
   opacidade: elemento que nasce invisível não conta como LCP, e a foto da capa é
   o LCP da home. `backwards` segura o texto embaixo durante o atraso. */
@keyframes ed-assenta {
  from {
    scale: 1.04;
  }
}
@keyframes ed-sobe {
  from {
    translate: 0 16px;
  }
}
.ed-capa-foto img {
  animation: ed-assenta 1200ms var(--ed-ease);
}
.ed-capa h1 {
  animation: ed-sobe 400ms var(--ed-ease);
}
.ed-capa-sub {
  animation: ed-sobe 400ms var(--ed-ease) 80ms backwards;
}
.ed-capa h1 {
  margin: 0;
  max-width: 16ch;
  font-size: clamp(38px, 6.4vw, 84px);
  line-height: 1;
  letter-spacing: -0.02em;
  text-wrap: balance;
  text-shadow: 0 2px 24px rgba(0, 0, 0, 0.4);
}
.ed-capa-sub {
  margin: 18px 0 0;
  max-width: 46ch;
  font-size: clamp(16px, 1.5vw, 19px);
  line-height: 1.5;
  text-shadow: 0 1px 12px rgba(0, 0, 0, 0.55);
}

/* ---------- Busca sobre a borda da capa ---------- */
.ed-sb {
  position: relative;
  z-index: 5;
  margin-top: calc(var(--ed-sobe) * -1);
}
.ed-sb-form {
  background: #fff;
  padding: 16px;
  display: grid;
  gap: 12px;
  grid-template-columns: 1fr 1fr;
  box-shadow: 0 30px 60px -28px rgba(15, 25, 20, 0.55);
}
.ed-sb-fin,
.ed-sb-form > .ed-btn {
  grid-column: 1 / -1;
}
/* Sem faixa de preço (catálogo sem valores), o tipo ocupa a linha inteira. */
.ed-sb-form > .ed-campo:nth-child(2):nth-last-child(2) {
  grid-column: 1 / -1;
}
.ed-sb-fin {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
.ed-sb-fin legend,
.ed-campo label {
  padding: 0;
  margin-bottom: 4px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--ed-muted);
}
.ed-campo {
  display: grid;
  min-width: 0;
}
.ed-campo select {
  min-height: 48px;
  width: 100%;
  padding: 0 12px;
  border: 1px solid var(--ed-field);
  border-radius: 0;
  background-color: #fff;
  font: inherit;
}
@media (min-width: 960px) {
  .ed-sb-form {
    grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr) auto;
    align-items: end;
    gap: 20px;
    padding: 20px 24px;
  }
  .ed-sb-fin,
  .ed-sb-form > .ed-btn {
    grid-column: auto;
  }
  .ed-sb-form > .ed-campo:nth-child(2):nth-last-child(2) {
    grid-column: auto;
  }
}

/* ---------- Números ---------- */
.ed-nums {
  padding: clamp(56px, 7vw, 96px) 0 0;
}
.ed-nums ul {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 36px 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
@media (min-width: 800px) {
  .ed-nums ul {
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  }
}
.ed-nums li {
  padding: 0 20px;
  border-left: 1px solid var(--ed-line);
}
.ed-nums li:first-child {
  border-left: 0;
  padding-left: 0;
}
.ed-nums b {
  display: block;
  font: 500 clamp(44px, 6vw, 72px) / 1 var(--font-display);
  color: var(--brand);
  font-variant-numeric: lining-nums;
}
.ed-nums span {
  color: var(--ed-muted);
}

/* ---------- Seções ---------- */
.ed-sec--sem-topo {
  padding-top: 0;
}
.ed-dg {
  display: grid;
  gap: 44px 28px;
  margin-top: 44px;
}
@media (min-width: 640px) {
  .ed-dg {
    grid-template-columns: 1fr 1fr;
  }
}
@media (min-width: 900px) {
  .ed-dg {
    grid-template-columns: repeat(3, 1fr);
  }
  .ed-dg--cinco {
    grid-template-columns: 1.45fr 1fr 1fr;
  }
  .ed-dg--cinco > :first-child {
    grid-row: 1 / 3;
  }
}
.ed-mais {
  margin: 44px 0 0;
}

/* ---------- Coleções ---------- */
.ed-cg {
  display: grid;
  gap: 20px;
  margin: 44px 0 0;
  padding: 0;
  list-style: none;
}
.ed-col {
  position: relative;
  display: block;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  /* Painel escuro por baixo: a foto se revela por cima dele, e o título branco lê
     desde o primeiro instante. */
  background: color-mix(in srgb, var(--brand) 45%, #0a0e0c);
  color: #fff;
  text-decoration: none;
}
.ed-ph.ed-col-foto {
  position: absolute;
  inset: 0;
}
.ed-col::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 35%, rgba(8, 12, 10, 0.82));
}
.ed-col-foto img {
  transition: transform 0.9s var(--ed-ease);
}
@media (hover: hover) {
  .ed-col:hover .ed-col-foto img {
    transform: scale(1.04);
  }
  .ed-col:hover .ed-seta::after {
    translate: 6px 0;
  }
}
/* Mesma revelação da lista de venda (ver `Cartao.vue`): só a foto, só desktop. */
@supports (animation-timeline: view()) {
  @media (min-width: 900px) and (prefers-reduced-motion: no-preference) {
    @keyframes ed-revela-colecao {
      from {
        clip-path: inset(0 0 55% 0);
      }
      to {
        clip-path: inset(0);
      }
    }
    .ed-col {
      view-timeline: --ed-colecao block;
    }
    .ed-col-foto {
      animation: ed-revela-colecao linear both;
      animation-timeline: --ed-colecao;
      animation-range: entry 20% cover 45%;
    }
  }
}
.ed-col-t {
  position: absolute;
  z-index: 2;
  left: 24px;
  right: 24px;
  bottom: 22px;
}
.ed-col-t b {
  display: block;
  font-size: clamp(30px, 3.4vw, 44px);
  line-height: 1.05;
}
.ed-col-t small {
  display: block;
  margin-top: 6px;
  font-size: 14px;
}
@media (min-width: 800px) {
  .ed-cg {
    grid-template-columns: repeat(3, 1fr);
    gap: 24px;
    align-items: start;
    padding-bottom: 112px;
  }
  .ed-col {
    aspect-ratio: 3 / 4;
  }
  /* Escada: o ritmo editorial da grade. Só com três; com menos, alinhado. */
  .ed-cg > li:nth-child(2) {
    margin-top: 56px;
  }
  .ed-cg > li:nth-child(3) {
    margin-top: 112px;
  }
}

/* ---------- Bairros ---------- */
.ed-bsec {
  background: var(--ed-paper-2);
}
.ed-bl {
  margin: 40px 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 0 72px;
}
@media (min-width: 900px) {
  .ed-bl {
    grid-template-columns: 1fr 1fr;
  }
}
.ed-bl a {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr) auto;
  gap: 4px 18px;
  align-items: center;
  padding: 22px 0;
  /* Dois fios no mesmo lugar, como em `.ed-lnk`: o escuro se desenha sobre o claro. */
  background:
    linear-gradient(currentColor, currentColor) 0 0 / 0 1px no-repeat,
    linear-gradient(#bfc0b8, #bfc0b8) 0 0 / 100% 1px no-repeat;
  color: inherit;
  text-decoration: none;
  transition: background-size 0.5s var(--ed-ease);
}
.ed-bl a::after {
  grid-column: 3;
  grid-row: 1 / 3;
  margin: 0 8px 0 0;
}
.ed-bl :is(b, small) {
  grid-column: 2;
  transition: translate 0.4s var(--ed-ease);
}
.ed-bl-th img {
  transition: transform 0.6s var(--ed-ease);
}
.ed-bl-th {
  grid-row: 1 / 3;
  width: 84px;
  height: 84px;
}
.ed-bl b {
  font-size: clamp(28px, 3.2vw, 40px);
  line-height: 1.05;
}
.ed-bl small {
  color: var(--ed-muted);
  font-size: 14px;
}
/* Com mouse a seta só aparece na linha apontada; no toque ela fica sempre à vista,
   porque é a única dica de que a linha abre. */
@media (hover: hover) {
  .ed-bl a::after {
    opacity: 0;
    translate: -10px 0;
    transition:
      opacity 0.25s,
      translate 0.4s var(--ed-ease);
  }
  .ed-bl a:is(:hover, :focus-visible) {
    background-size:
      100% 1px,
      100% 1px;
  }
  .ed-bl a:is(:hover, :focus-visible)::after {
    opacity: 1;
    translate: none;
  }
  .ed-bl a:hover :is(b, small) {
    translate: 8px 0;
  }
  .ed-bl a:hover .ed-bl-th img {
    transform: scale(1.1);
  }
}

/* ---------- Corretor ---------- */
.ed-eq {
  display: grid;
  gap: 36px;
}
@media (min-width: 900px) {
  .ed-eq {
    grid-template-columns: 5fr 6fr;
    gap: 80px;
    align-items: center;
  }
}
.ed-eq-foto {
  aspect-ratio: 4 / 5;
  display: grid;
  place-items: center;
  color: #fff;
}
.ed-eq-iniciais {
  position: relative;
  font-size: clamp(64px, 12vw, 140px);
}
.ed-eq h2 {
  margin: 6px 0;
  font-size: clamp(38px, 5vw, 64px);
}
.ed-eq-papel {
  margin: 0;
  color: var(--ed-muted);
}
.ed-eq-bio {
  margin: 20px 0 26px;
  max-width: 54ch;
  font-size: 17px;
  white-space: pre-line;
}
.ed-team {
  display: flex;
  flex-wrap: wrap;
  gap: 22px;
  margin: 34px 0 0;
  padding: 24px 0 0;
  border-top: 1px solid var(--ed-line);
  list-style: none;
}
.ed-team li {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 14px;
  line-height: 1.3;
}
.ed-team i {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  background: var(--ed-paper-2);
  color: var(--brand);
  font: 600 18px var(--font-display);
}
.ed-team small {
  display: block;
  color: var(--ed-muted);
}
</style>
