<script setup lang="ts">
// SPIKE (Task 12 de vistorias) — descartável. Rota dinâmica: a forma (a) só precacheia o que
// foi prerenderizado, então esta rota é a que separa (a) de (b).
definePageMeta({ layout: false })
const route = useRoute()
</script>

<template>
  <SpikeVistoriaOffline :vistoria-id="String(route.params.id)" />
</template>
