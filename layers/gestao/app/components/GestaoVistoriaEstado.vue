<script setup lang="ts">
import type { EstadoVistoria } from '../../domain/types'
import { ROTULO_ESTADO_VISTORIA } from '../../domain/vistoria-respostas'

const props = defineProps<{ estado: EstadoVistoria }>()

// Mesmos pares de `GestaoStatusChip` (≥ 4,5:1). Âmbar é «esperando alguém do escritório», vermelho é
// «voltou com problema», verde é «o inquilino já recebeu».
const TONS: Record<EstadoVistoria, string> = {
  rascunho: 'bg-[#e7e9e6] text-[#2b2f33]',
  em_revisao: 'bg-[#fef3c7] text-[#78350f]',
  devolvida: 'bg-[#fee2e2] text-[#7f1d1d]',
  publicada: 'bg-[#dbeafe] text-[#1e3a8a]',
  aceita: 'bg-[#d1fae5] text-[#064e3b]',
  aprovada_por_decurso: 'bg-[#d1fae5] text-[#064e3b]',
  contestada: 'bg-[#fee2e2] text-[#7f1d1d]',
  substituida: 'bg-[#ede9fe] text-[#4c1d95]',
}
const tom = computed(() => TONS[props.estado])
</script>

<template>
  <span class="inline-flex min-h-6 items-center whitespace-nowrap rounded-full px-2.5 text-[length:var(--fs-caption)] font-bold" :class="tom" data-testid="vistoria-estado">
    {{ ROTULO_ESTADO_VISTORIA[estado] }}
  </span>
</template>
