<script setup lang="ts">
import type { AboutTeaser } from "~~/shared/models/premium-site";

/**
 * "Quem vai te atender", na home: foto, nome, CRECI e um parágrafo, com link
 * para o Quem somos. Imobiliária de um corretor só vende a pessoa — e a home
 * era o único lugar onde ela não aparecia.
 *
 * A foto vai com largura e altura declaradas e `loading="lazy"`: está abaixo
 * da dobra, e sem as dimensões empurraria o conteúdo ao carregar (CLS).
 */
defineProps<{
  teaser: AboutTeaser;
  creci: string | null;
  linkQuemSomos: boolean;
}>();
</script>

<template>
  <section class="corretor" aria-labelledby="corretor-t">
    <img
      v-if="teaser.photoUrl"
      :src="teaser.photoUrl"
      :alt="`Foto de ${teaser.name}`"
      width="160"
      height="160"
      loading="lazy"
      decoding="async"
      class="corretor-foto"
    >
    <div class="corretor-txt">
      <p v-if="teaser.role" class="corretor-papel">{{ teaser.role }}</p>
      <h2 id="corretor-t">{{ teaser.name }}</h2>
      <p v-if="teaser.creci || creci" class="corretor-creci">CRECI {{ teaser.creci || creci }}</p>
      <p class="corretor-texto">{{ teaser.text }}</p>
      <NuxtLink v-if="linkQuemSomos" to="/quem-somos" class="btn-detail">Conheça nossa história</NuxtLink>
    </div>
  </section>
</template>

<style scoped>
.corretor {
  display: flex;
  gap: 24px;
  align-items: flex-start;
  margin: 48px 0 8px;
  padding: 24px;
  border-radius: 16px;
  background: var(--surface);
}
.corretor-foto {
  width: 160px;
  height: 160px;
  object-fit: cover;
  border-radius: 50%;
  flex: none;
}
.corretor-txt {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}
.corretor-txt h2 {
  margin: 0;
  font-size: var(--fs-h3, 24px);
}
.corretor-papel,
.corretor-creci {
  margin: 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.corretor-texto {
  margin: 0;
  max-width: 62ch;
  line-height: 1.65;
  white-space: pre-line;
}
@media (max-width: 640px) {
  .corretor {
    flex-direction: column;
  }
  .corretor-foto {
    width: 112px;
    height: 112px;
  }
}
</style>
