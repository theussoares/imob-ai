<script setup lang="ts">
/**
 * Estado vazio das telas do portal: «nenhum contrato disponível» e «locação indisponível».
 *
 * Existe como componente porque os dois casos NÃO são erro e não podem parecer um: sem a flag `gestao` na
 * imobiliária a lista vem vazia de propósito (nunca 403), e o vínculo que caiu depois dos 90 dias do fim
 * do contrato responde 404. A pessoa precisa de uma frase que diga o que fazer, não de uma tela quebrada.
 *
 * `tom="erro"` é a falha de carregamento: mesmo cartão, mas com «!» no lugar da casinha e borda sólida em tom
 * de erro, para não se confundir com o vazio tracejado. Sem `role="status"`: o aviso polido de uma região
 * que já nasce cheia nem sempre é lido, e quem leva o foco é o título (`focar`, `tabindex="-1"`), que é o
 * que o leitor de tela anuncia. Alternativa descartada: `role="alert"`, que interromperia a leitura da
 * página inteira a cada «Tentar de novo» que falha de novo.
 */
withDefaults(defineProps<{ titulo: string; texto?: string; tom?: 'vazio' | 'erro' }>(), { texto: '', tom: 'vazio' })

const h2El = ref<HTMLElement | null>(null)
/** Leva o foco ao título: a falha troca o conteúdo da página, e quem usa teclado ou leitor de tela ficaria no botão que sumiu. */
function focar() {
  h2El.value?.focus()
}
defineExpose({ focar })
</script>

<template>
  <section class="vazio" :class="{ erro: tom === 'erro' }" :role="tom === 'erro' ? undefined : 'status'">
    <span class="vazio-ic" aria-hidden="true">
      <span v-if="tom === 'erro'" class="vazio-ponto" aria-hidden="true">!</span>
      <svg v-else viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11 12 3l9 8M5 10v10h14V10M10 20v-5h4v5" /></svg>
    </span>
    <h2 ref="h2El" tabindex="-1">{{ titulo }}</h2>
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
.vazio.erro {
  border: 1px solid var(--danger-line);
  background: var(--danger-ghost);
}
.vazio.erro .vazio-ic {
  background: var(--paper);
  color: var(--danger);
}
.vazio-ponto {
  font-size: 24px;
  font-weight: 800;
  line-height: 1;
}
.vazio h2:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 4px;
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
