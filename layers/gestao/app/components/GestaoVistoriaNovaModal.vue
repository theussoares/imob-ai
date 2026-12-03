<script setup lang="ts">
import { locacaoFinal } from '../../domain/locacao-status'
import type { Locacao, TipoVistoria } from '../../domain/types'
import type { Vistoriador } from '../../domain/vistoria-respostas'

/**
 * Nova vistoria: locação, tipo e quem vai fazer. Só a gestão abre (o botão some para os outros, e o servidor
 * responde 403 sem a chave `vistorias`). A locação pode vir fixa, quando o modal abre da etapa 6.
 *
 * As locações vêm da fatia `locacoes` do store, pedida só aqui, ao abrir: a lista de vistorias não pede
 * nenhuma fatia, porque o vistoriador recebe 403 nelas e a tela dele quebraria.
 */
const emit = defineEmits<{ criada: [id: string] }>()

const store = useGestaoStore()
const dialog = ref<HTMLDialogElement | null>(null)
const locacaoFixa = ref<string | null>(null)
const locacaoId = ref('')
const tipo = ref<TipoVistoria>('entrada')
const vistoriadorId = ref('')
const vistoriadores = ref<Vistoriador[]>([])
const erro = ref('')
const enviando = ref(false)
const carregando = ref(false)

// Encerrada ou arquivada não recebe vistoria (o servidor recusa com 409/404); fora da lista evita a viagem.
const locacoes = computed<Locacao[]>(() => store.locacoesVisiveis.value.filter((l) => !l.arquivado && !locacaoFinal(l.status)))

async function abrir(opcoes: { locacaoId?: string; tipo?: TipoVistoria } = {}) {
  locacaoFixa.value = opcoes.locacaoId ?? null
  locacaoId.value = opcoes.locacaoId ?? ''
  tipo.value = opcoes.tipo ?? 'entrada'
  erro.value = ''
  dialog.value?.showModal()
  carregando.value = true
  try {
    const [vs] = await Promise.all([store.vistorias.vistoriadores(), locacaoFixa.value ? null : store.carregar(false, ['locacoes'])])
    if (vs.ok) {
      vistoriadores.value = vs.vistoriadores
      vistoriadorId.value = vistoriadorId.value || vs.vistoriadores[0]?.id || ''
    } else erro.value = vs.erro
  } finally {
    carregando.value = false
  }
}
function fechar() {
  if (dialog.value?.open) dialog.value.close()
}
defineExpose({ abrir })

async function confirmar() {
  if (enviando.value) return
  erro.value = ''
  if (!locacaoId.value) return void (erro.value = 'Escolha a locação.')
  if (!vistoriadorId.value) return void (erro.value = 'Escolha quem vai fazer a vistoria.')
  enviando.value = true
  try {
    const r = await store.vistorias.criar({ locacaoId: locacaoId.value, tipo: tipo.value, vistoriadorId: vistoriadorId.value })
    if (!r.ok) return void (erro.value = r.erro)
    fechar()
    emit('criada', r.vistoria.id)
  } finally {
    enviando.value = false
  }
}

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(520px,calc(100vw-32px))] rounded-[14px] border-0 bg-[var(--paper)] p-0 text-[var(--ink)] shadow-[var(--shadow-lg)] backdrop:bg-black/45"
    aria-labelledby="nova-vistoria-titulo"
    data-testid="modal-nova-vistoria"
    @click.self="fechar"
  >
    <form class="[display:grid] items-start gap-3 p-5" novalidate @submit.prevent="confirmar">
      <h2 id="nova-vistoria-titulo" class="m-0 text-[length:var(--fs-title-sm)] leading-snug font-bold">Nova vistoria</h2>

      <label v-if="!locacaoFixa" class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
        Locação
        <select v-model="locacaoId" :class="campo" :disabled="carregando" data-testid="nv-locacao">
          <option value="">{{ carregando ? 'Carregando…' : 'Escolha' }}</option>
          <option v-for="l in locacoes" :key="l.id" :value="l.id">{{ l.id }} · {{ l.imovel }}</option>
        </select>
      </label>
      <p v-else class="m-0 text-[var(--ink-soft)]">Locação {{ locacaoFixa }}</p>

      <fieldset class="m-0 flex flex-wrap gap-4 border-0 p-0">
        <legend class="mb-1 text-[length:var(--fs-label)] font-semibold">Tipo</legend>
        <label class="inline-flex min-h-11 items-center gap-2"><input v-model="tipo" type="radio" value="entrada" data-testid="nv-tipo-entrada" /> Entrada</label>
        <label class="inline-flex min-h-11 items-center gap-2"><input v-model="tipo" type="radio" value="saida" data-testid="nv-tipo-saida" /> Saída</label>
      </fieldset>

      <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
        Vistoriador
        <select v-model="vistoriadorId" :class="campo" :disabled="carregando" data-testid="nv-vistoriador">
          <option v-for="v in vistoriadores" :key="v.id" :value="v.id">{{ v.nome }}</option>
        </select>
        <span class="text-[length:var(--fs-caption)] font-normal text-[var(--ink-soft)]">Só ele edita o rascunho. Você pode reatribuir enquanto a vistoria não for publicada.</span>
      </label>

      <div class="min-h-[3rem]" aria-live="assertive">
        <p v-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 text-[length:var(--fs-label)] font-bold text-[var(--danger)]" data-testid="nv-erro">{{ erro }}</p>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" class="min-h-11 cursor-pointer rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 font-bold hover:bg-[var(--brand-ghost)]" @click="fechar">Cancelar</button>
        <button
          type="submit"
          :disabled="enviando || carregando"
          :aria-busy="enviando"
          class="min-h-11 cursor-pointer rounded-[10px] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
          data-testid="nv-criar"
        >
          {{ enviando ? 'Criando…' : 'Criar vistoria' }}
        </button>
      </div>
    </form>
  </dialog>
</template>
