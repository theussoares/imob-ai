<script setup lang="ts">
import { ACEITA_ARQUIVO, validarArquivo } from '../../domain/documentos'

/**
 * Anexar ou substituir o boleto de uma cobrança: arquivo (obrigatório) e linha digitável (opcional).
 * A linha é conferida aqui só para mostrar o erro no campo; o domínio confere de novo, porque o
 * servidor nunca confia na tela. Quem sobe o arquivo é a página (precisa saber a locação): o modal
 * entrega o `File` e mostra a frase de erro que ela devolver.
 */
const props = defineProps<{ enviar: (arquivo: File, linhaDigitavel: string) => Promise<string | null> }>()

const dialog = ref<HTMLDialogElement | null>(null)
const titulo = ref('')
const substituindo = ref(false)
const arquivo = ref<File | null>(null)
const linha = ref('')
const erros = ref<Partial<Record<'arquivo' | 'linha', string>>>({})
const erro = ref('')
const enviando = ref(false)

function abrir(c: { titulo: string; substituindo: boolean }) {
  titulo.value = c.titulo
  substituindo.value = c.substituindo
  arquivo.value = null
  linha.value = ''
  erros.value = {}
  erro.value = ''
  dialog.value?.showModal()
}
function fechar() {
  if (dialog.value?.open) dialog.value.close()
}
defineExpose({ abrir })

function escolher(e: Event) {
  arquivo.value = (e.target as HTMLInputElement).files?.[0] ?? null
}

function conferir() {
  const e: typeof erros.value = {}
  if (!arquivo.value) e.arquivo = 'Escolha o arquivo do boleto.'
  else {
    const msg = validarArquivo(arquivo.value.name, arquivo.value.size)
    if (msg) e.arquivo = msg
  }
  // Colar com pontos e espaços é o normal: conta só os números, como o domínio.
  const digitos = linha.value.replace(/\D/g, '')
  if (linha.value.trim() && digitos.length !== 47 && digitos.length !== 48) e.linha = 'A linha digitável deve ter 47 ou 48 números.'
  erros.value = e
  return e
}

async function confirmar() {
  if (enviando.value) return
  erro.value = ''
  const e = conferir()
  const primeiro = (['arquivo', 'linha'] as const).find((k) => e[k])
  if (primeiro) {
    document.getElementById(`bl-${primeiro}`)?.focus()
    return
  }
  enviando.value = true
  try {
    const falha = await props.enviar(arquivo.value!, linha.value)
    if (falha) erro.value = falha
    else fechar()
  } finally {
    enviando.value = false
  }
}

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const rotulo = '[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold'
const msgErro = 'text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]'
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(480px,calc(100vw-32px))] rounded-[14px] border-0 bg-[var(--paper)] p-0 text-[var(--ink)] shadow-[var(--shadow-lg)] backdrop:bg-black/45"
    aria-labelledby="boleto-titulo"
    data-testid="modal-boleto"
    @click.self="fechar"
  >
    <form class="[display:grid] items-start gap-3 p-5" novalidate @submit.prevent="confirmar">
      <h2 id="boleto-titulo" class="m-0 text-[length:var(--fs-title-sm)] leading-snug font-bold">{{ substituindo ? 'Substituir boleto' : 'Anexar boleto' }}</h2>
      <p class="m-0 text-[var(--ink-soft)]">{{ titulo }}</p>
      <p v-if="substituindo" class="m-0 rounded-lg bg-[var(--brand-ghost)] px-3 py-2 text-[length:var(--fs-label)] font-semibold">
        O cliente passa a ver só o boleto novo. O anterior continua em Documentos.
      </p>

      <label :class="rotulo">
        <span>Arquivo do boleto<span class="text-[var(--danger)]" aria-hidden="true"> *</span></span>
        <input
          id="bl-arquivo"
          type="file"
          :accept="ACEITA_ARQUIVO"
          class="min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 py-2 text-[length:var(--fs-ui)] file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-[var(--brand-ghost)] file:px-3 file:py-1.5 file:font-bold"
          :aria-invalid="erros.arquivo ? 'true' : undefined"
          :aria-describedby="erros.arquivo ? 'bl-e-arquivo' : undefined"
          data-testid="bl-arquivo"
          @change="escolher"
        />
        <span v-if="erros.arquivo" id="bl-e-arquivo" :class="msgErro">{{ erros.arquivo }}</span>
      </label>
      <label :class="rotulo">
        Linha digitável (opcional)
        <input
          id="bl-linha"
          v-model="linha"
          :class="campo"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="erros.linha ? 'true' : undefined"
          :aria-describedby="erros.linha ? 'bl-e-linha' : undefined"
          data-testid="bl-linha"
        />
        <span v-if="erros.linha" id="bl-e-linha" :class="msgErro">{{ erros.linha }}</span>
      </label>
      <p class="m-0 text-[length:var(--fs-caption)] text-[var(--ink-soft)]"><span class="text-[var(--danger)]" aria-hidden="true">*</span> campo obrigatório</p>

      <!-- Espaço do erro sempre reservado: com ele aparecendo o modal crescia e o botão saía de baixo do cursor. -->
      <div class="min-h-[4.5rem]" aria-live="assertive">
        <p v-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 text-[length:var(--fs-label)] font-bold text-[var(--danger)]" data-testid="bl-erro">{{ erro }}</p>
      </div>
      <div class="mt-1 flex justify-end gap-2">
        <button type="button" class="min-h-11 cursor-pointer rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 font-bold hover:bg-[var(--brand-ghost)]" @click="fechar">Cancelar</button>
        <button type="submit" :disabled="enviando" :aria-busy="enviando" class="min-h-11 cursor-pointer rounded-[10px] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-wait disabled:opacity-60" data-testid="bl-confirmar">
          {{ enviando ? 'Enviando…' : substituindo ? 'Substituir' : 'Anexar' }}
        </button>
      </div>
    </form>
  </dialog>
</template>
