<script setup lang="ts">
import type { PropertyPurpose, PropertyType } from '~~/shared/models/property'
import { PROPERTY_TYPES, PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import type { PublicBroker } from '~~/shared/models/broker'
import { qualifyingNeighborhoods } from '~~/shared/utils/neighborhood'
import { slugify } from '~~/shared/utils/property-url'
import {
  bairrosDaBusca,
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
const busca = reactive({ finalidade: 'venda' as PropertyPurpose, tipo: '' as '' | PropertyType, bairro: '', ate: 0 })
const bairros = computed(() => bairrosDaBusca(cards.value))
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
  if (busca.bairro) query.bairro = busca.bairro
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
const colecoes = computed(() => colecoesEditorial(cards.value))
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

// ---- Captação e atendimento ----
const intencao = ref<IntencaoEditorial>('comprar')
function anunciar(i: IntencaoEditorial) {
  intencao.value = i
}
</script>

<template>
  <div :style="estilo">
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
        <div class="ed-capa-cta">
          <NuxtLink class="ed-btn ed-btn--accent" to="/imoveis/a-venda">Comprar</NuxtLink>
          <NuxtLink class="ed-btn ed-btn--line" to="/imoveis/para-alugar">Alugar</NuxtLink>
        </div>
        <ul v-if="numeros.length || tenant?.creci" class="ed-selos" aria-label="Em números">
          <li v-for="n in numeros.slice(0, 2)" :key="n.rotulo">
            <b>{{ n.valor }}</b
            ><span>{{ n.rotulo }}</span>
          </li>
          <li v-if="tenant?.creci">
            <b class="ed-selo-creci">CRECI {{ tenant.creci }}</b
            ><span>registro da imobiliária</span>
          </li>
        </ul>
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
          <div class="ed-campo">
            <label :for="`bai-${idBusca}`">Bairro</label>
            <select :id="`bai-${idBusca}`" v-model="busca.bairro">
              <option value="">Todos os bairros</option>
              <option v-for="b in bairros" :key="b.slug" :value="b.slug">{{ b.label }}</option>
            </select>
          </div>
          <div v-if="faixas.length" class="ed-campo">
            <label :for="`ate-${idBusca}`">Preço até</label>
            <select :id="`ate-${idBusca}`" v-model.number="busca.ate">
              <option :value="0">Qualquer valor</option>
              <option v-for="f in faixas" :key="f" :value="f">{{ formatBRL(f) }}</option>
            </select>
          </div>
          <button class="ed-btn ed-btn--accent" type="submit">Buscar imóveis</button>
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
          <NuxtLink class="ed-lnk" :to="verTodos.to">{{ verTodos.label }}</NuxtLink>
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
                <small>{{ c.descricao }}</small>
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
            <NuxtLink :to="`/imoveis/bairro/${b.slug}`">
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
          <NuxtLink v-if="tenant?.aboutEnabled" class="ed-btn ed-btn--dark" to="/quem-somos">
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

    <section id="anunciar" class="ed-sec ed-cap ed-escuro" aria-labelledby="ed-t-cap">
      <div class="ed-wrap ed-cap-in">
        <h2 id="ed-t-cap" class="ed-d">Vai vender ou alugar o seu imóvel?</h2>
        <div class="ed-cap-bt">
          <a class="ed-btn ed-btn--accent" href="#atendimento" @click="anunciar('vender')">Quero vender</a>
          <a class="ed-btn ed-btn--line" href="#atendimento" @click="anunciar('colocar')">Colocar para alugar</a>
        </div>
      </div>
    </section>

    <LayoutEditorialAtendimento v-model="intencao" :itens="cards" />
  </div>
</template>

<style scoped>
/* ---------- Capa ---------- */
.ed-capa {
  position: relative;
  min-height: 100svh;
  display: flex;
  align-items: flex-end;
  color: #fff;
  background: var(--brand);
}
.ed-capa-foto {
  position: absolute;
  inset: 0;
}
.ed-capa::after {
  content: '';
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, rgba(10, 14, 12, 0.55) 0%, rgba(10, 14, 12, 0) 62%),
    linear-gradient(180deg, rgba(10, 14, 12, 0.6) 0%, rgba(10, 14, 12, 0.12) 38%, rgba(10, 14, 12, 0.82) 100%);
}
.ed-capa-in {
  position: relative;
  z-index: 2;
  width: 100%;
  padding-top: 120px;
  padding-bottom: 112px;
}
@media (min-width: 900px) {
  .ed-capa-in {
    padding-bottom: 128px;
  }
}
.ed-capa h1 {
  margin: 0;
  max-width: 15ch;
  font-size: clamp(40px, 7vw, 92px);
  line-height: 1;
  letter-spacing: -0.02em;
}
.ed-capa-sub {
  margin: 20px 0 0;
  max-width: 44ch;
  font-size: clamp(16px, 1.6vw, 19px);
  text-shadow: 0 1px 12px rgba(0, 0, 0, 0.45);
}
.ed-capa-cta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 28px;
}
.ed-selos {
  display: flex;
  flex-wrap: wrap;
  gap: 18px 0;
  margin: 44px 0 0;
  padding: 0;
  list-style: none;
}
.ed-selos li {
  padding: 0 22px;
  border-left: 1px solid rgba(255, 255, 255, 0.4);
}
.ed-selos li:first-child {
  padding-left: 0;
  border-left: 0;
}
.ed-selos b {
  display: block;
  font: 500 34px/1 var(--font-display);
}
.ed-selos .ed-selo-creci {
  font-size: 20px;
  padding-top: 8px;
}
.ed-selos span {
  font-size: 13px;
}

