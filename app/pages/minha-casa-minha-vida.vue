<script setup lang="ts">
import { dataBr, elegiveisMcmv, resumoMcmv } from "~~/shared/utils/mcmv";
import { MCMV_FONTE_OFICIAL, MCMV_PATH, mcmvPublicavel } from "~~/shared/utils/premium-site";

/**
 * Minha Casa Minha Vida na cidade da imobiliária (pacote premium).
 *
 * Tudo o que é REGRA do programa vem do painel, com a data em que a
 * imobiliária conferiu: faixa e teto mudam por portaria, e número fixo no
 * template ficaria errado para todo cliente no mesmo dia. Sem faixa ou sem
 * data a página não existe (404) — ver `mcmvPublicavel`.
 *
 * O que é da CARTEIRA (quantos imóveis, faixa de preço, bairros) sai do
 * catálogo, nunca de texto digitado: é o que nenhum portal nacional tem sobre
 * esta cidade, e é verdade no dia em que a página é lida.
 */
const tenant = useTenant();
const url = useRequestURL({ xForwardedHost: true, xForwardedProto: true });
const premium = computed(() => tenant.value?.premiumSite);

if (!mcmvPublicavel(premium.value)) {
  throw createError({ statusCode: 404, statusMessage: "Página não encontrada." });
}

const { data: properties } = await useCatalogCards();
const { whatsappLinkComMensagem } = useContact();

const mcmv = computed(() => premium.value!.mcmv);
const cidade = computed(() => tenant.value?.city || "");
const elegiveis = computed(() => elegiveisMcmv(properties.value ?? []));
const retrato = computed(() => resumoMcmv(properties.value ?? [], cidade.value || null));
const intro = computed(() =>
  mcmv.value.intro
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean),
);

const h1 = computed(() => `Minha Casa Minha Vida${cidade.value ? ` em ${cidade.value}` : ""}`);
const canonical = `${url.origin}${MCMV_PATH}`;
const msgWhats = computed(
  () =>
    `Olá! Vi a página do Minha Casa Minha Vida no site e quero saber se consigo comprar pelo programa.`,
);

useSeoMeta({
  title: () => h1.value,
  description: () =>
    `Imóveis que aceitam o Minha Casa Minha Vida${cidade.value ? ` em ${cidade.value}` : ""}, faixas do programa conferidas em ${dataBr(mcmv.value.checkedOn!)} e atendimento pelo WhatsApp.`,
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
          { "@type": "ListItem", position: 2, name: h1.value, item: canonical },
        ],
      }),
    },
  ],
}));
</script>

