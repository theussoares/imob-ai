<script setup lang="ts">
import type { PropertyCard, PropertyEncerrado } from "~~/shared/models/property";
import { PROPERTY_TYPE_LABELS, temQuartos } from "~~/shared/models/property";
import { allCategories, categoryLabel, categorySlug } from "~~/shared/utils/category";

/**
 * Página de imóvel vendido, alugado ou em rascunho (a resposta é 410).
 *
 * Só mostra o que `PropertyEncerrado` traz: sem preço, foto, descrição ou
 * corretor. Tudo entra como texto interpolado, nunca `v-html` — bairro e
 * cidade são digitados no painel.
 */
const props = defineProps<{
  imovel: PropertyEncerrado;
  semelhantes: PropertyCard[];
}>();

const TITULOS = {
  sold: "Este imóvel foi vendido",
  rented: "Este imóvel foi alugado",
  draft: "Este imóvel não está mais disponível",
} as const satisfies Record<PropertyEncerrado["status"], string>;

const titulo = computed(() => TITULOS[props.imovel.status]);

/**
 * "Casa com 3 quartos no Centro, Três Lagoas", sumindo o trecho que faltar.
 *
 * Rascunho não tem linha: o endpoint já zera tipo e local dele, e mesmo que
 * viessem, descrever um imóvel que nunca foi publicado seria anunciá-lo.
 *
 * Bairro e cidade passam por `trim` porque em produção vêm `""` em vez de
 * null (ver PropertyCard.vue), e o teste só por null deixaria um " no " solto.
 * Quartos seguem `temQuartos`, como o card e o título de SEO: terreno não
 * anuncia quartos nem quando `bedrooms` veio preenchido.
 */
const resumo = computed(() => {
  const i = props.imovel;
  if (i.status === "draft" || !i.type) return "";
  const bairro = (i.neighborhood || "").trim();
  const cidade = (i.city || "").trim();
  const quartos = temQuartos(i.type) && i.bedrooms ? i.bedrooms : 0;
  return (
    PROPERTY_TYPE_LABELS[i.type] +
    (quartos ? ` com ${quartos} ${quartos === 1 ? "quarto" : "quartos"}` : "") +
    (bairro ? ` no ${bairro}` : "") +
    (cidade ? `, ${cidade}` : "")
  );
});

/**
 * Para a lista de pretensão (/imoveis/a-venda), não a de tipo: a de pretensão
 * responde 200 sempre, a de tipo dá 404 abaixo do piso de inventário — o mesmo
 * motivo do degrau do meio da trilha no detalhe.
 *
 * Rascunho vai para a home: sem `purpose` não há lista certa, e não existe
 * rota /imoveis que liste tudo.
 */
const cta = computed(() => {
  const purpose = props.imovel.purpose;
  const pretensao = allCategories().find(
    (c) => c.type === null && c.purpose === purpose,
  );
  if (props.imovel.status === "draft" || !pretensao) {
    return { href: "/", label: "Ver todos os imóveis" };
  }
  return { href: `/imoveis/${categorySlug(pretensao)}`, label: categoryLabel(pretensao) };
});

useSeoMeta({ title: titulo });
</script>

<template>
  <div class="encerrado">
    <div class="container">
      <section class="aviso" aria-labelledby="encerrado-titulo">
        <h1 id="encerrado-titulo">{{ titulo }}</h1>
        <p v-if="resumo" class="resumo">{{ resumo }}</p>
        <NuxtLink class="cta" :to="cta.href">{{ cta.label }}</NuxtLink>
      </section>

      <section
        v-if="semelhantes.length"
        class="similares"
        aria-labelledby="encerrado-similares"
      >
        <h2 id="encerrado-similares">Imóveis parecidos</h2>
        <div class="grid">
          <!-- `index` a partir de 0, não de 10 como no detalhe ativo: aqui os
               cards são o conteúdo principal e ficam logo abaixo do aviso, então
               a primeira foto é candidata a LCP e não deve esperar o lazy. -->
          <PropertyCard
            v-for="(s, i) in semelhantes"
            :key="s.id"
            :property="s"
            :index="i"
          />
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.encerrado {
  padding: 40px 0 60px;
}
.aviso {
  max-width: 60ch;
  margin: 0 auto;
  text-align: center;
}
.aviso h1 {
  font-size: var(--fs-title-lg);
  margin: 0 0 10px;
}
.resumo {
  margin: 0 0 22px;
  color: var(--ink-soft);
  font-size: var(--fs-body);
}
.cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  margin-top: 8px;
  padding: 12px 22px;
  border-radius: var(--r-btn);
  background: var(--brand);
  color: #fff;
  font-weight: 600;
  font-size: var(--fs-body);
  text-decoration: none;
}
.cta:hover {
  filter: brightness(1.08);
}
.similares {
  margin-top: 48px;
}
.similares h2 {
  font-size: var(--fs-title);
  margin-bottom: 18px;
}
</style>
