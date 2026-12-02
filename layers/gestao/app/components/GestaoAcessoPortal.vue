<script setup lang="ts">
import type { AcessoPortal } from '../../domain/portal-acesso'

/**
 * Controle «Liberar Área do Cliente» de UMA pessoa. Só apresenta: quem chama decide se ele existe
 * (permissão `convidar` e flag `portal`), faz a confirmação do Revogar e fala com o servidor.
 * O motivo do bloqueio vem pronto do servidor; a tela só o mostra, ao lado do botão desabilitado,
 * e não em `title`, que não aparece no toque nem para leitor de tela.
 */
const props = defineProps<{ acesso: AcessoPortal; ocupado?: boolean }>()
const emit = defineEmits<{ liberar: []; revogar: [] }>()

const idMotivo = useId()
// Vínculo com bloqueio = a pessoa saiu da locação: o acesso existe e só resta revogá-lo.
const orfao = computed(() => !!props.acesso.vinculoId && !!props.acesso.motivoBloqueio)
const liberado = computed(() => !!props.acesso.vinculoId && !orfao.value)

const botao =
  'min-h-11 cursor-pointer rounded-[10px] border border-[var(--brand)] bg-[var(--paper)] px-3.5 font-bold text-[var(--brand)] hover:bg-[var(--brand-ghost)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-[var(--paper)]'
const botaoRevogar =
  'min-h-11 cursor-pointer rounded-[10px] border border-[var(--danger-line)] bg-[var(--paper)] px-3.5 font-bold text-[var(--danger)] hover:bg-[var(--danger-ghost)] disabled:cursor-not-allowed disabled:opacity-50'
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="acesso-portal" :data-pessoa="acesso.pessoaRef">
    <template v-if="orfao">
      <div class="min-w-0">
        <p class="m-0 font-semibold text-[var(--danger)]" data-testid="acesso-orfao">
          {{ acesso.nome || 'Pessoa removida' }}<span v-if="acesso.email" class="font-normal text-[var(--ink-soft)]"> · {{ acesso.email }}</span>
        </p>
        <p class="m-0 text-[length:var(--fs-label)] text-[var(--ink-soft)]">{{ acesso.motivoBloqueio }} O acesso à Área do Cliente continua ativo.</p>
      </div>
      <button type="button" :class="botaoRevogar" :disabled="ocupado" data-testid="revogar-acesso" @click="emit('revogar')">Revogar</button>
    </template>

    <template v-else-if="liberado">
      <span class="inline-flex min-h-11 items-center gap-1.5 font-bold text-[var(--ok)]" data-testid="acesso-liberado">
        <span aria-hidden="true">✓</span> Acesso liberado
        <span v-if="acesso.email" class="font-normal text-[var(--ink-soft)]">· {{ acesso.email }}</span>
      </span>
      <button type="button" :class="botaoRevogar" :disabled="ocupado" data-testid="revogar-acesso" @click="emit('revogar')">Revogar</button>
    </template>

    <template v-else>
      <button
        type="button"
        :class="botao"
        :disabled="ocupado || !!acesso.motivoBloqueio"
        :aria-describedby="acesso.motivoBloqueio ? idMotivo : undefined"
        data-testid="liberar-acesso"
        @click="emit('liberar')"
      >
        Liberar Área do Cliente
      </button>
      <span v-if="acesso.motivoBloqueio" :id="idMotivo" class="text-[length:var(--fs-label)] text-[var(--ink-soft)]" data-testid="acesso-motivo">{{ acesso.motivoBloqueio }}</span>
    </template>
  </div>
</template>
