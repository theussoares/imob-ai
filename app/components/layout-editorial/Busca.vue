<script setup lang="ts">
import type { PropertyCard, PropertyPurpose } from '~~/shared/models/property'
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
  aberturaDaLista,
  acomodarSemPreco,
  aplicarRecortes,
  bairrosDaBusca,
  cidadeSeRepete,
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
 *
 * Os filtros são UM formulário só: em linha no desktop, gaveta abaixo de 900px. Dois
 * (um por tamanho) duplicariam ids e deixariam o estado dos dois divergir.
 *
 * O texto de abertura da página vem DEPOIS da grade: no celular ele sozinho
 * empurrava o primeiro imóvel para fora da tela. Continua inteiro no HTML.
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

// A URL manda quando traz filtro (link recebido, busca da capa, coleção), mas uma vez
// só por visita: voltar de um imóvel remonta a página com a mesma URL e desfazia o que
// a pessoa tinha mudado. A marca vai na entrada do histórico, e não só no `useState`,
// porque repetir a mesma busca na home é visita nova e tem de valer de novo.
const urlAplicada = useState(`ed-url:${props.chave}`, () => '')
const daUrl = catalogFiltersFromQuery(route.query)
const recorteDaUrl = recortesDaQuery(route.query)
const temFiltroNaUrl = Object.keys(daUrl).length > 0 || !!recorteDaUrl.bairro || !!recorteDaUrl.selecao
const voltando =
  import.meta.client && !!window.history.state?.edFiltros && urlAplicada.value === route.fullPath
