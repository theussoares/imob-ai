<script setup lang="ts">
import { SELO_ANUNCIO } from '~~/shared/models/classificados'

/**
 * Selo "direto com o dono" do card e da ficha. Sem props de propósito: quem o
 * mostra é o tenant dos classificados inteiro (todo anúncio ali é de proprietário),
 * então nada do anúncio, e muito menos o contato, precisa chegar até aqui.
 * O texto vem de `SELO_ANUNCIO`, para a identidade trocá-lo em um lugar só.
 *
 * Cor do `--pl-primary` do tenant, como os outros selos do Portal: texto branco
 * sobre a primária (café na submarca). O ipê não entra aqui: é a cor de UM
 * elemento por tela, o "Anuncie grátis" do cabeçalho.
 */
</script>

<template>
  <span class="selo-anuncio">{{ SELO_ANUNCIO }}</span>
</template>

<style scoped>
.selo-anuncio {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  background: var(--pl-primary);
  color: #fff;
}
</style>
