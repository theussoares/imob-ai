<script setup lang="ts">
import { teaserPublicavel } from "~~/shared/utils/premium-site";
import type { PropertyCard } from "~~/shared/models/property";
import { createCatalogFilters } from "~/composables/useCatalog";
import {
  buildSearchLeadMessage,
  searchCriteriaParts,
} from "~~/shared/utils/search-lead";
import { seekingTypeFor } from "~~/shared/models/lead";
import { homeOgImage, homeOgUrl } from "~~/shared/utils/og-image";
import {
  qualifyingCategories,
  categorySlug,
  categoryLabel,
  allCategories,
} from "~~/shared/utils/category";
import { allNeighborhoods, qualifyingNeighborhoods } from "~~/shared/utils/neighborhood";
import { numerosDaCarteira, numerosExibidos } from "~~/shared/utils/site-numeros";
import { realEstateAgentJsonLd } from "~~/shared/utils/tenant-jsonld";
import { loteDoCatalogo } from "~~/shared/utils/catalog-lote";
import { resolveSeoText } from "~~/shared/utils/seo-pages";
import { homeSeoPadrao } from "~~/shared/utils/seo-padrao";
import {
  CATALOG_QUERY_KEYS,
  catalogFiltersFromQuery,
  catalogFiltersToQuery,
} from "~~/shared/utils/catalog-query";

const tenant = useTenant();
const marca = useMarca();
const { data: avaliacoes } = useAvaliacoes();
const requestUrl = useRequestURL();

// Domínio-raiz da plataforma -> landing da Moradi (sem catálogo/tenant). O
// layout é escolhido em middleware/landing.ts: no setup, a troca chega tarde
// demais no SSR e quebra a hidratação.
definePageMeta({ middleware: "landing" });
const platformRoot = useState("platformRoot", () => false);

const { data: properties } = await useCatalogCards({ vazio: platformRoot.value });

const list = computed(() => properties.value ?? []);
// useState (não reactive local): sobrevive à navegação SPA (voltar do /{slug}/{codigo}
// mantém filtro), mas reseta num reload de verdade — e é seguro em SSR (isolado por
// requisição, ao contrário de um objeto solto no escopo do módulo).
const filters = useState("catalog-filters", createCatalogFilters).value;
const { filtered, reset } = useCatalog(list, filters);

/**
 * A URL manda quando traz filtro; quando não traz, vale o que o `useState`
 * guardou. Assim um link recebido abre já filtrado, e quem volta de um imóvel
 * (URL sem query, se a pessoa entrou pela home limpa) encontra a lista como
 * deixou.
 *
 * `replace`, não `push`: cada tecla no campo de busca empilharia uma entrada no
 * histórico, e o "voltar" passaria a desfazer letra por letra em vez de levar
 * para a página anterior.
 */
const route = useRoute();
const router = useRouter();
const daUrl = catalogFiltersFromQuery(route.query);
if (Object.keys(daUrl).length) Object.assign(filters, createCatalogFilters(), daUrl);

function espelharNaUrl(query: Record<string, string>) {
  const resto = Object.fromEntries(
    Object.entries(route.query).filter(
      ([k]) => !(CATALOG_QUERY_KEYS as readonly string[]).includes(k),
    ),
  );
  router.replace({ query: { ...resto, ...query } });
}
watch(() => catalogFiltersToQuery(filters), espelharNaUrl, { deep: true });
// No mount, não no setup: no SSR um `replace` viraria redirect. Cobre quem
// volta para `/` com filtros guardados — sem isto a URL ficaria limpa até a
// próxima mudança, e copiar o link naquele momento perderia a busca.
onMounted(() => espelharNaUrl(catalogFiltersToQuery(filters)));

/**
 * Quantos lotes de card a home já revelou.
 *
 * `useState` pelo mesmo motivo dos filtros logo acima: quem abriu o 40º imóvel
 * e voltou precisa encontrar a lista como deixou. Um `ref` local resetaria na
 * volta e o card que a pessoa acabou de ver teria sumido da página.
 */
const lotes = useState("catalog-lotes", () => 1);
const lote = computed(() => loteDoCatalogo(filtered.value, lotes.value));

