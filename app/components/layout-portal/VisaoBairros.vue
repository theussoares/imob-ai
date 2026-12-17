<script setup lang="ts">
import type { ResumoDoBairro } from '~~/shared/utils/portal-layout'

/**
 * "Mapa" por bairro do Portal — sem mapa de verdade, de propósito.
 *
 * Um mapa exigiria (a) coordenada do imóvel, que é coluna interna
 * (`location`, invariante 3 do CLAUDE.md) e nunca sai num payload público, ou
 * (b) tiles/Google Maps/Leaflet de terceiro, que a política de privacidade não
 * descreve e o guardrail de LGPD recusa. Também não dá para DESENHAR a
 * geografia dos bairros sem ter onde posicioná-los.
 *
 * Então a visão é um painel por bairro: quanto cada um pesa no resultado (barra
 * proporcional à contagem) e a faixa de preço. Honesto sobre o que é, e é o que
 * "achar rápido" precisa — onde há imóvel e quanto custa. Tocar num bairro
 * filtra a lista por ele.
 *
 * Os números são só contagem e preço mínimo/máximo: nada que identifique um
 * imóvel individual.
 */
const props = defineProps<{
  bairros: ResumoDoBairro[]
  selecionados: string[]
  aluguel: boolean
}>()
const emit = defineEmits<{ escolher: [slug: string] }>()

const maior = computed(() => Math.max(1, ...props.bairros.map((b) => b.count)))
const sufixo = computed(() => (props.aluguel ? '/mês' : ''))
</script>

<template>
  <section class="pl-vb" aria-label="Imóveis por bairro">
    <p class="pl-vb-nota">
      Visão por bairro, sem endereço de imóvel. Toque num bairro para ver só os imóveis dele.
    </p>
    <ul>
      <li v-for="b in bairros" :key="b.slug">
        <button type="button" :aria-pressed="selecionados.includes(b.slug)" @click="emit('escolher', b.slug)">
          <span class="pl-vb-topo">
            <span class="pl-vb-nome">{{ b.label }}</span>
            <span class="pl-vb-n">{{ b.count }} {{ b.count === 1 ? 'imóvel' : 'imóveis' }}</span>
          </span>
          <span class="pl-vb-barra" aria-hidden="true"><i :style="{ width: `${(b.count / maior) * 100}%` }" /></span>
          <span class="pl-vb-preco">
            <template v-if="b.min === b.max">{{ formatBRL(b.min) }}{{ sufixo }}</template>
            <template v-else>{{ formatBRL(b.min) }} a {{ formatBRL(b.max) }}{{ sufixo }}</template>
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.pl-vb-nota {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--pl-ink2);
}
ul {
  display: grid;
  gap: 10px;
  grid-template-columns: 1fr;
  margin: 0;
  padding: 0;
  list-style: none;
}
@media (min-width: 620px) {
  ul {
    grid-template-columns: 1fr 1fr;
  }
}
@media (min-width: 1100px) {
  ul {
    grid-template-columns: repeat(3, 1fr);
  }
}
button {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  padding: 14px;
  border: 1px solid var(--pl-line);
  border-radius: var(--pl-r);
  background: var(--pl-sf);
  color: var(--pl-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
button:hover {
  border-color: var(--pl-primary);
}
button[aria-pressed='true'] {
  border-color: var(--pl-primary);
  background: var(--pl-tint2);
  box-shadow: inset 0 0 0 1px var(--pl-primary);
}
button:focus-visible {
  outline: 2px solid var(--pl-primary);
  outline-offset: 2px;
}
.pl-vb-topo {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  align-items: baseline;
}
.pl-vb-nome {
  font-weight: 700;
}
.pl-vb-n {
  font-size: 13px;
  color: var(--pl-ink2);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.pl-vb-barra {
  display: block;
  height: 8px;
  border-radius: 4px;
  background: var(--pl-tint2);
  overflow: hidden;
}
.pl-vb-barra i {
  display: block;
  height: 100%;
  background: var(--pl-primary);
}
.pl-vb-preco {
  font-size: 13px;
  color: var(--pl-ink2);
  font-variant-numeric: tabular-nums;
}
</style>
