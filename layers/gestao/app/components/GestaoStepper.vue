<script setup lang="ts">
import { situacaoEtapaLocacao } from '../../domain/locacao-status'
import { ETAPAS_VENDA } from '../../domain/status'

const props = defineProps<{
  /** nomes das etapas; sem isto, as 8 da venda */
  nomes?: readonly string[]
  /** etapa que o usuário está olhando (1..8) */
  vista: number
  /** etapa em que o processo está de fato */
  atual: number
  concluidas: boolean[]
  /** etapas (1..8) que o contrato já vigente nunca vai cumprir aqui; só a locação tem */
  dispensadas?: number[]
}>()
const situacao = (n: number) => situacaoEtapaLocacao(n, { concluidas: props.concluidas, dispensadas: props.dispensadas, atual: props.atual })
const emit = defineEmits<{ ir: [etapa: number] }>()
</script>

<template>
  <!--
    Rolável no mobile: 8 etapas não cabem em 375px e quebrar em várias linhas
    esconderia a ordem. `min-w-max` mantém o passo com largura própria. No desktop
    as colunas se ajustam (mínimo de 9rem: «Acompanhamento» cabe inteira) e o nome quebra
    só entre palavras, nunca no meio («Documen tos» era o `break-words` em coluna estreita);
    faltando largura, a linha desce para uma segunda fileira em vez de abreviar.
  -->
  <nav aria-label="Etapas do processo" class="overflow-x-auto pb-1" data-testid="stepper">
    <ol class="m-0 flex min-w-max list-none gap-2 p-0 lg:min-w-0 lg:[display:grid] lg:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
      <li v-for="(nome, i) in props.nomes ?? ETAPAS_VENDA" :key="nome" class="lg:min-w-0">
        <button
          type="button"
          :data-testid="`etapa-${i + 1}`"
          :aria-current="vista === i + 1 ? 'step' : undefined"
          class="flex min-h-11 min-w-32 cursor-pointer lg:h-full lg:w-full lg:min-w-0 flex-col items-start justify-center rounded-[10px] border px-3 py-1.5 text-left"
          :class="
            vista === i + 1
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--on-brand)]'
              : 'border-[var(--line-2)] bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--brand-ghost)]'
          "
          @click="emit('ir', i + 1)"
        >
          <span class="text-[length:var(--fs-caption)] font-bold">
            <span v-if="situacao(i + 1).feita" aria-hidden="true">✓ </span>Etapa {{ i + 1 }}
          </span>
          <span class="max-w-full text-[length:var(--fs-ui)] font-semibold leading-tight [overflow-wrap:normal] [word-break:normal] hyphens-none">{{ nome }}</span>
          <!-- Estado em texto: cor/ícone sozinhos não bastam (daltonismo, leitor de tela). -->
          <span
            class="text-[length:var(--fs-caption)]"
            :class="vista === i + 1 ? 'text-[var(--on-brand)] opacity-85' : 'text-[var(--ink-soft)]'"
          >
            {{ situacao(i + 1).texto }}
          </span>
          <span v-if="situacao(i + 1).dica" class="text-[length:var(--fs-caption)]" :class="vista === i + 1 ? 'text-[var(--on-brand)] opacity-85' : 'text-[var(--ink-soft)]'" :data-testid="`etapa-${i + 1}-dica`">
            {{ situacao(i + 1).dica }}
          </span>
        </button>
      </li>
    </ol>
  </nav>
</template>
