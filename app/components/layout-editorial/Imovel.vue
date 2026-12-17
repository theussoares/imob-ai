<script setup lang="ts">
import type { Property } from '~~/shared/models/property'

/**
 * Ficha do imóvel ATIVO no layout Editorial. ESQUELETO da base: repete a da
 * Vitrine até o PR do layout. O imóvel encerrado (410) continua o mesmo em
 * todos os layouts.
 */
defineProps<{ property: Property }>()
</script>

<template>
  <ImovelAtivo :property="property" />
</template>
