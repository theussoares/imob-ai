<script setup lang="ts">
import type { ListagemDoLayout } from '~~/shared/models/site-layout'
import { seekingTypeFor } from '~~/shared/models/lead'
import { CATALOG_QUERY_KEYS } from '~~/shared/utils/catalog-query'
import { loteDoCatalogo } from '~~/shared/utils/catalog-lote'
import {
  filtrarPortal,
  filtrosAtivos,
  filtrosPortalDaQuery,
  filtrosPortalVazios,
  ordenarPortal,
  resumoPorBairro,
  temDataDeCadastro,
  type FiltrosPortal,
} from '~~/shared/utils/portal-layout'

/**
 * Listagem (categoria e bairro) do layout Portal: filtros laterais, cartões com
 * as medidas em posição fixa e a alternância lista ⇄ visão por bairro.
 *
 * A PÁGINA é dona do que o robô lê (title, canônico, JSON-LD, 404/noindex) e
 * entrega `itens` sem filtro. Aqui só se desenha — e se filtra em memória, como
 * o resto do catálogo, sem requisição.
 *
 * Estado em `useState` com a `chave` da página, não `ref`: quem abriu um imóvel
 * e voltou precisa reencontrar filtros, lote e modo como deixou, e "Casas à
 * venda" não pode herdar o filtro de "Apartamentos à venda".
 *
 * A URL manda quando traz parâmetros da busca da home (`?tipo=casa&quartos=3`);
 * sem eles vale o que o `useState` guardou. Não espelhamos filtro de volta na
 * URL: a página indexável é a da rota, e cada tecla viraria entrada no
 * histórico.
 */
const props = defineProps<ListagemDoLayout>()

const route = useRoute()
const tenant = useTenant()

const f = useState<FiltrosPortal>(`${props.chave}:portal-filtros`, filtrosPortalVazios)
if (CATALOG_QUERY_KEYS.some((k) => k in route.query)) f.value = filtrosPortalDaQuery(route.query)
// Na categoria a finalidade é da rota; um `?finalidade=` colado na URL não pode zerar a lista.
if (props.categoria) f.value.finalidade = ''

const modo = useState<'lista' | 'bairros'>(`${props.chave}:portal-modo`, () => 'lista')
const lotes = useState(`${props.chave}:portal-lotes`, () => 1)

const naBairro = computed(() => props.bairro !== null)
const tipoFixo = computed(() => !!props.categoria?.type)
const aluguel = computed(() =>
  props.categoria ? props.categoria.purpose === 'aluguel' : f.value.finalidade === 'aluguel',
)

const filtrados = computed(() => ordenarPortal(filtrarPortal(props.itens, f.value), f.value.ordem))
const lote = computed(() => loteDoCatalogo(filtrados.value, lotes.value))
watch(
  f,
  () => {
    lotes.value = 1
  },
  { deep: true },
)

// ---- Rastreamento próprio (no-op fora do tenant dos classificados) ----
// Aparições: só os cartões visíveis, que o visitante teve a chance de ver. A busca só conta quando há filtro
// ativo: a lista pura da página não é uma busca. O composable faz o debounce e nunca guarda nada no aparelho.
const rastreio = useClassificadosRastreio()
onMounted(() => {
  watch(
    () => lote.value.visiveis.map((i) => i.code),
    (codigos) => rastreio.aparicoes(codigos),
    { immediate: true },
  )
  watch(
    f,
    () => {
      if (!ativos.value) return
      rastreio.busca(
        {
          purpose: props.categoria?.purpose ?? (f.value.finalidade || undefined),
          type: f.value.tipos.length === 1 ? f.value.tipos[0] : undefined,
          precoMax: f.value.precoMax || undefined,
          quartosMin: f.value.quartos || undefined,
        },
        filtrados.value.length,
      )
    },
    { deep: true },
  )
})

// Todos os bairros da página (menu de filtro) e os do RESULTADO (visão por bairro).
const bairrosDaPagina = computed(() => resumoPorBairro(props.itens))
const bairrosDoResultado = computed(() =>
  resumoPorBairro(filtrarPortal(props.itens, f.value, 'bairros')),
)
// Em bairro, venda e aluguel dividem a página: faixa de preço misturada não diz nada.
const podeVerPorBairro = computed(() => !naBairro.value && bairrosDaPagina.value.length > 1)

