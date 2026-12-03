<script setup lang="ts">
import { rotuloQuando } from '../../domain/fuso'
import type { OcorrenciaDaGestao } from '../../domain/vistoria-respostas'

/**
 * Um problema relatado pelo inquilino (a goteira), como a gestão o lê: na fila «Problemas não vistos» e, na
 * saída, como referência ao lado da comparação.
 *
 * «Marcar como visto» é o único gesto: o relato não tem resposta pelo sistema. A conversa com o inquilino segue
 * pelo canal de sempre, e o visto existe para a fila esvaziar e para o inquilino parar de anexar fotos (o
 * servidor recusa foto em relato já visto). Uma resposta escrita foi descartada: viraria um chat que a
 * imobiliária teria de vigiar, e a política de privacidade teria mais um texto a descrever.
 */
const props = defineProps<{ ocorrencia: OcorrenciaDaGestao; podeMarcar?: boolean; comImovel?: boolean }>()
const emit = defineEmits<{ vista: [ocorrencia: OcorrenciaDaGestao] }>()

const store = useGestaoStore()
const toast = useToast()
const marcando = ref(false)

async function marcar() {
  marcando.value = true
  try {
    const r = await store.vistorias.marcarVisto(props.ocorrencia.id)
    if (!r.ok) return void toast.error(r.erro)
    emit('vista', r.ocorrencia)
  } finally {
    marcando.value = false
  }
}

async function abrirFoto(midiaId: string) {
  const r = await store.vistorias.urlMidiaOcorrencia(props.ocorrencia.id, midiaId)
  if (!r.ok) return void toast.error(r.erro)
  if (!r.url) return void toast.success('No demo os arquivos não são guardados: não há o que abrir.')
  window.open(r.url, '_blank', 'noopener')
}
</script>

<template>
  <article class="[display:grid] gap-2 rounded-[10px] border border-[var(--line)] border-l-4 bg-[var(--surface)] p-3" :class="ocorrencia.vistoEm ? 'border-l-[var(--line-2)]' : 'border-l-[var(--gestao-amarelo)]'" data-testid="ocorrencia">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <div class="[display:grid] gap-0.5">
        <NuxtLink v-if="comImovel" :to="`/gestao/locacao/${ocorrencia.locacaoId}`" class="font-bold text-[var(--brand)]">{{ ocorrencia.imovel.endereco || ocorrencia.locacaoId }}</NuxtLink>
        <span class="text-[length:var(--fs-caption)] text-[var(--ink-soft)]">
          Relatado por {{ ocorrencia.autorNome ?? 'inquilino (cadastro removido)' }} em {{ rotuloQuando(ocorrencia.criadaEm) }}
        </span>
      </div>
      <span v-if="ocorrencia.vistoEm" class="text-[length:var(--fs-caption)] font-bold text-[var(--ink-soft)]" data-testid="ocorrencia-vista">
        Visto{{ ocorrencia.vistoPorNome ? ` por ${ocorrencia.vistoPorNome}` : '' }} em {{ rotuloQuando(ocorrencia.vistoEm) }}
      </span>
    </div>
    <p class="m-0 whitespace-pre-line text-[var(--ink)]">{{ ocorrencia.texto }}</p>
    <div v-if="ocorrencia.midias.length" class="flex flex-wrap gap-3">
      <button v-for="(m, n) in ocorrencia.midias" :key="m.id" type="button" class="min-h-11 cursor-pointer font-semibold text-[var(--brand)] underline" @click="abrirFoto(m.id)">
        Foto {{ n + 1 }}
      </button>
    </div>
    <button
      v-if="podeMarcar && !ocorrencia.vistoEm"
      type="button"
      class="inline-flex min-h-11 w-fit cursor-pointer items-center justify-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] hover:bg-[var(--brand-ghost)] disabled:cursor-wait disabled:opacity-60"
      :disabled="marcando"
      data-testid="ocorrencia-marcar"
      @click="marcar"
    >
      Marcar como visto
    </button>
  </article>
</template>
