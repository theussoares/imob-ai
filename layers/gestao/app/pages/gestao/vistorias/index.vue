<script setup lang="ts">
// SPIKE (Task 12 de vistorias) — descartável. Sem middleware nem layout do gestão: o gate e o
// store dependem de rede, e aqui se mede só a abertura do shell.
definePageMeta({ layout: false })
</script>

<template>
  <SpikeVistoriaOffline vistoria-id="(lista)" />
</template>
