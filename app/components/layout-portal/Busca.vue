<script setup lang="ts">
import type { ListagemDoLayout } from '~~/shared/models/site-layout'

/**
 * Listagem (categoria e bairro) do layout Portal. ESQUELETO da base: o PR do
 * layout substitui. Contrato de props em `ListagemDoLayout`.
 */
defineProps<ListagemDoLayout>()
</script>

<template>
  <section class="container" style="padding: 48px 0">
    <h1>{{ titulo }}</h1>
    <p>Layout Portal em construção · {{ itens.length }} imóveis.</p>
  </section>
</template>