<template>
  <div class="mcmv">
    <nav class="crumbs" aria-label="Trilha de navegação">
      <NuxtLink to="/">Início</NuxtLink>
      <span aria-hidden="true">›</span>
      <span aria-current="page">Minha Casa Minha Vida</span>
    </nav>

    <header class="mcmv-head">
      <h1>{{ h1 }}</h1>
      <p v-for="(par, i) in intro" :key="i" class="mcmv-lede">{{ par }}</p>
      <p v-for="(f, i) in retrato.frases" :key="`r${i}`" class="mcmv-dado">{{ f }}</p>
      <a v-if="tenant?.whatsapp" class="btn-wa" :href="whatsappLinkComMensagem(msgWhats)" target="_blank" rel="noopener">
        <AppIcon name="wa" /> Simular pelo WhatsApp
      </a>
    </header>

    <section class="mcmv-faixas" aria-labelledby="mcmv-faixas-t">
      <h2 id="mcmv-faixas-t">Faixas do programa</h2>
      <div class="tabela">
        <table>
          <thead>
            <tr>
              <th scope="col">Faixa</th>
              <th scope="col">Renda familiar</th>
              <th scope="col">Condições</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="f in mcmv.faixas" :key="f.name">
              <th scope="row">{{ f.name }}</th>
              <td>{{ f.income }}</td>
              <td>{{ f.conditions || "—" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mcmv-fonte">
        Valores conferidos em {{ dataBr(mcmv.checkedOn!) }}. As regras mudam por portaria do governo federal:
        confirme na
        <a :href="MCMV_FONTE_OFICIAL" target="_blank" rel="noopener">página oficial do programa</a>
        ou com a gente antes de decidir.
      </p>
    </section>

    <section aria-labelledby="mcmv-imoveis-t">
      <h2 id="mcmv-imoveis-t">Imóveis que aceitam o programa</h2>
      <div v-if="elegiveis.length" class="grid">
        <PropertyCard v-for="(p, i) in elegiveis" :key="p.id" :property="p" :index="i" />
      </div>
      <p v-else class="mcmv-vazio">
        Neste momento não há imóvel marcado para o programa na nossa lista. Fale com a gente: novos imóveis entram
        toda semana, e dá para avaliar o seu caso antes.
      </p>
      <template v-if="retrato.resumo.bairros.length">
        <h3 class="mcmv-h3">Bairros com imóveis no programa</h3>
        <ul class="mcmv-bairros">
          <li v-for="b in retrato.resumo.bairros" :key="b.slug">
            <NuxtLink :to="`/imoveis/bairro/${b.slug}`">{{ b.label }}</NuxtLink>
          </li>
        </ul>
      </template>
    </section>

    <section v-if="mcmv.faq.length" class="mcmv-faq" aria-labelledby="mcmv-faq-t">
      <h2 id="mcmv-faq-t">Perguntas frequentes</h2>
      <details v-for="q in mcmv.faq" :key="q.question">
        <summary>{{ q.question }}</summary>
        <p>{{ q.answer }}</p>
      </details>
    </section>

    <section class="mcmv-close" aria-labelledby="mcmv-close-t">
      <h2 id="mcmv-close-t">Quer saber se você se encaixa?</h2>
      <p>Conte sua renda e a cidade onde quer morar: a gente indica a faixa e os imóveis que cabem.</p>
      <a v-if="tenant?.whatsapp" class="btn-wa" :href="whatsappLinkComMensagem(msgWhats)" target="_blank" rel="noopener">
        <AppIcon name="wa" /> Falar no WhatsApp
      </a>
    </section>
  </div>
</template>

<style scoped>
.mcmv {
  max-width: 1140px;
  margin: 0 auto;
  padding: 22px 18px 72px;
  display: flex;
  flex-direction: column;
  gap: 36px;
}
.crumbs {
  display: flex;
  gap: 7px;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.crumbs a {
  color: var(--brand);
}
.mcmv-head {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: flex-start;
}
.mcmv-head h1 {
  font-size: clamp(26px, 4.5vw, 38px);
  margin: 0;
}
.mcmv-lede,
.mcmv-dado,
.mcmv-vazio,
.mcmv-close p {
  margin: 0;
  max-width: 68ch;
  color: var(--ink-soft);
  font-size: var(--fs-body);
  line-height: 1.65;
}
.mcmv-dado {
  color: var(--ink);
  font-weight: 600;
}
h2 {
  font-size: var(--fs-h3, 22px);
  margin: 0 0 14px;
}
.mcmv-h3 {
  font-size: var(--fs-body);
  margin: 22px 0 10px;
}
.tabela {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-body);
}
th,
td {
  text-align: left;
  padding: 12px 10px;
  border-bottom: 1px solid var(--line);
  vertical-align: top;
}
thead th {
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.mcmv-fonte {
  margin: 12px 0 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.mcmv-fonte a,
.mcmv-bairros a {
  color: var(--brand);
  font-weight: 600;
}
.mcmv-bairros {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  list-style: none;
  margin: 0;
  padding: 0;
}
.mcmv-bairros a {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
}
.mcmv-faq details {
  border-bottom: 1px solid var(--line);
  padding: 4px 0;
}
.mcmv-faq summary {
  cursor: pointer;
  min-height: 44px;
  display: flex;
  align-items: center;
  font-weight: 600;
}
.mcmv-faq p {
  margin: 0 0 14px;
  color: var(--ink-soft);
  line-height: 1.65;
  max-width: 70ch;
}
.mcmv-close {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: flex-start;
  padding: 24px;
  border-radius: 14px;
  background: var(--surface);
}
.mcmv-close h2 {
  margin: 0;
}
</style>