/**
 * Trocar de filtro recomeça do primeiro lote.
 *
 * Sem isto, quem expandiu até 48 e depois mexeu no filtro recebe outra parede
 * de cards — e o corte deixa de existir na prática a partir da primeira
 * interação. Vale também para a ordenação: pedir "menor preço" e continuar
 * olhando 48 resultados esconde justamente o que a pessoa pediu para ver
 * primeiro.
 */
watch(filters, () => {
  lotes.value = 1;
});

// ---- Captura de quem filtrou e não achou nada ----
// Devolve os critérios em voz para a pessoa: mostrar que entendemos o pedido é o
// que faz ela confiar que vale deixar o contato.
const searchEcho = computed(() => {
  const partes = searchCriteriaParts(filters);
  const verbo = filters.purpose === "aluguel" ? "alugar" : "comprar";
  // A intenção vem ANTES da lista: jogada no fim, ela caía depois do termo entre
  // aspas e a frase ficava ilegível justamente onde precisa convencer.
  return partes.length
    ? `Já sabemos o que você procura para ${verbo}: ${partes.join(", ")}. Deixe seu contato que a gente avisa quando aparecer.`
    : `Deixe seu contato e conte o que procura — a gente avisa quando aparecer algo para ${verbo}.`;
});

// Passado ao LeadForm para que o formato da mensagem viva num lugar só.
const composeSearchMessage = (note: string) =>
  buildSearchLeadMessage(filters, note);

// Mesma captura, outra situação: aqui a pessoa VIU imóveis e nenhum serviu.
// Não cabe dizer "já sabemos o que você procura" — ela pode nem ter filtrado.
const browseEcho = computed(() => {
  const partes = searchCriteriaParts(filters);
  return partes.length
    ? `Se aparecer ${partes.join(", ")}, a gente te avisa.`
    : "Conte o que você procura e a gente avisa quando aparecer.";
});

// Categorias com inventário suficiente viram link aqui. Sem esses links as
// páginas existiriam mas ninguém — nem o rastreador — chegaria até elas. As de
// pretensão (/imoveis/a-venda e /imoveis/para-alugar) entram sempre, inclusive
// desindexadas: noindex,follow tira do índice, não da navegação.
const catLinks = computed(() => {
  const pretensoes = allCategories()
    .filter((c) => c.type === null)
    .map((c) => ({
      href: `/imoveis/${categorySlug(c)}`,
      label: `${categoryLabel(c)}${tenant.value?.city ? " em " + tenant.value.city : ""}`,
    }));
  const tipos = qualifyingCategories(list.value)
    .filter((c) => c.type !== null)
    .map((c) => ({
      href: `/imoveis/${categorySlug(c)}`,
      label: `${categoryLabel(c)}${tenant.value?.city ? " em " + tenant.value.city : ""}`,
    }));
  return [...pretensoes, ...tipos];
});

// Bairros com inventário suficiente viram link aqui, pelo mesmo motivo das
// categorias: sem link daqui, a página existe mas ninguém — nem o rastreador
// — chega até ela.
const hoodLinks = computed(() =>
  qualifyingNeighborhoods(list.value).map((h) => ({
    href: `/imoveis/bairro/${h.slug}`,
    label: `Imóveis em ${h.label}`,
  })),
);

// ---- Seções opcionais do site (fase 3) ----
// O valor já chega efetivo (ligada no /gestao E liberada): aqui só se lê.
const secoes = computed(() => tenant.value?.siteSections);

/** Contados da carteira pública, nunca digitados — ver `numerosDaCarteira`. */
const numeros = computed(() => numerosExibidos(numerosDaCarteira(list.value)));

/** Bairros da carteira, um por grupo (as grafias do mesmo bairro viram uma opção). */
const bairrosDaCarteira = computed(() =>
  [...allNeighborhoods(list.value)].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
);

/**
 * Selos da capa em tela cheia: os dois primeiros números e o CRECI. Selo com
 * número inventado ou "+ de 500 clientes felizes" não entra — o que está aqui
 * a pessoa confere rolando a página.
 */
