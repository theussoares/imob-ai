<script setup lang="ts">
/**
 * Reel/post do Instagram atrás de uma fachada: até o clique, nada é pedido ao
 * Instagram.
 *
 * O `<iframe>` direto (ou o `embed.js`) carrega script e cookie do Meta assim
 * que o Quem somos abre — terceiro novo recebendo dado do navegador de quem só
 * quis ler a página, sem banner (ver `docs/runbooks/lgpd-site-publico.md`). Com
 * a fachada, o pedido só sai quando a pessoa escolhe assistir, e a política de
 * privacidade diz isso.
 *
 * A fachada não tem miniatura: a imagem do post só vem da API do Instagram ou
 * do próprio embed, e qualquer dos dois já é o pedido que se quer evitar.
 */
const props = defineProps<{ url: string }>();
const ativo = ref(false);
const src = computed(() => `${props.url}embed`);
</script>

<template>
  <div class="ig">
    <iframe
      v-if="ativo"
      :src="src"
      title="Vídeo do Instagram"
      loading="lazy"
      allow="encrypted-media; picture-in-picture"
      allowfullscreen
    />
    <button v-else type="button" class="ig-facade" @click="ativo = true">
      <AppIcon name="instagram" />
      <span class="ig-play">Assistir vídeo</span>
      <small>Carrega o player do Instagram</small>
    </button>
    <a :href="url" target="_blank" rel="noopener" class="ig-link">Abrir no Instagram <AppIcon name="external" /></a>
  </div>
</template>

<style scoped>
.ig {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
/* Mesma caixa antes e depois do clique: o player do Instagram é vertical, e
   trocar a altura no clique faria a página pular sob o dedo. */
.ig iframe,
.ig-facade {
  width: 100%;
  aspect-ratio: 9 / 16;
  max-height: 640px;
  border: 0;
  border-radius: 14px;
}
.ig-facade {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  color: #fff;
  background: linear-gradient(160deg, var(--brand), color-mix(in srgb, var(--brand) 55%, #000));
  font: inherit;
}
.ig-facade :deep(svg) {
  width: 40px;
  height: 40px;
}
.ig-play {
  font-weight: 700;
  font-size: 18px;
}
.ig-facade small {
  opacity: 0.85;
}
.ig-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  color: var(--brand);
  font-weight: 600;
  font-size: var(--fs-label);
}
</style>
