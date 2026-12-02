<script setup lang="ts">
import type { LaudoVistoria } from '../../domain/types'
import type { LaudoVigente } from '../../domain/vistoria-laudo'
import { linhasDaComparacao, resumoDaComparacao } from '../../domain/vistoria-modelo'

/**
 * Entrada × saída lado a lado, por item. O editor já mostra «Na entrada: …» debaixo de cada item da saída; o
 * que só esta lista mostra é o item REMOVIDO (sumiu da saída, então não tem onde aparecer lá) e o resumo de
 * quantos mudaram, que é a pergunta da gestão antes de falar de caução.
 *
 * Abre só com as diferenças: numa saída de quarenta itens iguais, a lista inteira esconderia os três que
 * importam. «Mostrar os iguais» existe porque o item igual também é prova (o inquilino devolveu como recebeu).
 */
const props = defineProps<{ entrada: LaudoVigente; saida: LaudoVistoria; entradaId?: string | null }>()

const todos = ref(false)
const comparacao = computed(() => linhasDaComparacao(props.entrada, props.saida))
const grupos = computed(() =>
  comparacao.value.ambientes
    .map((g) => ({ ...g, itens: todos.value ? g.itens : g.itens.filter((i) => i.tipo !== 'igual') }))
    .filter((g) => g.itens.length),
)

const ROTULO = { igual: 'Igual', mudou: 'Mudou', novo: 'Novo na saída', removido: 'Não está na saída' } as const
const COR = {
  igual: 'border-[var(--line)] text-[var(--ink-soft)]',
  mudou: 'border-[var(--gestao-amarelo)] text-[var(--ink)]',
  novo: 'border-[var(--brand)] text-[var(--brand)]',
  removido: 'border-[var(--danger-line)] text-[var(--danger)]',
} as const
</script>

<template>
  <section class="[display:grid] gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="comparacao-titulo" data-testid="vistoria-comparacao">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 id="comparacao-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Comparação com a entrada</h2>
        <p class="m-0 text-[var(--ink-soft)]" data-testid="comparacao-resumo">
          {{ resumoDaComparacao(comparacao.resumo) }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <NuxtLink v-if="entradaId" :to="`/gestao/vistorias/${entradaId}`" class="font-semibold text-[var(--brand)]" data-testid="comparacao-abrir-entrada">Abrir a vistoria de entrada</NuxtLink>
        <label class="flex items-center gap-2 font-semibold">
          <input v-model="todos" type="checkbox" class="size-4" data-testid="comparacao-todos" />
          Mostrar os iguais
        </label>
      </div>
    </div>

    <p v-if="!grupos.length" class="m-0 text-[var(--ink-soft)]" data-testid="comparacao-sem-diferenca">Nenhuma diferença registrada entre a entrada e a saída.</p>
    <div v-for="g in grupos" :key="g.ambiente" class="[display:grid] gap-2">
      <h3 class="m-0 font-bold">{{ g.ambiente }}</h3>
      <article v-for="(i, n) in g.itens" :key="n" class="[display:grid] gap-2 rounded-[10px] border-l-4 bg-[var(--surface)] p-3 md:grid-cols-[minmax(8rem,12rem)_1fr_1fr]" :class="COR[i.tipo]" data-testid="comparacao-item">
        <div class="[display:grid] content-start gap-0.5">
          <strong class="text-[var(--ink)]">{{ i.nome }}</strong>
          <span class="text-[length:var(--fs-caption)] font-bold">{{ ROTULO[i.tipo] }}{{ i.campos.length ? `: ${i.campos.join(', ')}` : '' }}</span>
        </div>
        <div class="[display:grid] content-start gap-0.5 text-[var(--ink)]">
          <span class="text-[length:var(--fs-caption)] font-bold text-[var(--ink-soft)]">Na entrada</span>
          <span>{{ i.entrada || '—' }}</span>
        </div>
        <div class="[display:grid] content-start gap-0.5 text-[var(--ink)]">
          <span class="text-[length:var(--fs-caption)] font-bold text-[var(--ink-soft)]">Na saída</span>
          <span>{{ i.saida || '—' }}</span>
        </div>
      </article>
    </div>
  </section>
</template>