const ordens = computed(() => [
  { v: 'rel', t: 'Destaques primeiro' },
  ...(temDataDeCadastro(props.itens) ? [{ v: 'recente', t: 'Mais recentes' }] : []),
  { v: 'menor', t: 'Menor preço' },
  { v: 'maior', t: 'Maior preço' },
  { v: 'area', t: 'Maior área' },
])

const ativos = computed(() => filtrosAtivos(f.value))
const filtrosRef = ref<{ limpar: () => void } | null>(null)
function limpar() {
  filtrosRef.value?.limpar()
}

function escolherBairro(slug: string) {
  const i = f.value.bairros.indexOf(slug)
  if (i >= 0) f.value.bairros.splice(i, 1)
  else f.value.bairros.push(slug)
}
function verNaLista(slug: string) {
  escolherBairro(slug)
  modo.value = 'lista'
}

// ---- Gaveta de filtros (celular) ----
const aberta = ref(false)
const gaveta = ref<HTMLElement | null>(null)
const gatilho = ref<HTMLButtonElement | null>(null)
const fechar = ref<HTMLButtonElement | null>(null)

async function abrir() {
  aberta.value = true
  await nextTick()
  fechar.value?.focus()
}
function encerrar() {
  aberta.value = false
  gatilho.value?.focus()
}
// Foco preso: Tab e Shift+Tab giram dentro da gaveta; Esc fecha. Sem isto o Tab
// atravessa a lista por trás do painel e quem usa teclado se perde.
function aoTeclar(e: KeyboardEvent) {
  if (!aberta.value) return
  if (e.key === 'Escape') {
    e.preventDefault()
    encerrar()
    return
  }
  if (e.key !== 'Tab' || !gaveta.value) return
  const itens = [
    ...gaveta.value.querySelectorAll<HTMLElement>('button, input, select, a[href], [tabindex]:not([tabindex="-1"])'),
  ].filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null)
  if (!itens.length) return
  const primeiro = itens[0]!
  const ultimo = itens[itens.length - 1]!
  if (e.shiftKey && document.activeElement === primeiro) {
    e.preventDefault()
    ultimo.focus()
  } else if (!e.shiftKey && document.activeElement === ultimo) {
    e.preventDefault()
    primeiro.focus()
  }
}
// Rolagem da página travada com a gaveta aberta (só no celular, onde ela cobre a tela).
watch(aberta, (v) => {
  if (import.meta.client) document.documentElement.style.overflow = v ? 'hidden' : ''
})
onBeforeUnmount(() => {
  if (import.meta.client) document.documentElement.style.overflow = ''
})

// ---- Texto e captura ----
const introPadrao = computed(
  () =>
    `${props.itens.length} ${props.itens.length === 1 ? 'imóvel disponível' : 'imóveis disponíveis'}${tenant.value?.name ? ' na ' + tenant.value.name : ''}.`,
)
const purposeDoLead = computed(() =>
  props.categoria ? props.categoria.purpose : f.value.finalidade || 'venda',
)
const mensagemVazia = (nota: string) =>
  [`Procura: ${props.titulo}`, nota.trim()].filter(Boolean).join('\n')
</script>

