<script setup lang="ts">
import { SITE_LAYOUT_LABELS } from '~~/shared/models/site-layout'

/**
 * Aviso de prévia, aceso só quando `?layout=` pede um layout diferente do que
 * está no ar. Sem ele, o cliente que abriu "Ver prévia" no gestão e esqueceu a
 * aba acharia que o site já mudou, e quem recebesse o link também.
 *
 * Pílula fixa no canto, e não uma faixa no topo: o cabeçalho do Editorial fica
 * por cima da capa (sticky com margem negativa), e uma barra no fluxo acima dele
 * deslocava a capa e quebrava justamente o que a pessoa quer avaliar.
 *
 * "Sair" é `<a>` comum, não `<NuxtLink>`: a guarda de rota devolve o `?layout=`
 * a toda navegação do roteador (é o que mantém a prévia nos cliques), então só
 * uma recarga inteira sai dela.
 */
const route = useRoute()
const previa = usePreviaDoLayout()

const semPrevia = computed(() => {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(route.query)) {
    if (k !== 'layout' && typeof v === 'string') q.set(k, v)
  }
  const s = q.toString()
  return s ? `${route.path}?${s}` : route.path
})

// Prévia não é página: o canônico (sem query) já aponta para a versão no ar,
// e o noindex garante que o buscador não guarde a variante.
useHead(() => (previa.value ? { meta: [{ name: 'robots', content: 'noindex, follow' }] } : {}))
</script>

<template>
  <div v-if="previa" class="previa" role="status">
    <span>Prévia: <strong>{{ SITE_LAYOUT_LABELS[previa] }}</strong> · não publicado</span>
    <a :href="semPrevia">Sair</a>
  </div>
</template>

<style scoped>
.previa {
  position: fixed;
  left: 12px;
  bottom: max(12px, env(safe-area-inset-bottom));
  /* Abaixo da galeria em tela cheia (100) e acima da barra fixa do imóvel (45). */
  z-index: 60;
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: calc(100vw - 24px);
  padding: 8px 8px 8px 14px;
  border-radius: 999px;
  background: #14161a;
  color: #fff;
  font-size: var(--fs-caption, 0.8125rem);
  box-shadow: 0 6px 24px rgba(20, 22, 26, 0.25);
}
.previa a {
  padding: 4px 12px;
  border-radius: 999px;
  background: #fff;
  color: #14161a;
  font-weight: 700;
  text-decoration: none;
}
.previa a:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}
/* A barra "Tenho interesse" da ficha ocupa o rodapé no celular: a pílula sobe
   para não cobrir o botão de WhatsApp. */
body:has(.sticky-cta:not(.hide)) .previa {
  bottom: calc(max(12px, env(safe-area-inset-bottom)) + 72px);
}
</style>
