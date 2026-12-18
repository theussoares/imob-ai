<script setup lang="ts">
import type { Property, PropertyCard } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import { formatPropertyCode } from '~~/shared/utils/property-specs'
import { neighborhoodMapsLink } from '~~/shared/utils/address'
import { similarProperties } from '~~/shared/utils/similar-properties'
import { trilhaDoImovel } from '~~/shared/utils/property-trilha'

/**
 * Ficha do imóvel ATIVO no Portal. O imóvel encerrado (410) é o mesmo nos três
 * layouts e não passa por aqui.
 *
 * Só campos de `Property`: nada de condomínio/IPTU nem "valor total do aluguel"
 * (dado novo, fase 2). Mapa: apenas o link "Abrir no Google Maps" do bairro, sem
 * o iframe — o que a ficha da Vitrine embute custa JavaScript de terceiro, e o
 * link já faz o que a pessoa quer (no celular abre o app).
 *
 * SEO (title, canônico, JSON-LD): da página, via `useImovelAtivoSeo`. Aqui só
 * a trilha visível, pela mesma `trilhaDoImovel` do BreadcrumbList.
 *
 * Um único `<h1>`: o título. O preço é destaque visual, não título.
 */
const props = defineProps<{ property: Property }>()

const route = useRoute()
const router = useRouter()
const tenant = useTenant()
const requestFetch = useRequestFetch()
const { whatsappLink, telLink } = useContact()
const p = props.property
const aluguel = p.purpose === 'aluguel'
const classificados = computed(() => tenant.value?.classificados === true)
const code = computed(() => String(route.params.codigo))

const trilha = trilhaDoImovel(p)

// Abertura do anúncio (no-op fora do tenant dos classificados). O servidor deduplica por visitante e dia.
const rastreio = useClassificadosRastreio()
onMounted(() => rastreio.abertura(p.code))

const local = [p.neighborhood, p.city].filter(Boolean).join(', ')
const mapaLink = neighborhoodMapsLink(p)

function voltar() {
  if (import.meta.client && window.history.state?.back) router.back()
  else navigateTo(trilha.href)
}

// Semelhantes: mesma estratégia do ImovelAtivo — servidor decide, o catálogo em
// cache (se já estiver carregado) evita a requisição, e falha vira lista vazia.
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

const cartaoContato = ref<HTMLElement | null>(null)
</script>

