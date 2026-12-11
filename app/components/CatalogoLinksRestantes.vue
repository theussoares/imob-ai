<script setup lang="ts">
import type { PropertyCard } from '~~/shared/models/property'
import { propertyPath } from '~~/shared/utils/property-url'
import { propertyTitle } from '~~/shared/utils/property-title'

defineProps<{ itens: PropertyCard[] }>()
</script>

<template>
  <!--
    O "Ver mais" só revela cards no cliente; no HTML do SSR, só os 12 do lote
    tinham `<a>`, e o Search Console passou a listar 18 páginas como "detectadas,
    mas não indexadas". Lista de links (~150 bytes cada), e não cards, de
    propósito: renderizar os cards todos desfaria o corte em lotes
    (`catalog-lote.ts`), que existe pelo peso do HTML no celular. `<details>`
    fechado, e não `display: none`, para não parecer texto escondido para
    buscador.
  -->
  <details v-if="itens.length" class="links-restantes">
    <summary>Mais imóveis desta lista ({{ itens.length }})</summary>
    <ul>
      <li v-for="p in itens" :key="p.id">
        <NuxtLink :to="propertyPath(p)">{{ propertyTitle(p) }}</NuxtLink>
      </li>
    </ul>
  </details>
</template>

<style scoped>
.links-restantes {
  margin-top: 1.5rem;
  font-size: 0.9rem;
}
.links-restantes summary {
  cursor: pointer;
}
.links-restantes ul {
  margin-top: 0.75rem;
  padding-left: 1.25rem;
  list-style: disc;
}
</style>