<template>
  <div class="pl-b">
    <div class="pl-wrap">
      <nav class="pl-mig" aria-label="Trilha de navegação">
        <NuxtLink to="/">Início</NuxtLink>
        <span aria-hidden="true">›</span>
        <span aria-current="page">{{ titulo }}</span>
      </nav>

      <header class="pl-cab">
        <h1>{{ titulo }}</h1>
        <template v-if="intro.length">
          <p v-for="(par, i) in intro" :key="i">{{ par }}</p>
        </template>
        <p v-else>{{ introPadrao }}</p>
      </header>

      <div class="pl-layout">
        <div v-if="aberta" class="pl-veu" @click="encerrar" />
        <aside
          id="pl-filtros"
          ref="gaveta"
          class="pl-aside"
          :class="{ aberta }"
          :role="aberta ? 'dialog' : undefined"
          :aria-modal="aberta ? 'true' : undefined"
          aria-label="Filtros"
          @keydown="aoTeclar"
        >
          <div class="pl-aside-h">
            <h2>Filtros</h2>
            <button v-if="ativos" type="button" class="pl-limpar" @click="limpar">Limpar</button>
            <button ref="fechar" type="button" class="pl-x" aria-label="Fechar filtros" @click="encerrar">
              <AppIcon name="close" />
            </button>
          </div>
          <LayoutPortalFiltros
            ref="filtrosRef"
            :filtros="f"
            :itens="itens"
            :bairros="bairrosDaPagina"
            :esconder-finalidade="!naBairro"
            :esconder-tipo="tipoFixo"
            :esconder-bairro="naBairro"
          />
          <div class="pl-aside-f">
            <button type="button" class="pl-ver" @click="encerrar">
              Ver {{ filtrados.length }} {{ filtrados.length === 1 ? 'imóvel' : 'imóveis' }}
            </button>
          </div>
        </aside>

        <section class="pl-res" aria-label="Resultados">
          <div class="pl-tool">
            <button
              ref="gatilho"
              type="button"
              class="pl-btn-filtros"
              aria-haspopup="dialog"
              aria-controls="pl-filtros"
              :aria-expanded="aberta"
              @click="abrir"
            >
              Filtros<span v-if="ativos" class="pl-bolha">{{ ativos }}</span>
            </button>
            <p class="pl-cont" role="status" aria-live="polite">
              <b>{{ filtrados.length }}</b> {{ filtrados.length === 1 ? 'imóvel encontrado' : 'imóveis encontrados' }}
            </p>
            <label class="pl-sr" for="pl-ordem">Ordenar</label>
            <select id="pl-ordem" v-model="f.ordem" class="pl-ordem">
              <option v-for="o in ordens" :key="o.v" :value="o.v">{{ o.t }}</option>
            </select>
            <div v-if="podeVerPorBairro" class="pl-modo" role="group" aria-label="Modo de visualização">
              <button type="button" :aria-pressed="modo === 'lista'" @click="modo = 'lista'">Lista</button>
              <button type="button" :aria-pressed="modo === 'bairros'" @click="modo = 'bairros'">Por bairro</button>
            </div>
          </div>

          <LayoutPortalVisaoBairros
            v-if="modo === 'bairros' && podeVerPorBairro"
            :bairros="bairrosDoResultado"
            :selecionados="f.bairros"
            :aluguel="aluguel"
            @escolher="verNaLista"
          />

          <template v-else>
            <ul v-if="filtrados.length" class="pl-lista">
              <li v-for="(p, i) in lote.visiveis" :key="p.id">
                <LayoutPortalCartao :property="p" :index="i" variante="linha" />
              </li>
            </ul>

            <div v-if="lote.restantes" class="pl-mais">
              <button type="button" @click="lotes++">
                Ver mais {{ lote.proximoLote }} {{ lote.proximoLote === 1 ? 'imóvel' : 'imóveis' }}
              </button>
              <p aria-live="polite">Mostrando {{ lote.visiveis.length }} de {{ filtrados.length }}</p>
            </div>
            <CatalogoLinksRestantes :itens="lote.ocultos" />

            <div v-if="!filtrados.length" class="pl-vazio">
              <h2>Nenhum imóvel com esses filtros</h2>
              <p>Tente ampliar a faixa de valor ou remover algum filtro.</p>
              <button v-if="ativos" type="button" class="pl-ver" @click="limpar">Limpar filtros</button>
              <div class="pl-lead">
                <LazyLeadForm
                  source="catalog_empty"
                  :lead-type="seekingTypeFor(purposeDoLead)"
                  title="Não encontrou? A gente procura pra você"
                  note-placeholder="O que você procura? (opcional)"
                  submit-label="Quero que procurem pra mim"
                  ok-message="Recebemos! Assim que aparecer algo com esse perfil, a gente te chama. ✅"
                  :build-message="mensagemVazia"
                />
              </div>
            </div>
          </template>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pl-b {
  padding-bottom: 8px;
}
.pl-mig {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 14px 0 6px;
  font-size: 13px;
  color: var(--pl-ink3);
}
.pl-mig a {
  color: var(--pl-ink-brand);
  font-weight: 600;
  text-decoration: none;
}
.pl-cab h1 {
  margin: 4px 0 6px;
  font-size: clamp(22px, 3.4vw, 30px);
  letter-spacing: -0.025em;
  line-height: 1.15;
}
.pl-cab p {
  margin: 0 0 6px;
  max-width: 72ch;
  color: var(--pl-ink2);
}
.pl-layout {
  display: grid;
  gap: 16px;
  padding: 12px 0;
}
.pl-res {
  min-width: 0;
}