const selosDaCapa = computed(() => [
  ...numeros.value.slice(0, 2).map((n) => `${n.valor.toLocaleString("pt-BR")} ${n.rotulo}`),
  ...(tenant.value?.creci ? [`CRECI ${tenant.value.creci}`] : []),
]);

/** "Quero alugar" só com imóvel para alugar: botão para lista vazia é promessa quebrada. */
const acoesDaCapa = computed(() => {
  const n = numerosDaCarteira(list.value);
  return [
    ...(n.aVenda ? [{ label: "Ver imóveis à venda", to: "/imoveis/a-venda" }] : []),
    ...(n.paraAlugar ? [{ label: "Quero alugar", to: "/imoveis/para-alugar" }] : []),
  ];
});

const resultsEl = ref<HTMLElement | null>(null);
function scrollToResults() {
  resultsEl.value?.scrollIntoView({ behavior: "smooth" });
}

// Sem texto próprio e sem cidade, o título e a descrição saem como sempre
// saíram (heroTitle e o fallback do app.vue); com cidade, o padrão passa a ser
// o do hub local, para a home também responder "imobiliária em <cidade>".
const homeSeoCidade = computed(() =>
  homeSeoPadrao(
    { name: marca.value || "Imóveis", city: tenant.value?.city ?? null, state: tenant.value?.state ?? null },
    list.value.length,
  ),
);
const homeSeo = computed(() =>
  resolveSeoText(
    tenant.value?.seoPages?.home,
    homeSeoCidade.value ?? {
      title: tenant.value?.heroTitle || "Imóveis à venda e para alugar",
      description:
        tenant.value?.heroSubtitle ||
        "Casas, apartamentos e terrenos à venda e para alugar. Fale direto com o corretor.",
    },
    list.value.length,
  ),
);

// Título próprio já vem completo: o `titleTemplate` do app.vue acrescentaria a
// marca de novo. `'%s'` no nível da página sobrepõe o do app (unhead resolve
// pelo mais específico); `undefined` deixa o do app valer.
useHead(() => ({ titleTemplate: homeSeo.value.titleProprio ? "%s" : undefined }));

// O `titleTemplate` do app.vue não se aplica ao og:title, então a marca entra à
// mão, como nas listagens (` · <marca>`). Só o título próprio do tenant vai
// como foi escrito: ele já decide se leva marca. Sem cidade o título padrão
// segue o texto legado "<marca> · Imóveis à venda e para alugar".
useSeoMeta({
  title: () => homeSeo.value.title,
  description: () => homeSeo.value.description,
  ogTitle: () =>
    homeSeo.value.titleProprio
      ? homeSeo.value.title
      : homeSeoCidade.value
        ? `${homeSeo.value.title}${marca.value ? " · " + marca.value : ""}`
        : `${marca.value || "Imóveis"} · Imóveis à venda e para alugar`,
  ogDescription: () =>
    homeSeoCidade.value || tenant.value?.seoPages?.home?.description
      ? homeSeo.value.description
      : tenant.value?.heroSubtitle || "Encontre o imóvel certo e fale direto com o corretor.",
});

// O app.vue já define um card padrão para toda página, mas ali a versão (`?v=`)
// só considera hero e logo. Aqui a lista de imóveis está em mãos, então o hash
// cobre também o caso do tenant sem hero e sem logo, cujo card sai da capa do
// imóvel em destaque: trocar esse destaque passa a furar o cache do WhatsApp.
useOgCard(() => ({
  url: homeOgUrl(requestUrl.origin, homeOgImage(tenant.value, list.value)),
  alt: tenant.value?.name || undefined,
}));

useHead(() => ({
  link: [{ rel: "canonical", href: requestUrl.origin + "/" }],
}));

const orgJsonLd = computed(() =>
  tenant.value
    ? { "@context": "https://schema.org", ...realEstateAgentJsonLd(tenant.value, requestUrl.origin) }
    : null,
);

useHead(() => ({
  script: platformRoot.value || !orgJsonLd.value
    ? []
    : [
        {
          type: "application/ld+json",
          innerHTML: JSON.stringify(orgJsonLd.value),
        },
      ],
}));
</script>

