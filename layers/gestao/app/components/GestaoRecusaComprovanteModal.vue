<script setup lang="ts">
import { MOTIVO_MAX } from '../../domain/analise-financeira'

/**
 * Recusa do comprovante que o cliente enviou. O motivo é obrigatório porque é o que o cliente lê na
 * Área do Cliente para saber o que reenviar: recusa sem explicação gera ligação e um novo envio igual ao primeiro.
 */
const props = defineProps<{ recusar: (motivo: string) => Promise<string | null> }>()

const dialog = ref<HTMLDialogElement | null>(null)
const titulo = ref('')
const motivo = ref('')
const erroCampo = ref('')
const erro = ref('')
const enviando = ref(false)

function abrir(c: { titulo: string }) {
  titulo.value = c.titulo
  motivo.value = ''
  erroCampo.value = ''
  erro.value = ''
  dialog.value?.showModal()
}
function fechar() {
  if (dialog.value?.open) dialog.value.close()
}
defineExpose({ abrir })

async function confirmar() {
  if (enviando.value) return
  erro.value = ''
  if (!motivo.value.trim()) {
    erroCampo.value = 'Informe o motivo da recusa.'
    document.getElementById('rz-motivo')?.focus()
    return
  }
  erroCampo.value = ''
  enviando.value = true
  try {
    const falha = await props.recusar(motivo.value.trim())
    if (falha) erro.value = falha
    else fechar()
  } finally {
    enviando.value = false
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(480px,calc(100vw-32px))] rounded-[14px] border-0 bg-[var(--paper)] p-0 text-[var(--ink)] shadow-[var(--shadow-lg)] backdrop:bg-black/45"
    aria-labelledby="recusa-titulo"
    data-testid="modal-recusa-comprovante"
    @click.self="fechar"
  >
    <form class="[display:grid] items-start gap-3 p-5" novalidate @submit.prevent="confirmar">
      <h2 id="recusa-titulo" class="m-0 text-[length:var(--fs-title-sm)] leading-snug font-bold">Recusar comprovante</h2>
      <p class="m-0 text-[var(--ink-soft)]">{{ titulo }}</p>
      <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
        <span>Motivo<span class="text-[var(--danger)]" aria-hidden="true"> *</span></span>
        <textarea
          id="rz-motivo"
          v-model="motivo"
          rows="3"
          :maxlength="MOTIVO_MAX"
          class="w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 py-2 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]"
          :aria-invalid="erroCampo ? 'true' : undefined"
          :aria-describedby="erroCampo ? 'rz-e-motivo' : undefined"
          data-testid="rz-motivo"
        />
        <span v-if="erroCampo" id="rz-e-motivo" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erroCampo }}</span>
        <span class="text-[length:var(--fs-caption)] font-normal text-[var(--ink-soft)]">O cliente lê este texto na Área do Cliente.</span>
      </label>
      <div class="min-h-[4.5rem]" aria-live="assertive">
        <p v-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 text-[length:var(--fs-label)] font-bold text-[var(--danger)]" data-testid="rz-erro">{{ erro }}</p>
      </div>
      <div class="mt-1 flex justify-end gap-2">
        <button type="button" class="min-h-11 cursor-pointer rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 font-bold hover:bg-[var(--brand-ghost)]" @click="fechar">Cancelar</button>
        <button type="submit" :disabled="enviando" :aria-busy="enviando" class="min-h-11 cursor-pointer rounded-[10px] border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-4 font-bold text-[var(--danger)] hover:opacity-90 disabled:cursor-wait disabled:opacity-60" data-testid="rz-confirmar">
          {{ enviando ? 'Recusando…' : 'Recusar comprovante' }}
        </button>
      </div>
    </form>
  </dialog>
</template>
