<script setup lang="ts">
import type { PropertyPurpose } from '~~/shared/models/property'
import { PROPERTY_TYPES, PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import type { ListagemDoLayout } from '~~/shared/models/site-layout'
import { createCatalogFilters } from '~/composables/useCatalog'
import { seekingTypeFor } from '~~/shared/models/lead'
import { catalogFiltersFromQuery } from '~~/shared/utils/catalog-query'
import { loteDoCatalogo } from '~~/shared/utils/catalog-lote'
import { allCategories, categoryLabel, categorySlug, qualifyingCategories } from '~~/shared/utils/category'
import { qualifyingNeighborhoods } from '~~/shared/utils/neighborhood'
import {
  SELECAO_LABELS,
  aplicarRecortes,
  bairrosDaBusca,
  corSobre,
  faixasDePreco,
  recortesDaQuery,
  type Selecao,
} from '~~/shared/utils/editorial-vitrine'

/**
 * Listagem (categoria e bairro) do layout Editorial.
 *
 * A página dona (`[categoria].vue`, `bairro/[bairro].vue`) decide o que o robô
 * lê — título, canônico, JSON-LD, noindex abaixo do piso — e entrega pronto em
 * `ListagemDoLayout`. Aqui é só desenho e filtro em memória.
 *
 * Filtro e ordenação são os do `useCatalog` (os mesmos da Vitrine, instantâneos
 * e sem requisição). O que o `useCatalog` não conhece — bairro e a seleção
 * curada "alto padrão" das coleções da home — é aplicado depois, por
 * `aplicarRecortes`. Ambos chegam por query (`?bairro=`, `?selecao=`,
 * `?tipo=`, `?ate=`), é assim que a busca da capa e as coleções caem aqui já
 * filtradas. A URL não é reescrita ao mexer nos filtros: o canônico da página
 * é fixo, e uma query espelhada a cada clique só criaria entradas no histórico.
 */
const props = defineProps<ListagemDoLayout>()

const tenant = useTenant()
const route = useRoute()

// ---- Filtros (useState por página: voltar de um imóvel encontra a lista como estava) ----
const filters = useState(`ed-filtros:${props.chave}`, createCatalogFilters).value
const recortes = useState<{ bairro: string; selecao: Selecao | '' }>(`ed-recortes:${props.chave}`, () => ({
  bairro: '',
  selecao: '',
})).value

const bairros = computed(() => bairrosDaBusca(props.itens))

// Na categoria a finalidade é da rota. No bairro as duas convivem; abre na
// venda, salvo bairro que só tem aluguel (lista vazia na abertura parece quebrada).
if (props.categoria) {
  filters.purpose = props.categoria.purpose
  if (props.categoria.type) filters.type = props.categoria.type
} else if (!props.itens.some((c) => c.purpose === filters.purpose)) {
  filters.purpose = props.itens.some((c) => c.purpose === 'venda') ? 'venda' : 'aluguel'
}

// A URL manda quando traz filtro (link recebido, busca da capa, coleção).
const daUrl = catalogFiltersFromQuery(route.query)
const recorteDaUrl = recortesDaQuery(route.query)
if (Object.keys(daUrl).length || recorteDaUrl.bairro || recorteDaUrl.selecao) {
  Object.assign(filters, createCatalogFilters(), daUrl)
  recortes.bairro = recorteDaUrl.bairro
  recortes.selecao = recorteDaUrl.selecao
  if (props.categoria) {
    filters.purpose = props.categoria.purpose
    if (props.categoria.type) filters.type = props.categoria.type
  }
}
// Bairro que não existe nesta lista (link adulterado) é ignorado: o `<select>`
// ficaria sem opção marcada e a lista, vazia sem explicação.
if (recortes.bairro && !bairros.value.some((b) => b.slug === recortes.bairro)) recortes.bairro = ''

const { filtered: base } = useCatalog(toRef(props, 'itens'), filters)
const lista = computed(() => aplicarRecortes(base.value, recortes))

// ---- Lotes (mesmo corte da Vitrine, ver catalog-lote.ts) ----
const lotes = useState(`ed-lotes:${props.chave}`, () => 1)
const lote = computed(() => loteDoCatalogo(lista.value, lotes.value))
watch([filters, recortes], () => {
  lotes.value = 1
})

function limpar() {
  const { purpose } = filters
  Object.assign(filters, createCatalogFilters(), { purpose })
  if (props.categoria?.type) filters.type = props.categoria.type
  recortes.bairro = ''
  recortes.selecao = ''
}

// ---- Opções dos filtros ----
const faixas = computed(() => faixasDePreco(props.itens, filters.purpose))
const tipoFixo = computed(() => !!props.categoria?.type)
const tiposDaLista = computed(() => PROPERTY_TYPES.filter((t) => props.itens.some((c) => c.type === t)))
const temAluguel = computed(() => props.itens.some((c) => c.purpose === 'aluguel'))
const temVenda = computed(() => props.itens.some((c) => c.purpose === 'venda'))
const mostraFinalidade = computed(() => !props.categoria && temAluguel.value && temVenda.value)
watch(
  () => filters.purpose,
  () => {
    // A faixa de venda não existe em aluguel: manter o valor zeraria a lista.
    if (!props.categoria) filters.maxPrice = 0
  },
)
const filtrando = computed(
  () =>
    !!(
      (filters.type && !tipoFixo.value) ||
      filters.bedrooms ||
      filters.maxPrice ||
      recortes.bairro ||
      recortes.selecao ||
      filters.q
    ),
)

// ---- Textos ----
const cidade = computed(() => (tenant.value?.city ? ` em ${tenant.value.city}` : ''))
/**
 * Sem texto de abertura da página, o título fala sozinho. O texto de reserva
 * antigo ("12 opções disponíveis em…") repetia, um parágrafo acima, a contagem
 * "12 imóveis encontrados" que a lista já mostra e atualiza com os filtros.
 */
const abertura = computed(() => props.intro)
const purposeLabel = (p: PropertyPurpose) => (p === 'aluguel' ? 'para alugar' : 'à venda')

// ---- Captura: mesma da Vitrine, mesmo contexto no card do funil ----
const composeEmptyMessage = (note: string) =>
  [`Procura: ${props.titulo}`, note.trim()].filter(Boolean).join('\n')

// ---- Links internos para as páginas irmãs ----
// Sem eles, a listagem do Editorial seria beco sem saída para o rastreador: a
// Vitrine liga as categorias e os bairros a partir da home e da própria lista.
const irmas = computed(() => {
  const todos = props.itens
  if (props.bairro) {
    return qualifyingCategories(todos)
      .filter((c) => c.type !== null)
      .slice(0, 8)
      .map((c) => ({ to: `/imoveis/${categorySlug(c)}`, label: `${categoryLabel(c)}${cidade.value}` }))
  }
  const pretensoes = allCategories()
    .filter((c) => c.type === null && c.purpose !== props.categoria?.purpose)
    .map((c) => ({ to: `/imoveis/${categorySlug(c)}`, label: `${categoryLabel(c)}${cidade.value}` }))
  const hoods = qualifyingNeighborhoods(todos)
    .slice(0, 8)
    .map((b) => ({ to: `/imoveis/bairro/${b.slug}`, label: `Imóveis em ${b.label}` }))
  return [...pretensoes, ...hoods]
})

const estilo = computed(() => ({ '--ed-on-accent': corSobre(tenant.value?.brandAccent) }))
</script>

<template>
  <div :style="estilo">
    <section class="ed-bh">
      <div class="ed-wrap">
        <h1 class="ed-d">{{ titulo }}</h1>
        <p v-for="(p, i) in abertura" :key="i" class="ed-bh-txt">{{ p }}</p>
      </div>
    </section>

    <div class="ed-flt">
      <div class="ed-wrap">
        <form class="ed-flt-in" aria-label="Filtros" @submit.prevent>
          <div v-if="mostraFinalidade" class="ed-f">
            <label for="ed-f-fin">Finalidade</label>
            <select id="ed-f-fin" v-model="filters.purpose">
              <option value="venda">Comprar</option>
              <option value="aluguel">Alugar</option>
            </select>
          </div>
          <div v-if="!tipoFixo && tiposDaLista.length > 1" class="ed-f">
            <label for="ed-f-tipo">Tipo</label>
            <select id="ed-f-tipo" v-model="filters.type">
              <option value="">Todos</option>
              <option v-for="t in tiposDaLista" :key="t" :value="t">{{ PROPERTY_TYPE_LABELS[t] }}</option>
            </select>
          </div>
          <div v-if="!bairro && bairros.length > 1" class="ed-f">
            <label for="ed-f-bai">Bairro</label>
            <select id="ed-f-bai" v-model="recortes.bairro">
              <option value="">Todos</option>
              <option v-for="b in bairros" :key="b.slug" :value="b.slug">{{ b.label }}</option>
            </select>
          </div>
          <div v-if="faixas.length" class="ed-f">
            <label for="ed-f-max">Preço até</label>
            <select id="ed-f-max" v-model.number="filters.maxPrice">
              <option :value="0">Qualquer valor</option>
              <option v-for="f in faixas" :key="f" :value="f">{{ formatBRL(f) }}</option>
            </select>
          </div>
          <div class="ed-f">
            <label for="ed-f-qt">Quartos</label>
            <select id="ed-f-qt" v-model.number="filters.bedrooms">
              <option :value="0">Qualquer</option>
              <option :value="2">2 ou mais</option>
              <option :value="3">3 ou mais</option>
              <option :value="4">4 ou mais</option>
            </select>
          </div>
          <div class="ed-f">
            <label for="ed-f-ord">Ordenar</label>
            <select id="ed-f-ord" v-model="filters.sort">
              <option value="rel">Relevância</option>
              <option value="menor">Menor preço</option>
              <option value="maior">Maior preço</option>
              <option value="area">Maior área</option>
            </select>
          </div>
          <button v-if="filtrando" class="ed-lnk ed-flt-limpar" type="button" @click="limpar">
            Limpar filtros
          </button>
        </form>
      </div>
    </div>

    <div class="ed-wrap">
      <p class="ed-cnt" aria-live="polite">
        <span>
          <b>{{ lista.length }}</b> {{ lista.length === 1 ? 'imóvel encontrado' : 'imóveis encontrados' }}
          <template v-if="!categoria"> {{ purposeLabel(filters.purpose) }}</template>
          <template v-if="recortes.selecao">
            ·
            <button class="ed-chip" type="button" @click="recortes.selecao = ''">
              {{ SELECAO_LABELS[recortes.selecao] }} <span aria-hidden="true">✕</span>
              <span class="sr-only">remover filtro</span>
            </button>
          </template>
        </span>
      </p>

      <ul v-if="lista.length" class="ed-rg">
        <li v-for="(c, i) in lote.visiveis" :key="c.id">
          <LayoutEditorialCartao :property="c" :prioridade="i < 2" />
        </li>
      </ul>

      <!-- Botão, e não rolagem infinita: o formulário logo abaixo precisa
           continuar ao alcance (mesmo motivo da Vitrine). -->
      <div v-if="lote.restantes" class="ed-mais">
        <button class="ed-btn ed-btn--dark" type="button" @click="lotes++">
          Ver mais {{ lote.proximoLote }} {{ lote.proximoLote === 1 ? 'imóvel' : 'imóveis' }}
        </button>
        <p aria-live="polite">Mostrando {{ lote.visiveis.length }} de {{ lista.length }}</p>
      </div>
      <CatalogoLinksRestantes :itens="lote.ocultos" />

      <div v-if="!lista.length" class="ed-vazio">
        <h2 class="ed-d">Nenhum imóvel com esses filtros</h2>
        <p>Amplie a faixa de valor ou remova algum filtro.</p>
        <button class="ed-btn ed-btn--dark" type="button" @click="limpar">Limpar filtros</button>
      </div>

      <div class="ed-lead-bloco">
        <LeadForm
          source="catalog_footer"
          :lead-type="seekingTypeFor(filters.purpose)"
          :title="lista.length ? 'Ainda não encontrou o imóvel ideal?' : 'Não encontrou? A gente procura para você'"
          intro="Conte o que você procura e a gente avisa quando aparecer."
          note-placeholder="O que você procura? (opcional)"
          submit-label="Quero que procurem para mim"
          ok-message="Recebemos! Assim que aparecer algo com esse perfil, a gente te chama. ✅"
          :build-message="composeEmptyMessage"
          :heading-level="2"
        />
      </div>

      <nav v-if="irmas.length" class="ed-irmas" aria-label="Outras listagens">
        <span>Explore:</span>
        <NuxtLink v-for="l in irmas" :key="l.to" :to="l.to">{{ l.label }}</NuxtLink>
      </nav>
    </div>
  </div>
</template>

<style scoped>
.ed-bh {
  padding: 40px 0 8px;
}
.ed-bh h1 {
  margin: 0;
  max-width: 18ch;
  font-size: clamp(34px, 5.2vw, 64px);
  text-wrap: balance;
  line-height: 1.02;
  letter-spacing: -0.015em;
}
.ed-bh-txt {
  margin: 20px 0 0;
  max-width: 62ch;
  font-size: 18px;
  color: var(--ed-muted);
}

/* ---------- Filtros em linha, discretos ---------- */
.ed-flt {
  margin-top: 28px;
  background: var(--ed-paper);
  border-bottom: 1px solid var(--ed-line);
}
/* Só fixa no desktop: no celular os filtros quebram em três ou quatro linhas e
   uma barra fixa assim comeria metade da tela sobre a lista. */
@media (min-width: 900px) {
  .ed-flt {
    position: sticky;
    top: var(--ed-hh);
    z-index: 20;
  }
}
.ed-flt-in {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  align-items: flex-end;
  padding: 12px 0;
}
.ed-f {
  display: grid;
  gap: 2px;
  min-width: 132px;
  flex: 1 1 132px;
  max-width: 220px;
}
.ed-f label {
  font-size: 12px;
  font-weight: 600;
  color: var(--ed-muted);
}
.ed-f select {
  min-height: 44px;
  padding: 0 4px;
  border: 0;
  border-bottom: 1px solid var(--ed-ink);
  border-radius: 0;
  background: transparent;
  font: 600 15px var(--font-body);
}
.ed-flt-limpar {
  min-height: 44px;
  align-self: flex-end;
  display: inline-flex;
  align-items: center;
  border-top: 0;
  border-left: 0;
  border-right: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}

.ed-cnt {
  margin: 0;
  padding: 28px 0 8px;
  color: var(--ed-muted);
}
.ed-cnt b {
  color: var(--ed-ink);
}
.ed-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid var(--ed-ink);
  border-radius: 0;
  background: transparent;
  color: var(--ed-ink);
  font: 600 13px var(--font-body);
  cursor: pointer;
}

.ed-rg {
  display: grid;
  gap: 48px 32px;
  margin: 0;
  padding: 24px 0 clamp(48px, 7vw, 96px);
  list-style: none;
}
@media (min-width: 700px) {
  .ed-rg {
    grid-template-columns: 1fr 1fr;
    gap: 56px 32px;
  }
}
/* Três por linha, como na home: o mesmo cartão com a mesma largura. */
@media (min-width: 1100px) {
  .ed-rg {
    grid-template-columns: repeat(3, 1fr);
  }
}
.ed-mais {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding-bottom: 48px;
  color: var(--ed-muted);
  font-size: 14px;
}
.ed-vazio {
  max-width: 46ch;
  padding: 40px 0;
}
.ed-vazio h2 {
  margin: 0 0 10px;
  font-size: 34px;
}
.ed-lead-bloco {
  max-width: 560px;
  margin: 24px 0 0;
  padding: 24px;
  background: #fff;
  border: 1px solid var(--ed-line);
}
.ed-irmas {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  padding: 40px 0 clamp(64px, 9vw, 120px);
  font-size: 14px;
}
.ed-irmas span {
  color: var(--ed-muted);
  font-weight: 600;
}
.ed-irmas a {
  color: inherit;
}
</style>