onMounted(() => {
  if (temFiltroNaUrl) window.history.replaceState({ ...window.history.state, edFiltros: true }, '')
})
if (temFiltroNaUrl && !voltando) {
  urlAplicada.value = route.fullPath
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
const lista = computed(() => acomodarSemPreco(aplicarRecortes(base.value, recortes), filters))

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

/** O que está filtrando agora, um item por etiqueta. O tipo fixo da rota não entra: não dá para tirar. */
const etiquetas = computed(() => {
  const out: { chave: string; rotulo: string; tirar: () => void }[] = []
  if (filters.q) out.push({ chave: 'q', rotulo: `“${filters.q}”`, tirar: () => (filters.q = '') })
  if (recortes.selecao)
    out.push({ chave: 'selecao', rotulo: SELECAO_LABELS[recortes.selecao], tirar: () => (recortes.selecao = '') })
  if (filters.type && !tipoFixo.value)
    out.push({ chave: 'tipo', rotulo: PROPERTY_TYPE_LABELS[filters.type], tirar: () => (filters.type = '') })
  const b = bairros.value.find((x) => x.slug === recortes.bairro)
  if (b) out.push({ chave: 'bairro', rotulo: b.label, tirar: () => (recortes.bairro = '') })
  if (filters.maxPrice)
    out.push({ chave: 'ate', rotulo: `Até ${formatBRL(filters.maxPrice)}`, tirar: () => (filters.maxPrice = 0) })
  if (filters.bedrooms)
    out.push({
      chave: 'quartos',
      rotulo: `${filters.bedrooms} quartos ou mais`,
      tirar: () => (filters.bedrooms = 0),
    })
  return out
})

// ---- Grade ----
const abertura = computed(() =>
  aberturaDaLista(lista.value.length, filters.sort === 'rel' && !!lista.value[0]?.images[0]),
)
const semCidade = computed(() => cidadeSeRepete(props.itens))

const topo = ref<HTMLElement | null>(null)
const grade = ref<HTMLElement | null>(null)

/**
 * Só no cliente e só por ação da pessoa: na chegada da página a lista já está
 * pronta no HTML, e animá-la atrasaria a primeira foto. `animate`, e não classe:
 * reinicia sozinha quando dois filtros mudam em seguida, sem recriar os cartões.
 */
function entrar(els: Iterable<Element>) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (const el of els) {
    el.animate(
      [
        { opacity: 0.3, translate: '0 8px' },
        { opacity: 1, translate: '0 0' },
      ],
      { duration: 260, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    )
  }
}
function irAoTopo() {
  topo.value?.scrollIntoView({ block: 'start' })
}

watch(
  () => lista.value.map((c) => c.id).join(),
  () => {
    if (grade.value) entrar([grade.value])
    // Filtrar no meio da lista (a barra é fixa) deixaria a pessoa olhando para o
    // fim do resultado novo. Na gaveta quem leva ao topo é o botão "Ver imóveis".
    if (!gavetaAberta.value && topo.value && topo.value.getBoundingClientRect().top < 0) irAoTopo()
  },
  { flush: 'post' },
)
async function verMais() {
  const antes = lote.value.visiveis.length
  lotes.value++
  await nextTick()
  if (grade.value) entrar([...grade.value.children].slice(antes))
}

// ---- Gaveta de filtros (abaixo de 900px) ----
const gaveta = ref<HTMLElement | null>(null)
const fechar = ref<HTMLButtonElement | null>(null)
const { open: gavetaAberta, show: abrirGaveta, hide: fecharGaveta } = useModalDialog(gaveta)
async function verResultado() {
  await fecharGaveta()
  irAoTopo()
}
// Girar o aparelho com a gaveta aberta a transforma em barra, e a página ficaria
// com a rolagem travada sem nada à vista que a destravasse.
const largo = useMediaQuery('(min-width: 900px)')
watch(largo, (v) => v && gavetaAberta.value && fecharGaveta())

// ---- Comprar | Alugar ----
/** O catálogo inteiro, já no cache da página: `itens` só tem esta categoria. */
const { data: catalogo } = useNuxtData<PropertyCard[]>('properties')
const alternador = computed(() => {
  const c = props.categoria
  const todos = catalogo.value ?? []
  if (!c || !todos.some((i) => i.purpose !== c.purpose)) return null
  const para = (purpose: PropertyPurpose) => {
    if (purpose === c.purpose) return `/imoveis/${categorySlug(c)}`
    // Mantém o tipo quando a página irmã existe; abaixo do piso ela responde 404.
    const irma = qualifyingCategories(todos).find((q) => q.type === c.type && q.purpose === purpose)
    return `/imoveis/${categorySlug(irma ?? { type: null, purpose })}`
  }
  return [
    { rotulo: 'Comprar', to: para('venda'), atual: c.purpose === 'venda' },
    { rotulo: 'Alugar', to: para('aluguel'), atual: c.purpose === 'aluguel' },
  ]
})

// ---- Textos ----
const cidade = computed(() => (tenant.value?.city ? ` em ${tenant.value.city}` : ''))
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
        <nav class="ed-trilha" aria-label="Trilha de navegação">
          <NuxtLink to="/">Início</NuxtLink>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{{ bairro ?? (categoria ? categoryLabel(categoria) : titulo) }}</span>
        </nav>
        <div class="ed-bh-in">
          <h1 class="ed-d">{{ titulo }}</h1>
          <nav v-if="alternador" class="ed-seg" aria-label="Comprar ou alugar">
            <NuxtLink v-for="a in alternador" :key="a.rotulo" :to="a.to" :aria-current="a.atual ? 'page' : undefined">{{
              a.rotulo
            }}</NuxtLink>
          </nav>
          <div v-else-if="mostraFinalidade" class="ed-seg" role="radiogroup" aria-label="Comprar ou alugar">
            <label>
              <input v-model="filters.purpose" type="radio" name="ed-f-fin" value="venda" />
              <span>Comprar</span>
            </label>
            <label>
              <input v-model="filters.purpose" type="radio" name="ed-f-fin" value="aluguel" />
              <span>Alugar</span>
            </label>
          </div>
        </div>
      </div>
    </section>

    <div class="ed-flt" :class="{ 'ed-flt--aberta': gavetaAberta }">
      <div class="ed-flt-fundo" aria-hidden="true" @click="fecharGaveta()" />
      <div class="ed-wrap ed-flt-in">
        <button
          class="ed-flt-abrir"
          type="button"
          aria-haspopup="dialog"
          :aria-expanded="gavetaAberta"
          @click="abrirGaveta(() => fechar)"
        >
          Filtrar<template v-if="etiquetas.length"> ({{ etiquetas.length }})</template>
        </button>

        <div
          ref="gaveta"
          class="ed-gaveta"
          :role="gavetaAberta ? 'dialog' : undefined"
          :aria-modal="gavetaAberta || undefined"
          :aria-label="gavetaAberta ? 'Filtros' : undefined"
        >
          <div class="ed-gaveta-topo">
            <b class="ed-d">Filtros</b>
            <button ref="fechar" class="ed-gaveta-fechar" type="button" @click="fecharGaveta()">Fechar</button>
          </div>
          <form class="ed-flt-form" aria-label="Filtros" @submit.prevent>
            <div v-if="!tipoFixo && tiposDaLista.length > 1" class="ed-f" :class="{ ativo: filters.type }">
              <label for="ed-f-tipo">Tipo</label>
              <select id="ed-f-tipo" v-model="filters.type">
                <option value="">Todos</option>
                <option v-for="t in tiposDaLista" :key="t" :value="t">{{ PROPERTY_TYPE_LABELS[t] }}</option>
              </select>
            </div>
            <div v-if="!bairro && bairros.length > 1" class="ed-f" :class="{ ativo: recortes.bairro }">
              <label for="ed-f-bai">Bairro</label>
              <select id="ed-f-bai" v-model="recortes.bairro">
                <option value="">Todos</option>
                <option v-for="b in bairros" :key="b.slug" :value="b.slug">{{ b.label }}</option>
              </select>
            </div>
            <div v-if="faixas.length" class="ed-f" :class="{ ativo: filters.maxPrice }">
              <label for="ed-f-max">Preço até</label>
              <select id="ed-f-max" v-model.number="filters.maxPrice">
                <option :value="0">Qualquer valor</option>
                <option v-for="f in faixas" :key="f" :value="f">{{ formatBRL(f) }}</option>
              </select>
            </div>
            <div class="ed-f" :class="{ ativo: filters.bedrooms }">
              <label for="ed-f-qt">Quartos</label>
              <select id="ed-f-qt" v-model.number="filters.bedrooms">
                <option :value="0">Qualquer</option>
                <option :value="2">2 ou mais</option>
                <option :value="3">3 ou mais</option>
                <option :value="4">4 ou mais</option>
              </select>
            </div>
          </form>
          <div class="ed-gaveta-pe">
            <button class="ed-btn ed-btn--accent" type="button" @click="verResultado">
              {{
                lista.length
                  ? `Ver ${lista.length} ${lista.length === 1 ? 'imóvel' : 'imóveis'}`
                  : 'Nenhum imóvel'
              }}
            </button>
          </div>
        </div>

        <div class="ed-f ed-f--ord">
          <label for="ed-f-ord">Ordenar</label>
          <select id="ed-f-ord" v-model="filters.sort">
            <option value="rel">Relevância</option>
            <option value="menor">Menor preço</option>
            <option value="maior">Maior preço</option>
            <option value="area">Maior área</option>
          </select>
        </div>
      </div>
    </div>

    <div class="ed-wrap">
      <div ref="topo" class="ed-res">
        <p class="ed-cnt" aria-live="polite">
          <Transition name="ed-n" mode="out-in"
            ><b :key="lista.length">{{ lista.length }}</b></Transition
          >
          {{ lista.length === 1 ? 'imóvel encontrado' : 'imóveis encontrados' }}
          <template v-if="!categoria"> {{ purposeLabel(filters.purpose) }}</template>
        </p>
        <ul v-if="etiquetas.length" class="ed-etqs" aria-label="Filtros ativos">
          <li v-for="e in etiquetas" :key="e.chave">
            <button class="ed-etq" type="button" @click="e.tirar()">
              <span class="sr-only">Remover filtro </span>{{ e.rotulo }}
            </button>
          </li>
          <li v-if="etiquetas.length > 1">
            <button class="ed-etq-tudo" type="button" @click="limpar"><span class="ed-lnk">Limpar tudo</span></button>
          </li>
        </ul>
      </div>

      <ul
        v-if="lista.length"
        ref="grade"
        class="ed-rg"
        :class="[`ed-rg--tres-${abertura.tres}`, `ed-rg--duas-${abertura.duas}`]"
      >
        <li v-for="(c, i) in lote.visiveis" :key="c.id">
          <LayoutEditorialCartao
            :property="c"
            :prioridade="i < 2"
            :abertura="i === 0 ? abertura : null"
            :sem-cidade="semCidade"
            :revela="i > 2"
          />
        </li>
      </ul>

      <!-- Botão, e não rolagem infinita: o formulário logo abaixo precisa
           continuar ao alcance (mesmo motivo da Vitrine). -->
      <div v-if="lote.restantes" class="ed-mais">
        <button class="ed-btn ed-btn--dark" type="button" @click="verMais">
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

      <div v-if="intro.length" class="ed-texto">
        <p v-for="(p, i) in intro" :key="i">{{ p }}</p>
      </div>

      <div class="ed-fecho">
        <div class="ed-lead-bloco">
          <LeadForm
            source="catalog_footer"
            :lead-type="seekingTypeFor(filters.purpose)"
            :title="lista.length ? 'Ainda não encontrou o imóvel ideal?' : 'Não encontrou? A gente procura para você'"
            intro="Conte o que você procura e a gente avisa quando aparecer."
            note-placeholder="O que você procura? (opcional)"
            submit-label="Quero que procurem para mim"
            ok-message="Recebemos! Assim que aparecer algo com esse perfil, a gente te chama."
            :build-message="composeEmptyMessage"
            :heading-level="2"
          />
        </div>

        <nav v-if="irmas.length" class="ed-irmas" aria-label="Outras listagens">
          <span>Explore também</span>
          <NuxtLink v-for="l in irmas" :key="l.to" class="ed-lnk" :to="l.to">{{ l.label }}</NuxtLink>
        </nav>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ed-bh {
  padding: 16px 0 20px;
}
.ed-trilha {
  font-size: 14px;
  color: var(--ed-muted);
}
.ed-trilha a {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  color: inherit;
  text-underline-offset: 4px;
}
.ed-bh-in {
  display: grid;
  gap: 16px;
  margin-top: 4px;
}
.ed-bh h1 {
  margin: 0;
  font-size: clamp(32px, 4.2vw, 52px);
  text-wrap: balance;
  line-height: 1.04;
  letter-spacing: -0.015em;
}
@media (min-width: 700px) {
  .ed-bh {
    padding: 24px 0 24px;
  }
  .ed-bh-in {
    grid-template-columns: 1fr auto;
    align-items: end;
    gap: 40px;
  }
  .ed-bh .ed-seg {
    min-width: 260px;
  }
}

/* ---------- Barra de filtros ---------- */
.ed-flt {
  position: sticky;
  top: var(--ed-hh);
  z-index: 20;
  background: var(--ed-paper);
  border-block: 1px solid var(--ed-line);
}
.ed-flt-in {
  display: flex;
  align-items: stretch;
}
.ed-f {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.ed-f label {
  font-size: 12px;
  font-weight: 600;
  color: var(--ed-muted);
}
/* Sem largura própria, o `<select>` toma a da opção mais longa: um nome de
   condomínio comprido o fazia invadir o campo vizinho e sair da tela no celular. */
.ed-f select {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 0 4px;
  border: 0;
  border-bottom: 1px solid var(--ed-field);
  border-radius: 0;
  background-color: transparent;
  font: 600 15px var(--font-body);
}
/* Sombra interna, e não borda mais grossa: a borda empurraria o texto 1px. */
.ed-f.ativo select {
  border-color: var(--brand);
  box-shadow: inset 0 -1px 0 var(--brand);
}
.ed-f.ativo label {
  color: var(--brand);
}

@media (min-width: 900px) {
  .ed-flt-in {
    align-items: flex-end;
    gap: 24px;
    padding-block: 12px;
  }
  .ed-gaveta {
    flex: 1;
    min-width: 0;
  }
  .ed-flt-form {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 24px;
  }
  .ed-f--ord {
    flex: 0 0 180px;
  }
  .ed-flt-abrir,
  .ed-flt-fundo,
  .ed-gaveta-topo,
  .ed-gaveta-pe {
    display: none;
  }
}

/* ---------- Barra e gaveta no celular ---------- */
@media (max-width: 899.98px) {
  .ed-flt {
    transition: z-index 0s 0.22s;
  }
  /* A gaveta mora dentro da barra, que cria a própria pilha: sem subir a barra
     inteira, o cabeçalho ficaria por cima do fundo escurecido. */
  .ed-flt--aberta {
    z-index: 70;
    transition: none;
  }
  .ed-flt-in {
    height: 52px;
  }
  .ed-flt-abrir {
    flex: 1 1 0;
    padding: 0 20px 0 0;
    border: 0;
    border-right: 1px solid var(--ed-line);
    background: transparent;
    color: var(--ed-ink);
    font: 600 15px var(--font-body);
    text-align: left;
    cursor: pointer;
  }
  /* Para dentro: a barra encosta no cabeçalho, que cortava o contorno de fora. */
  .ed-flt :is(.ed-flt-abrir, .ed-f--ord select):focus-visible {
    outline-offset: -4px;
    border-radius: 0;
  }
  .ed-f--ord {
    flex: 1 1 0;
    padding-left: 16px;
  }
  .ed-f--ord label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .ed-f--ord select {
    height: 52px;
    border: 0;
  }
  .ed-flt-fundo {
    position: fixed;
    inset: 0;
    background: rgba(10, 14, 12, 0.55);
    visibility: hidden;
    opacity: 0;
    transition:
      opacity 0.22s,
      visibility 0s 0.22s;
  }
  .ed-gaveta {
    position: fixed;
    inset: auto 0 0;
    display: flex;
    flex-direction: column;
    max-height: 88dvh;
    background: var(--ed-paper);
    visibility: hidden;
    translate: 0 100%;
    transition:
      translate 0.22s ease-in,
      visibility 0s 0.22s;
  }
  .ed-flt--aberta .ed-flt-fundo {
    visibility: visible;
    opacity: 1;
    transition: opacity 0.28s;
  }
  .ed-flt--aberta .ed-gaveta {
    visibility: visible;
    translate: none;
    transition: translate 0.28s var(--ed-ease);
  }
  .ed-gaveta-topo {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 20px;
    border-bottom: 1px solid var(--ed-line);
  }
  .ed-gaveta-topo b {
    font-size: 24px;
  }
  .ed-gaveta-fechar {
    min-height: 44px;
    padding: 0 0 0 16px;
    border: 0;
    background: transparent;
    color: var(--ed-ink);
    font: 600 15px var(--font-body);
    text-decoration: underline;
    text-underline-offset: 4px;
    cursor: pointer;
  }
  .ed-flt-form {
    display: grid;
    gap: 20px;
    padding: 20px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* 16px: abaixo disso o Safari do iPhone aproxima a página ao tocar no campo. */
  .ed-flt-form select {
    min-height: 48px;
    font-size: 16px;
  }
  .ed-gaveta-pe {
    display: grid;
    padding: 12px 20px calc(16px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--ed-line);
  }
}

/* ---------- Contagem e etiquetas ---------- */
.ed-res {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 20px;
  min-height: 44px;
  padding-top: 12px;
  /* Cabeçalho e barra de filtros são fixos: sem a folga, "ir ao topo da lista"
     parava com a contagem escondida atrás deles. */
  scroll-margin-top: calc(var(--ed-hh) + 52px);
}
@media (min-width: 900px) {
  .ed-res {
    scroll-margin-top: calc(var(--ed-hh) + 88px);
  }
}
.ed-cnt {
  margin: 0;
  color: var(--ed-muted);
}
.ed-cnt b {
  display: inline-block;
  color: var(--ed-ink);
  font-variant-numeric: tabular-nums;
}
.ed-n-enter-active,
.ed-n-leave-active {
  transition:
    opacity 0.13s,
    translate 0.13s;
}
.ed-n-enter-from {
  opacity: 0;
  translate: 0 6px;
}
.ed-n-leave-to {
  opacity: 0;
  translate: 0 -6px;
}
.ed-etqs {
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
/* O botão tem 44px de alvo e a etiqueta desenhada, 32: a caixa visível é o
   `::before`, para uma fileira delas não virar um bloco pesado. */
.ed-etq {
  position: relative;
  isolation: isolate;
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 12px;
  border: 0;
  background: transparent;
  color: var(--ed-ink);
  font: 600 13px var(--font-body);
  cursor: pointer;
}
.ed-etq::before {
  content: '';
  position: absolute;
  inset: 6px 0;
  z-index: -1;
  border: 1px solid var(--ed-ink);
  transition: background-color 0.2s;
}
.ed-etq::after {
  content: '';
  width: 9px;
  height: 9px;
  margin-left: 9px;
  background:
    linear-gradient(45deg, transparent 44%, currentColor 44% 56%, transparent 56%),
    linear-gradient(-45deg, transparent 44%, currentColor 44% 56%, transparent 56%);
}
.ed-etq-tudo {
  min-height: 44px;
  padding: 0 8px;
  border: 0;
  background: transparent;
  color: var(--ed-ink);
  font: 600 13px var(--font-body);
  cursor: pointer;
}
@media (hover: hover) {
  .ed-etq:hover {
    color: #fff;
  }
  .ed-etq:hover::before {
    background: var(--ed-ink);
  }
}

/* ---------- Grade ---------- */
.ed-rg {
  display: grid;
  gap: 48px 32px;
  margin: 0;
  padding: 12px 0 clamp(48px, 7vw, 96px);
  list-style: none;
}
@media (min-width: 700px) and (max-width: 1099.98px) {
  .ed-rg {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    row-gap: 56px;
  }
  .ed-rg--duas-linha > :first-child {
    grid-column: 1 / -1;
  }
}
/* Seis trilhas para três colunas: é o que deixa dois cartões dividirem a linha ao meio. */
@media (min-width: 1100px) {
  .ed-rg {
    grid-template-columns: repeat(6, minmax(0, 1fr));
    row-gap: 56px;
  }
  .ed-rg > li {
    grid-column: span 2;
  }
  .ed-rg--tres-quadro > :first-child {
    grid-column: span 4;
    grid-row: span 2;
  }
  .ed-rg--tres-linha > :first-child {
    grid-column: 1 / -1;
  }
  .ed-rg--tres-dupla > :nth-child(-n + 2) {
    grid-column: span 3;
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
.ed-texto {
  max-width: 65ch;
  padding: 32px 0;
  border-top: 1px solid var(--ed-line);
}
.ed-texto p {
  margin: 0 0 14px;
  font-size: 17px;
  line-height: 1.65;
  color: var(--ed-muted);
}
.ed-fecho {
  display: grid;
  gap: 40px;
  padding: 24px 0 clamp(64px, 9vw, 120px);
}
@media (min-width: 900px) {
  .ed-fecho {
    grid-template-columns: minmax(0, 560px) minmax(0, 1fr);
    gap: 80px;
    align-items: start;
  }
}
.ed-lead-bloco {
  padding: 24px;
  background: #fff;
  border: 1px solid var(--ed-line);
}
.ed-irmas {
  display: grid;
  justify-items: start;
  gap: 4px;
}
.ed-irmas span {
  margin-bottom: 8px;
  color: var(--ed-muted);
  font-weight: 600;
}
/* O `padding` dá a área de toque; a linha do link sobe junto para não descolar do texto. */
.ed-irmas a {
  padding: 10px 0;
  color: inherit;
  background-position: 0 calc(100% - 6px);
}
</style>
