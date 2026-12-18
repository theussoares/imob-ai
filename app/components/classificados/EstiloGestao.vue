<script setup lang="ts">
// Só dá a classe `.an` (e os estilos `.an-*`) ao formulário de anúncio dentro do /gestao. De propósito sem h1, sem
// `useHead` e sem a checagem de tenant da moldura do anunciante: a página do /gestao mantém o próprio título e visual.
</script>

<template>
  <div class="an an-gestao"><slot /></div>
</template>

<style src="../../assets/css/classificados-an.css"></style>
