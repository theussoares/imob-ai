<script setup lang="ts">
import type { NumeroExibido } from '~~/shared/utils/site-numeros'

/**
 * Faixa de números da carteira (seção `statsBand`).
 *
 * O número já sai pronto no HTML, sem contagem animada a partir de zero: o
 * rastreador e quem tem JavaScript lento veriam "0 imóveis à venda", e a
 * animação só repete um dado que a pessoa leria de uma vez.
 */
defineProps<{ numeros: NumeroExibido[] }>()
</script>

<template>
  <section v-if="numeros.length" class="faixa" aria-label="A carteira em números">
    <ul class="faixa-in">
      <li v-for="n in numeros" :key="n.rotulo">
        <b>{{ n.valor.toLocaleString('pt-BR') }}</b>
        <span>{{ n.rotulo }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.faixa {
  max-width: 1140px;
  margin: 28px auto 0;
  padding: 0 18px;
}
.faixa-in {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow: hidden;
  border-radius: var(--r-lg);
  background: var(--line);
  border: 1px solid var(--line);
}
@media (min-width: 820px) {
  .faixa-in {
    grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
    grid-auto-flow: column;
  }
}
.faixa li {
  display: grid;
  gap: 2px;
  padding: 18px 16px;
  background: var(--paper);
  text-align: center;
}
.faixa b {
  font-size: clamp(26px, 4vw, 36px);
  line-height: 1;
  color: var(--brand);
  font-variant-numeric: tabular-nums;
}
.faixa span {
  font-size: var(--fs-caption);
  color: var(--ink-soft);
  font-weight: 600;
}
</style>