<template>
  <div class="pl-i">
    <div class="pl-wrap">
      <div class="pl-topo">
        <a href="/" class="pl-voltar" @click.prevent="voltar">← Voltar</a>
        <nav class="pl-mig" aria-label="Trilha de navegação">
          <NuxtLink to="/">Início</NuxtLink>
          <span aria-hidden="true">›</span>
          <NuxtLink :to="trilha.href">{{ trilha.label }}</NuxtLink>
          <span aria-hidden="true">›</span>
          <span aria-current="page">{{ formatPropertyCode(p.code) }}</span>
        </nav>
      </div>

      <PropertyGallery :images="p.images" :title="p.title" />

      <div class="pl-det">
        <article class="pl-main">
          <header class="pl-cab">
            <div class="pl-selos">
              <ClassificadosSeloAnuncio v-if="classificados" />
              <span class="pl-selo">{{ aluguel ? 'Para alugar' : 'À venda' }}</span>
              <span class="pl-selo claro">{{ formatPropertyCode(p.code) }}</span>
              <span v-if="p.highStandard" class="pl-selo claro">Alto padrão</span>
            </div>
            <h1>{{ PROPERTY_TYPE_LABELS[p.type] }}{{ p.neighborhood ? ' em ' + p.neighborhood : '' }}</h1>
            <p v-if="local" class="pl-loc">
              <AppIcon name="pin" />{{ local }}<template v-if="p.state"> · {{ p.state }}</template>
            </p>
            <p class="pl-preco">{{ formatBRL(p.price) }}<small v-if="aluguel"> /mês</small></p>
          </header>

          <PropertySpecs :property="p" variant="detail" class="pl-specs" />

          <section v-if="p.description" class="pl-blk">
            <h2>Sobre o imóvel</h2>
            <!-- pre-line: a descrição vem de um textarea, e sem isto os parágrafos do corretor viram um bloco só. -->
            <p class="pl-desc">{{ p.description }}</p>
          </section>

          <section v-if="p.features.length" class="pl-blk">
            <h2>Diferenciais</h2>
            <ul class="pl-feats">
              <li v-for="f in p.features" :key="f"><AppIcon name="check" />{{ f }}</li>
            </ul>
          </section>

          <section v-if="mapaLink" class="pl-blk">
            <h2>Localização</h2>
            <p class="pl-desc">
              Bairro {{ p.neighborhood }}. O endereço exato é informado pelo {{ classificados ? 'anunciante' : 'corretor' }}.
            </p>
            <a class="pl-mapa" :href="mapaLink" target="_blank" rel="noopener">
              <AppIcon name="pin" /> Abrir o bairro no Google Maps
            </a>
          </section>

          <ClassificadosDenunciarAnuncio v-if="classificados" :code="p.code" />
        </article>

        <aside class="pl-side">
          <div ref="cartaoContato" class="pl-box">
            <p class="pl-box-preco">{{ formatBRL(p.price) }}<small v-if="aluguel"> /mês</small></p>
            <!-- Classificados: o número do anunciante nunca vai para o HTML. O link leva ao redirect do servidor, que conta o clique. -->
            <a
              v-if="classificados"
              class="pl-wa"
              :href="`/api/classificados/contato/${encodeURIComponent(p.code)}?o=imovel`"
              target="_blank"
              rel="nofollow noopener"
            >
              <AppIcon name="wa" /> Falar com o dono no WhatsApp
            </a>
            <a
              v-else
              class="pl-wa"
              :href="whatsappLink(p)"
              :data-imovel="p.code"
              data-wa-origem="imovel"
              target="_blank"
              rel="noopener"
            >
              <AppIcon name="wa" /> Tenho interesse
            </a>
            <a v-if="tenant?.phone && !classificados" class="pl-tel" :href="telLink()">
              <AppIcon name="phone" /> Ligar para a imobiliária
            </a>
            <!-- Sem formulário nos classificados: o lead iria para a plataforma, e quem atende é o dono do anúncio. -->
            <template v-if="!classificados">
              <hr />
              <LeadForm :property-code="p.code" source="property_page" :heading-level="2" secondary />
            </template>
            <p v-if="tenant?.creci" class="pl-creci">CRECI {{ tenant.creci }}</p>
          </div>
        </aside>
      </div>

      <section v-if="semelhantes.length" class="pl-sim" aria-labelledby="pl-sim-t">
        <h2 id="pl-sim-t">Parecidos com este</h2>
        <ul>
          <li v-for="(s, i) in semelhantes" :key="s.id"><LayoutPortalCartao :property="s" :index="i + 10" /></li>
        </ul>
      </section>
    </div>

    <PropertyStickyCta :property="p" :contact-card="cartaoContato" />
  </div>
</template>

