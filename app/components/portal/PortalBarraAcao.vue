<script setup lang="ts">
import { usePortalCelular } from '~/composables/usePortalCelular'

/**
 * Ação principal da página, fixa no pé do celular (acima das abas) e no lugar de sempre no desktop.
 *
 * No celular o conteúdo é teleportado para `#portal-acao`, que o layout põe dentro do `.dock`. `defer`
 * porque o alvo é do layout, montado depois da página que usa este componente.
 *
 * Alternativa descartada: `position: sticky; bottom: 0` no próprio lugar. Sticky prende ao contêiner, e
 * a ação mora dentro de um cartão, longe do fim da página: ao rolar além do cartão a barra sumiria junto
 * com ele. Fixa no pé, ela fica visível enquanto a pessoa lê o resto.
 */
defineProps<{
  /** Lê o que a barra faz para quem usa leitor de tela, ex.: «Aluguel de dezembro de 2026». */
  rotulo: string
}>()

// Import explícito: os tipos dos auto-imports (.nuxt) só se regeneram ao subir o Nuxt, e o typecheck
// quebraria até lá. Em runtime dá no mesmo.
const celular = usePortalCelular()
</script>

<template>
  <Teleport defer to="#portal-acao" :disabled="!celular">
    <div class="barra-acao" role="region" :aria-label="rotulo">
      <slot />
    </div>
  </Teleport>
</template>

<style scoped>
.barra-acao {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
/* Só a barra teleportada ganha cara de barra; no desktop ela é um bloco comum dentro do cartão. */
@media (max-width: 767px) {
  .barra-acao {
    flex-wrap: nowrap;
    padding: 10px 16px;
    border-top: 1px solid var(--line);
    background: var(--paper);
  }
  .barra-acao > :deep(*) {
    flex: 1;
    min-width: 0;
  }
}
</style>
