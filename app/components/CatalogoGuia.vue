<script setup lang="ts">
import type { NeighborhoodGroup } from "~~/shared/utils/neighborhood";

/**
 * Guia de uma página de bairro ou categoria, montado da carteira real
 * (`resumoDoCatalogo`). Só desenha: quem decide se aparece é a página
 * (seção `areaGuides` do pacote premium).
 *
 * Abaixo dos cards, e não acima: o primeiro card é o candidato a LCP, e texto
 * acima dele empurraria a foto para fora da primeira dobra no celular.
 */
defineProps<{
  titulo: string;
  frases: string[];
  bairros: NeighborhoodGroup[];
  tituloBairros: string;
}>();
</script>

<template>
  <section v-if="frases.length || bairros.length" class="guia" aria-labelledby="guia-titulo">
    <h2 id="guia-titulo">{{ titulo }}</h2>
    <p v-for="(f, i) in frases" :key="i">{{ f }}</p>
    <template v-if="bairros.length">
      <h3>{{ tituloBairros }}</h3>
      <ul class="guia-bairros">
        <li v-for="b in bairros" :key="b.slug">
          <NuxtLink :to="`/imoveis/bairro/${b.slug}`">{{ b.label }}</NuxtLink>
          <span class="guia-n">{{ b.count }}</span>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.guia {
  margin: 40px 0 8px;
  padding: 24px;
  border: 1px solid var(--line);
  border-radius: var(--radius, 14px);
  background: var(--surface, #fff);
}
.guia h2 {
  font-size: var(--fs-h3, 22px);
  margin: 0 0 10px;
}
.guia h3 {
  font-size: var(--fs-body);
  margin: 18px 0 10px;
}
.guia p {
  color: var(--ink-soft);
  max-width: 70ch;
  margin: 0 0 8px;
}
.guia-bairros {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  list-style: none;
  margin: 0;
  padding: 0;
}
.guia-bairros li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.guia-bairros a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--brand);
  font-weight: 600;
  text-decoration: none;
}
.guia-bairros a:hover {
  border-color: var(--brand);
}
.guia-n {
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
</style>