<template>
  <!-- Lazy de propósito, e não por hábito: importado direto, o CSS da landing
       da plataforma (~63 KB e as fontes próprias dela) entrava inline na
       home de TODA imobiliária, que nunca a renderiza — medido em 24/09 no HTML
       da Olmi. Em chunk próprio, só o domínio da plataforma baixa. -->
  <LazyMoradiLanding v-if="platformRoot" />
  <div v-else>
    <Hero
      :tenant="tenant"
      preload
      :tela-cheia="secoes?.fullHero"
      :selos="secoes?.fullHero ? selosDaCapa : undefined"
      :acoes="secoes?.fullHero ? acoesDaCapa : undefined"
    />

    <div class="search" :class="{ 'sobre-capa': secoes?.fullHero }">
      <PropertySearch
        :filters="filters"
        :bairros="secoes?.neighborhoodSearch ? bairrosDaCarteira : []"
        :limpar="secoes?.neighborhoodSearch"
        @search="scrollToResults"
      />
    </div>
    <LazyFaixaNumeros v-if="secoes?.statsBand" :numeros="numeros" />
    <HomeDestaques
      v-if="filters.purpose === 'venda'"
      :properties="list"
      purpose="venda"
      :editorial="secoes?.editorialFeatured"
    />
    <LazyHomeDestaques
      v-if="filters.purpose === 'aluguel'"
      :properties="list"
      purpose="aluguel"
      :editorial="secoes?.editorialFeatured"
    />

    <div ref="resultsEl" class="wrap">
      <div class="res-head">
        <div>
          <h2>
            {{
              filters.purpose === "aluguel"
                ? "Imóveis para alugar"
                : "Imóveis à venda"
            }}
          </h2>
          <div class="count">
            {{ filtered.length }}
            {{
              filtered.length === 1
                ? "imóvel encontrado"
                : "imóveis encontrados"
            }}
          </div>
        </div>
        <div class="sort">
          Ordenar
          <select v-model="filters.sort" aria-label="Ordenar imóveis">
            <option value="rel">Relevância</option>
            <option value="menor">Menor preço</option>
            <option value="maior">Maior preço</option>
            <option value="area">Maior área</option>
          </select>
        </div>
      </div>

      <LazyTypeChips :filters="filters" :properties="list" />

      <div v-if="filtered.length" class="grid">
        <!-- stagger limitado a 8 cards: sem o teto, 50 imóveis deixam o último
             invisível por ~2s (e 200 imóveis, por 8s) por causa do fill-mode both. -->
        <LazyPropertyCard
          v-for="(p, i) in lote.visiveis"
          :key="p.id"
          :property="p"
          :index="i"
          :lcp-candidate="!tenant?.heroImage"
          :style="`animation: fade .4s ease ${Math.min(i, 8) * 0.04}s both`"
        />
      </div>

      <!--
        Só a HOME corta a lista. As páginas de categoria e de bairro continuam
        renderizando tudo, e é de propósito: o que fica atrás deste botão some
        do HTML como link interno, e alguma página do site precisa linkar os
        imóveis todos. O sitemap mantém cada um descobrível, mas sitemap não é
        link interno — não diz ao Google o que é importante.

        Botão, e não scroll infinito: com a lista se estendendo sozinha, o
        formulário de captura logo abaixo nunca ficaria ao alcance.
      -->
      <div v-if="lote.restantes" class="ver-mais">
        <button type="button" @click="lotes++">
          Ver mais {{ lote.proximoLote }}
          {{ lote.proximoLote === 1 ? "imóvel" : "imóveis" }}
        </button>
        <!-- `aria-live` porque os cards novos entram abaixo do botão, fora de
             onde o leitor de tela está: sem o aviso, o clique não produz
             resposta audível nenhuma. -->
        <p class="ver-mais-conta" aria-live="polite">
          Mostrando {{ lote.visiveis.length }} de {{ filtered.length }}
        </p>
      </div>
      <div v-else-if="lote.visiveis?.length === 0" class="empty">
        <AppIcon name="home" />
        <h3>Nenhum imóvel com esses filtros</h3>
        <p>Tente ampliar a faixa de valor ou remover algum filtro.</p>
        <button @click="reset()">Limpar filtros</button>

        <!-- Momento de maior intenção do catálogo: a pessoa disse exatamente o
             que quer e não achou. Os filtros já são a resposta — pedir de novo
             num formulário em branco seria jogar fora o que ela informou. -->
        <div class="empty-lead">
          <LazyLeadForm
            source="catalog_empty"
            :lead-type="seekingTypeFor(filters.purpose)"
            title="Não encontrou? A gente procura pra você"
            :intro="searchEcho"
            note-placeholder="Algo mais que ajude na busca? (opcional)"
            submit-label="Quero que procurem pra mim"
            ok-message="Recebemos! Assim que aparecer algo com esse perfil, a gente te chama. ✅"
            :build-message="composeSearchMessage"
          />
        </div>
      </div>
      <!-- Fora da cadeia v-if/v-else-if acima: ali o botão e o estado vazio são
           alternativos, e os links dependem só de haver ocultos. -->
      <CatalogoLinksRestantes :itens="lote.ocultos" />

      <!--
        Depois da lista, e como links de TEXTO: antes eram duas fileiras de
        pastilhas logo abaixo das pastilhas de tipo, com a mesma cara — não
        dava para saber quais filtravam a lista e quais levavam a outra
        página. Continuam no HTML, que é o que importa para o rastreador.
      -->
      <!-- Links internos pras categorias: é o que dá ao Google (e ao visitante)
           um caminho até elas. As de tipo só aparecem com imóveis suficientes;
           as de pretensão (a-venda/para-alugar) entram sempre. -->
      <nav
        v-if="catLinks.length"
        class="cat-links"
        aria-label="Categorias de imóveis"
      >
        <span class="cat-links-t">Explore:</span>
        <NuxtLink v-for="c in catLinks" :key="c.href" :to="c.href">{{
          c.label
        }}</NuxtLink>
      </nav>

      <!-- Mesmo raciocínio do bloco acima, por bairro: só entra quem já tem
           imóveis suficientes (ver CATEGORY_MIN_PROPERTIES), pra não linkar
           página fina. -->
      <nav
        v-if="hoodLinks.length"
        class="cat-links"
        aria-label="Bairros"
      >
        <span class="cat-links-t">Bairros:</span>
        <NuxtLink v-for="h in hoodLinks" :key="h.href" :to="h.href">{{
          h.label
        }}</NuxtLink>
      </nav>

      <!-- Pacote premium: quem atende e o que os clientes disseram. Lazy pelo
           mesmo motivo da landing acima: o CSS delas não entra inline na home
           de quem não tem o pacote. -->
      <LazyCorretorChamada
        v-if="teaserPublicavel(tenant?.premiumSite)"
        :teaser="tenant!.premiumSite.aboutTeaser"
        :creci="tenant?.creci ?? null"
        :link-quem-somos="tenant?.aboutEnabled === true"
      />
      <LazyAvaliacoesSecao
        v-if="avaliacoes.length"
        :reviews="avaliacoes"
        :google-review-url="tenant?.premiumSite.googleReviewUrl"
        :google-business-url="tenant?.googleBusinessUrl"
      />

      <!-- Com o atendimento ligado, ele é a saída de quem rolou a lista inteira:
           dois formulários seguidos no fim da página disputariam o mesmo clique. -->
      <LazyAtendimentoSecao
        v-if="secoes?.contactForm"
        :bairros="bairrosDaCarteira.map((b) => b.label)"
      />

      <!-- Quem viu a lista inteira e não gostou de nada não passa pelo estado
           vazio, então essa saída não existiria para ela. -->
      <div v-else-if="filtered.length" class="browse-lead">
        <LazyLeadForm
          source="catalog_footer"
          :lead-type="seekingTypeFor(filters.purpose)"
          title="Ainda não encontrou o imóvel ideal?"
          :intro="browseEcho"
          note-placeholder="O que você procura? (opcional)"
          submit-label="Quero que procurem pra mim"
          ok-message="Recebemos! Assim que aparecer algo com esse perfil, a gente te chama. ✅"
          :build-message="composeSearchMessage"
        />
      </div>
    </div>
  </div>
</template>
