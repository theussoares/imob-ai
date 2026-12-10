<script setup lang="ts">
import type { LinhaBoasVindas } from '~~/shared/utils/portal-inicio'

/**
 * Cartão da chegada pelo convite: o que a pessoa encontra em cada menu. Quem decide se aparece é a página, pelo
 * `?bemvindo=1` da URL; este componente só desenha e avisa quando a pessoa fecha.
 *
 * «Entendi» é contornado, sem o amarelo da marca: no celular o fundo amarelo é só da ação da barra do pé, e um
 * segundo botão amarelo na tela disputaria com ela o primeiro toque.
 */
defineProps<{ linhas: LinhaBoasVindas[] }>()
defineEmits<{ entendi: [] }>()
</script>

<template>
  <section class="bv" aria-labelledby="bv-titulo">
    <h2 id="bv-titulo" class="bv-h2">Primeira vez aqui?</h2>
    <ul class="bv-lista">
      <li v-for="l in linhas" :key="l.titulo">
        <b>{{ l.titulo }}</b>
        <span>{{ l.texto }}</span>
      </li>
    </ul>
    <button type="button" class="bv-btn" @click="$emit('entendi')">Entendi</button>
  </section>
</template>

<style scoped>
.bv {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
}
.bv-h2 {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 800;
}
.bv-lista {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.bv-lista li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--fs-ui);
  overflow-wrap: anywhere;
}
.bv-lista span {
  color: var(--ink-soft);
}
.bv-btn {
  justify-self: start;
  min-height: 44px;
  padding: 0 20px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  font-size: var(--fs-ui);
  font-weight: 700;
  cursor: pointer;
}
.bv-btn:hover {
  border-color: var(--ink-soft);
}
.bv-btn:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
@media (max-width: 767px) {
  .bv-btn {
    justify-self: stretch;
  }
}
</style>
