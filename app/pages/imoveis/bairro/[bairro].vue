<script setup lang="ts">
import type { PropertyCard } from "~~/shared/models/property";
import {
  findNeighborhood,
  propertiesInNeighborhood,
} from "~~/shared/utils/neighborhood";
import { loteDoCatalogo } from "~~/shared/utils/catalog-lote";
import { resolveSeoText } from "~~/shared/utils/seo-pages";
import { frasesDoResumo, resumoDoCatalogo } from "~~/shared/utils/catalogo-resumo";

const route = useRoute();
const tenant = useTenant();
const marca = useMarca();
const url = useRequestURL({ xForwardedHost: true, xForwardedProto: true });

// Mesma chave e formato da home — ver useCatalogCards.
const { data: properties } = await useCatalogCards();

const bairroSlug = String(route.params.bairro);
// O piso de conteúdo (mesmo das categorias) já está embutido aqui: um bairro
// com menos de 3 imóveis não resolve, e a rota responde 404 — nunca há link
// pra essas páginas (ver `hoodLinks` na home), então 404 não aparece pra
// ninguém que navegue pelo site.
const neighborhood = computed(() =>
  findNeighborhood(properties.value ?? [], bairroSlug),
);
if (!neighborhood.value) {
  throw createError({ statusCode: 404, statusMessage: "Bairro não encontrado." });
}

const inNeighborhood = computed(() =>
  propertiesInNeighborhood(properties.value ?? [], bairroSlug),
);

/**
 * Mesmo corte em lotes da home e da categoria — ver `catalog-lote.ts`. Aqui
 * não há filtro na tela, então não há o que reiniciar: o lote só cresce.
 *
 * `useState` por bairro, não `ref`: voltar de um imóvel do segundo lote
 * recolhia a lista, o card sumia e a rolagem não tinha onde ser restaurada.
 */
const lotes = useState(`bairro-lotes:${bairroSlug}`, () => 1);
const lote = computed(() => loteDoCatalogo(inNeighborhood.value, lotes.value));

const { whatsappLink } = useContact();

const cityLabel = computed(() => (tenant.value?.city ? `, ${tenant.value.city}` : ""));
const heading = computed(() => `Imóveis em ${neighborhood.value?.label}${cityLabel.value}`);

const canonical = `${url.origin}/imoveis/bairro/${bairroSlug}`;

// Sem texto próprio, tudo sai como antes. O título próprio vem completo, então
// o titleTemplate do app.vue é anulado para a marca não sair duas vezes.
const seo = computed(() =>
  resolveSeoText(
    tenant.value?.seoPages?.[`bairro:${bairroSlug}`],
    {
      title: heading.value,
      description:
        `${heading.value}: ${inNeighborhood.value.length} ${inNeighborhood.value.length === 1 ? "opção" : "opções"} disponíveis` +
        `${marca.value ? " na " + marca.value : ""}. Veja fotos, valores e fale direto com o corretor.`,
      h1: heading.value,
    },
    inNeighborhood.value.length,
  ),
);

useHead(() => ({ titleTemplate: seo.value.titleProprio ? "%s" : undefined }));

useSeoMeta({
  title: () => seo.value.title,
  description: () => seo.value.description,
  ogTitle: () =>
    `${seo.value.title}${!seo.value.titleProprio && marca.value ? " · " + marca.value : ""}`,
  ogType: "website",
});

useHead(() => ({
  link: [{ rel: "canonical", href: canonical }],
  script: [
    {
      type: "application/ld+json",
      innerHTML: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Início", item: url.origin + "/" },
          { "@type": "ListItem", position: 2, name: heading.value, item: canonical },
        ],
      }),
    },
  ],
}));
// Frase montada aqui, e não com `<template v-if>` no meio do texto: a auditoria
// de 11/12 leu "disponíveisna" no site. O compilador mantém o espaço hoje, mas
// a frase dependia de um espaço entre nós do template, e minificador ou
// extrator de texto que o descarte cola as palavras.
const introPadrao = computed(() => {
  const n = inNeighborhood.value.length
  const onde = marca.value ? ` na ${marca.value}` : ''
  return `${n} ${n === 1 ? 'imóvel disponível' : 'imóveis disponíveis'}${onde}. Compare fotos, valores e características, e fale direto com o corretor pelo WhatsApp.`
})

// Guia do bairro (pacote premium, seção `areaGuides`): o retrato da carteira
// ali e os outros bairros com página. `null` desliga a seção inteira.
const guia = computed(() => {
  if (!tenant.value?.premiumSite?.sections.areaGuides || !neighborhood.value) return null
  const r = resumoDoCatalogo(inNeighborhood.value, properties.value ?? [], { excluirBairroSlug: bairroSlug })
  return {
    titulo: `${neighborhood.value.label} em números`,
    frases: frasesDoResumo(r, `em ${neighborhood.value.label}`),
    bairros: r.bairros,
  }
})
</script>

<template>
  <div>
    <div class="cat-head">
      <nav class="crumbs" aria-label="Trilha de navegação">
        <NuxtLink to="/">Início</NuxtLink>
        <span aria-hidden="true">›</span>
        <span aria-current="page">{{ heading }}</span>
      </nav>

      <h1>{{ seo.h1 }}</h1>
      <template v-if="seo.intro.length">
        <p v-for="(par, i) in seo.intro" :key="i" class="cat-intro">{{ par }}</p>
      </template>
      <p v-else class="cat-intro">{{ introPadrao }}</p>
    </div>

    <div class="wrap">
      <div class="grid">
        <PropertyCard
          v-for="(p, i) in lote.visiveis"
          :key="p.id"
          :property="p"
          :index="i"
          :style="`animation: fade .4s ease ${Math.min(i, 8) * 0.04}s both`"
        />
      </div>

      <div v-if="lote.restantes" class="ver-mais">
        <button type="button" @click="lotes++">
          Ver mais {{ lote.proximoLote }}
          {{ lote.proximoLote === 1 ? "imóvel" : "imóveis" }}
        </button>
        <!-- aria-live: os cards novos entram abaixo do botão, fora de onde o
             leitor de tela está. -->
        <p class="ver-mais-conta" aria-live="polite">
          Mostrando {{ lote.visiveis.length }} de {{ inNeighborhood.length }}
        </p>
      </div>
      <CatalogoLinksRestantes :itens="lote.ocultos" />
      <CatalogoGuia
        v-if="guia"
        :titulo="guia.titulo"
        :frases="guia.frases"
        :bairros="guia.bairros"
        :titulo-bairros="`Outros bairros${tenant?.city ? ' em ' + tenant.city : ''}`"
      />
    </div>
  </div>
</template>

<style scoped>
.cat-head {
  max-width: 1140px;
  margin: 0 auto;
  padding: 28px 18px 0;
}
.crumbs {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-label);
  color: var(--ink-soft);
  margin-bottom: 12px;
}
.crumbs a {
  color: var(--brand);
  text-decoration: none;
  font-weight: 600;
}
.crumbs a:hover {
  text-decoration: underline;
}
.cat-head h1 {
  font-size: clamp(26px, 4.5vw, 38px);
  margin: 0 0 10px;
}
.cat-intro {
  color: var(--ink-soft);
  font-size: var(--fs-body);
  max-width: 62ch;
  margin: 0;
}
</style>
