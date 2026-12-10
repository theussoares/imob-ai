<script setup lang="ts">
import { TEXTO_PUBLICAR, type FiltroRevisao, type ResumoParaPublicar } from '../../domain/vistoria-tela'

/**
 * Confirmação de Publicar, no lugar do `confirm()` do navegador: o resumo («2 itens sem estado vão como "não
 * vistoriado"») é o que evita publicar às cegas, e o `confirm()` não tem onde mostrá-lo. Cada exceção tem «Ver»,
 * que fecha a folha e filtra o laudo por ela: conferir antes de travar o texto não pode custar achar o item à mão.
 */
defineProps<{ aberta: boolean; resumo: ResumoParaPublicar; ocupado: boolean }>()
const emit = defineEmits<{ fechar: []; confirmar: []; ver: [filtro: FiltroRevisao] }>()

const itens = (n: number) => `${n} ${n === 1 ? 'item' : 'itens'}`
</script>

<template>
  <GestaoFolha :aberta="aberta" titulo="Publicar o laudo?" @fechar="emit('fechar')">
    <div class="[display:grid] gap-4 text-[15px]" data-testid="publicar-folha">
      <dl class="m-0 [display:grid] grid-cols-3 gap-2">
        <div class="[display:grid] gap-0.5 rounded-[10px] bg-[var(--surface)] px-3 py-2">
          <dt class="text-[13px] font-semibold text-[var(--ink-soft)]">itens</dt>
          <dd class="m-0 text-[18px] font-bold tabular-nums">{{ resumo.itens }}</dd>
        </div>
        <div class="[display:grid] gap-0.5 rounded-[10px] bg-[var(--surface)] px-3 py-2">
          <dt class="text-[13px] font-semibold text-[var(--ink-soft)]">fotos</dt>
          <dd class="m-0 text-[18px] font-bold tabular-nums">{{ resumo.fotos }}</dd>
        </div>
        <div class="[display:grid] gap-0.5 rounded-[10px] bg-[var(--surface)] px-3 py-2">
          <dt class="text-[13px] font-semibold text-[var(--ink-soft)]">vídeos</dt>
          <dd class="m-0 text-[18px] font-bold tabular-nums">{{ resumo.videos }}</dd>
        </div>
      </dl>

      <section v-if="resumo.ruim || resumo.naoFunciona || resumo.semEstado" class="[display:grid] gap-1" aria-labelledby="publicar-assim">
        <h3 id="publicar-assim" class="m-0 text-[13px] font-bold tracking-wide text-[var(--ink-soft)] uppercase">Vai no laudo assim</h3>
        <ul class="m-0 [display:grid] list-none gap-1 p-0">
          <li v-if="resumo.ruim" class="flex min-h-11 items-center gap-2">
            <span class="font-bold text-[var(--danger)]"><span aria-hidden="true">! </span>Ruim</span>
            <span class="flex-1">{{ itens(resumo.ruim) }}</span>
            <button type="button" class="min-h-11 min-w-11 cursor-pointer px-2 font-bold text-[var(--ink)] underline" aria-label="Ver os itens ruins" @click="emit('ver', 'ruim')">Ver</button>
          </li>
          <li v-if="resumo.naoFunciona" class="flex min-h-11 items-center gap-2">
            <span class="font-bold text-[var(--danger)]"><span aria-hidden="true">! </span>Não funciona</span>
            <span class="flex-1">{{ itens(resumo.naoFunciona) }}</span>
            <button type="button" class="min-h-11 min-w-11 cursor-pointer px-2 font-bold text-[var(--ink)] underline" aria-label="Ver os itens que não funcionam" @click="emit('ver', 'nao_funciona')">Ver</button>
          </li>
          <li v-if="resumo.semEstado" class="flex min-h-11 items-center gap-2" data-testid="publicar-sem-estado">
            <span class="flex-1">{{ itens(resumo.semEstado) }} sem estado vão como "não vistoriado"</span>
            <button type="button" class="min-h-11 min-w-11 cursor-pointer px-2 font-bold text-[var(--ink)] underline" aria-label="Ver os itens sem estado" @click="emit('ver', 'nao_avaliado')">Ver</button>
          </li>
        </ul>
      </section>

      <p class="m-0">{{ TEXTO_PUBLICAR }}</p>
    </div>
    <template #acoes>
      <button
        type="button"
        class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-5 font-bold text-[var(--ink)]"
        @click="emit('fechar')"
      >
        Voltar
      </button>
      <button
        type="button"
        class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-[var(--gestao-amarelo)] px-5 font-bold text-[#17171a] hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
        :disabled="ocupado"
        :aria-busy="ocupado"
        data-testid="vistoria-publicar-confirmar"
        @click="emit('confirmar')"
      >
        Publicar e enviar ao inquilino
      </button>
    </template>
  </GestaoFolha>
</template>