/* Filtros: gaveta em tela cheia no celular, coluna fixa no desktop. */
.pl-aside {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: flex;
  flex-direction: column;
  overflow: auto;
  background: var(--pl-sf);
  transform: translateY(100%);
  visibility: hidden;
  transition:
    transform 0.25s ease,
    visibility 0.25s;
}
.pl-aside.aberta {
  transform: none;
  visibility: visible;
}
.pl-veu {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(15, 20, 22, 0.5);
}
.pl-aside-h {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  background: var(--pl-sf);
  border-bottom: 1px solid var(--pl-line);
}
.pl-aside-h h2 {
  margin: 0 auto 0 0;
  font-size: 16px;
}
.pl-limpar {
  border: 0;
  background: none;
  color: var(--pl-ink-brand);
  font: inherit;
  font-weight: 600;
  text-decoration: underline;
  min-height: 40px;
}
.pl-x {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: 1px solid var(--pl-line);
  border-radius: var(--pl-r);
  background: var(--pl-sf);
}
.pl-aside-f {
  position: sticky;
  bottom: 0;
  margin-top: auto;
  padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
  background: var(--pl-sf);
  border-top: 1px solid var(--pl-line);
}
.pl-ver {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 44px;
  padding: 0 18px;
  border: 0;
  border-radius: var(--pl-r);
  background: var(--pl-primary);
  color: #fff;
  font: inherit;
  font-weight: 600;
}
.pl-aside :focus-visible,
.pl-b :focus-visible {
  outline: 2px solid var(--pl-primary);
  outline-offset: 2px;
}

.pl-tool {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}
.pl-btn-filtros {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 14px;
  border: 1px solid var(--pl-line2);
  border-radius: var(--pl-r);
  background: var(--pl-sf);
  font: inherit;
  font-weight: 600;
  color: var(--pl-ink);
}
.pl-bolha {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 10px;
  background: var(--pl-primary);
  color: #fff;
  font-size: 12px;
}
.pl-cont {
  margin: 0 auto 0 0;
  flex: 1;
  min-width: 140px;
  font-size: 15px;
  color: var(--pl-ink2);
}
.pl-cont b {
  color: var(--pl-ink);
  font-size: 16px;
  font-variant-numeric: tabular-nums;
}
.pl-ordem {
  height: 40px;
  padding: 0 10px;
  border: 1px solid var(--pl-line2);
  border-radius: var(--pl-r);
  background: #fff;
  font: inherit;
  font-size: 15px;
}
.pl-modo {
  display: inline-flex;
  border: 1px solid var(--pl-line);
  border-radius: var(--pl-r);
  overflow: hidden;
  background: var(--pl-sf);
}
.pl-modo button {
  height: 40px;
  padding: 0 14px;
  border: 0;
  background: none;
  font: inherit;
  font-weight: 600;
  color: var(--pl-ink2);
}
.pl-modo button[aria-pressed='true'] {
  background: var(--pl-tint2);
  color: var(--pl-ink-brand);
}
.pl-lista {
  display: grid;
  gap: 14px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.pl-mais {
  display: grid;
  place-items: center;
  gap: 8px;
  padding: 18px 0;
  color: var(--pl-ink2);
  font-size: 14px;
}
.pl-mais p {
  margin: 0;
}
.pl-mais button {
  height: 44px;
  padding: 0 22px;
  border: 1px solid var(--pl-line2);
  border-radius: var(--pl-r);
  background: var(--pl-sf);
  font: inherit;
  font-weight: 600;
}
.pl-vazio {
  padding: 32px 18px;
  border: 1px dashed var(--pl-line2);
  border-radius: var(--pl-r);
  background: var(--pl-sf);
  text-align: center;
}
.pl-vazio h2 {
  margin: 0 0 6px;
  font-size: 18px;
}
.pl-vazio p {
  margin: 0 0 14px;
  color: var(--pl-ink2);
}
.pl-vazio .pl-ver {
  width: auto;
}
.pl-lead {
  max-width: 460px;
  margin: 22px auto 0;
  text-align: left;
}

/* O painel lateral existe a partir daqui; abaixo é gaveta. */
@media (min-width: 1024px) {
  .pl-layout {
    grid-template-columns: 280px 1fr;
    align-items: start;
  }
  .pl-aside {
    position: sticky;
    top: 76px;
    z-index: auto;
    max-height: calc(100dvh - 92px);
    border: 1px solid var(--pl-line);
    border-radius: var(--pl-r);
    transform: none;
    visibility: visible;
    transition: none;
  }
  .pl-aside-f,
  .pl-x,
  .pl-btn-filtros,
  .pl-veu {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pl-aside {
    transition: none;
  }
}
</style>