/* ---------- Busca sobre a borda da capa ---------- */
.ed-sb {
  position: relative;
  z-index: 5;
  margin-top: -64px;
}
.ed-sb-form {
  background: #fff;
  padding: 20px;
  display: grid;
  gap: 16px;
  grid-template-columns: 1fr 1fr;
  box-shadow: 0 30px 60px -28px rgba(15, 25, 20, 0.55);
}
.ed-sb-fin,
.ed-sb-form > .ed-btn {
  grid-column: 1 / -1;
}
.ed-sb-fin {
  border: 0;
  margin: 0;
  padding: 0;
}
.ed-sb-fin legend,
.ed-campo label {
  padding: 0;
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 700;
}
.ed-campo {
  display: grid;
}
.ed-campo select {
  min-height: 48px;
  width: 100%;
  padding: 0 12px;
  border: 1px solid var(--ed-field);
  border-radius: 0;
  background: #fff;
  font: inherit;
}
.ed-seg {
  display: flex;
  border: 1px solid var(--ed-ink);
}
.ed-seg label {
  position: relative;
  flex: 1;
}
.ed-seg input {
  position: absolute;
  opacity: 0;
}
.ed-seg span {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 48px;
  padding: 0 22px;
  font-weight: 600;
  cursor: pointer;
}
.ed-seg input:checked + span {
  background: var(--brand);
  color: #fff;
}
.ed-seg input:focus-visible + span {
  outline: 3px solid var(--ed-ink);
  outline-offset: 2px;
}
@media (min-width: 960px) {
  .ed-sb-form {
    grid-template-columns: auto 1fr 1.2fr 1fr auto;
    align-items: end;
    gap: 20px;
    padding: 24px 28px;
  }
  .ed-sb-fin,
  .ed-sb-form > .ed-btn {
    grid-column: auto;
  }
}

/* ---------- Números ---------- */
.ed-nums {
  padding: clamp(72px, 9vw, 120px) 0 0;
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
  font: 500 clamp(52px, 8vw, 96px) / 0.95 var(--font-display);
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
  color: #fff;
  text-decoration: none;
}
.ed-col-foto {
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
  transition: transform 0.8s cubic-bezier(0.16, 1, 0.3, 1);
}
.ed-col:hover .ed-col-foto img {
  transform: scale(1.04);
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
  grid-template-columns: 84px 1fr;
  gap: 4px 18px;
  align-items: center;
  padding: 22px 0;
  border-top: 1px solid #bfc0b8;
  color: inherit;
  text-decoration: none;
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
.ed-bl a:hover b {
  text-decoration: underline;
  text-underline-offset: 6px;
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

/* ---------- Captação ---------- */
.ed-cap {
  background: var(--brand);
  color: #fff;
}
.ed-cap-in {
  display: grid;
  gap: 30px;
  align-items: end;
}
@media (min-width: 900px) {
  .ed-cap-in {
    grid-template-columns: 1.3fr 1fr;
    gap: 72px;
  }
}
.ed-cap h2 {
  margin: 0;
  max-width: 14ch;
  font-size: clamp(36px, 5.2vw, 72px);
  line-height: 1;
}
.ed-cap-bt {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}
</style>
