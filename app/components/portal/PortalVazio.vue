<script setup lang="ts">
/**
 * Estado vazio das telas do portal: «nenhum contrato disponível» e «locação indisponível».
 *
 * Existe como componente porque os dois casos NÃO são erro e não podem parecer um: sem a flag `gestao` na
 * imobiliária a lista vem vazia de propósito (nunca 403), e o vínculo que caiu depois dos 90 dias do fim
 * do contrato responde 404. A pessoa precisa de uma frase que diga o que fazer, não de uma tela quebrada.
 */
defineProps<{ titulo: string; texto?: string }>()
</script>

<template>
  <section class="vazio" role="status">
    <span class="vazio-ic" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11 12 3l9 8M5 10v10h14V10M10 20v-5h4v5" /></svg>
    </span>
    <h2>{{ titulo }}</h2>
    <p v-if="texto">{{ texto }}</p>
    <div class="vazio-acao"><slot /></div>
  </section>
</template>

<style scoped>
.vazio {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 40px 20px;
  border: 1px dashed var(--line-2);
  border-radius: 14px;
  background: var(--paper);
  text-align: center;
}
.vazio-ic {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: 14px;
  background: var(--surface);
  color: var(--ink-soft);
}
.vazio h2 {
  margin: 6px 0 0;
  font-size: var(--fs-body);
  font-weight: 700;
}
.vazio p {
  margin: 0;
  max-width: 42ch;
  font-size: var(--fs-ui);
  line-height: 1.5;
  color: var(--ink-soft);
}
.vazio-acao:empty {
  display: none;
}
.vazio-acao {
  margin-top: 8px;
}
</style>