<style scoped>
.pl-i {
  padding: 8px 0 40px;
}
@media (max-width: 899px) {
  .pl-i {
    padding-bottom: calc(88px + env(safe-area-inset-bottom));
  }
}
.pl-topo {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 18px;
  padding: 8px 0;
}
.pl-voltar {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--pl-ink2);
  font-weight: 600;
  text-decoration: none;
}
.pl-mig {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--pl-ink3);
}
.pl-mig a {
  color: var(--pl-ink-brand);
  font-weight: 600;
  text-decoration: none;
}
.pl-i :focus-visible {
  outline: 2px solid var(--pl-primary);
  outline-offset: 2px;
}
.pl-det {
  display: grid;
  gap: 24px;
  padding: 20px 0 10px;
}
/* Item de grid não encolhe abaixo do conteúdo; sem isto a tira de miniaturas da galeria estoura a tela. */
.pl-det > * {
  min-width: 0;
}
@media (min-width: 1000px) {
  .pl-det {
    grid-template-columns: minmax(0, 1fr) 360px;
    gap: 32px;
    align-items: start;
  }
}
.pl-selos {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}
.pl-selo {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 700;
  background: var(--pl-primary);
  color: #fff;
}
.pl-selo.claro {
  background: #fff;
  color: var(--pl-ink);
  border: 1px solid var(--pl-line);
}
.pl-cab h1 {
  margin: 0;
  font-size: clamp(22px, 3.4vw, 30px);
  letter-spacing: -0.025em;
  line-height: 1.15;
}
.pl-loc {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 6px 0 0;
  color: var(--pl-ink2);
}
.pl-loc svg {
  width: 16px;
  height: 16px;
}
.pl-preco {
  margin: 14px 0 0;
  font-size: clamp(30px, 5vw, 40px);
  font-weight: 700;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
.pl-preco small {
  font-size: 16px;
  font-weight: 500;
  color: var(--pl-ink3);
}
.pl-specs {
  margin-top: 18px;
}
.pl-blk {
  margin-top: 28px;
}
.pl-blk h2 {
  margin: 0 0 10px;
  font-size: 19px;
  letter-spacing: -0.02em;
}
.pl-desc {
  margin: 0;
  max-width: 68ch;
  white-space: pre-line;
  color: var(--pl-ink2);
}
.pl-feats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 16px;
  margin: 0;
  padding: 0;
  list-style: none;
}
@media (min-width: 620px) {
  .pl-feats {
    grid-template-columns: repeat(3, 1fr);
  }
}
.pl-feats li {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}
.pl-feats svg {
  flex: none;
  width: 18px;
  height: 18px;
  color: var(--pl-primary);
}
.pl-mapa {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  margin-top: 6px;
  color: var(--pl-ink-brand);
  font-weight: 600;
}
.pl-mapa svg {
  width: 16px;
  height: 16px;
}
.pl-side {
  min-width: 0;
}
@media (min-width: 1000px) {
  .pl-side {
    position: sticky;
    top: 76px;
  }
}
.pl-box {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 18px;
  border: 1px solid var(--pl-line);
  border-radius: 12px;
  background: var(--pl-sf);
}
.pl-box hr {
  width: 100%;
  margin: 6px 0;
  border: 0;
  border-top: 1px solid var(--pl-line);
}
.pl-box-preco {
  margin: 0;
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
.pl-box-preco small {
  font-size: 14px;
  font-weight: 500;
  color: var(--pl-ink3);
}
.pl-wa,
.pl-tel {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 46px;
  padding: 0 16px;
  border-radius: var(--pl-r);
  font-weight: 600;
  text-decoration: none;
}
.pl-wa {
  background: var(--wa, #0d7539);
  color: #fff;
}
.pl-wa:hover {
  background: var(--wa-dark, #0a5f2e);
}
.pl-tel {
  border: 1px solid var(--pl-line2);
  color: var(--pl-ink);
  background: #fff;
}
.pl-creci {
  margin: 0;
  text-align: center;
  font-size: 12px;
  color: var(--pl-ink3);
}
.pl-sim {
  margin-top: 40px;
}
.pl-sim h2 {
  margin: 0 0 16px;
  font-size: 22px;
  letter-spacing: -0.02em;
}
.pl-sim ul {
  display: grid;
  gap: 14px;
  grid-template-columns: 1fr;
  margin: 0;
  padding: 0;
  list-style: none;
}
@media (min-width: 620px) {
  .pl-sim ul {
    grid-template-columns: 1fr 1fr;
  }
}
@media (min-width: 1100px) {
  .pl-sim ul {
    grid-template-columns: repeat(4, 1fr);
  }
}
</style>
