<script setup lang="ts">
import type { GarantiaLocacao, Locacao, Pessoa, TipoGarantia } from '../../domain/types'

const TIPOS: TipoGarantia[] = ['Caução', 'Seguro-fiança', 'Fiador', 'Título de capitalização', 'Outra']

const props = defineProps<{ locacao: Locacao; podeEditar: boolean }>()
const emit = defineEmits<{ salvar: [dados: GarantiaLocacao] }>()

const tipo = ref<TipoGarantia>(props.locacao.garantia?.tipo ?? 'Caução')
const detalhe = ref(props.locacao.garantia?.detalhe ?? '')
// Cópia: editar a lista não pode mexer na locação do store antes de salvar.
const fiadores = ref<Pessoa[]>((props.locacao.garantia?.fiadores ?? []).map((f) => ({ ...f })))

// Escolher «Fiador» sem nenhum cadastrado abre já um bloco em branco, em vez de uma lista vazia sem o que preencher.
watch(tipo, (t) => {
  if (t === 'Fiador' && !fiadores.value.length) fiadores.value = [{ nome: '', cpf: '', telefone: '', email: '' }]
})

const ehFiador = computed(() => tipo.value === 'Fiador')

/**
 * Só vale liberar a Área do Cliente de um fiador que já está salvo: o índice da posição e o e-mail
 * que o servidor conhece são os da última gravação. Com a lista alterada, o controle some até salvar.
 */
const salvoComoFiador = computed(() => props.locacao.garantia?.tipo === 'Fiador')
const alterado = computed(() => JSON.stringify(fiadores.value) !== JSON.stringify(props.locacao.garantia?.fiadores ?? []) || !salvoComoFiador.value)

function salvar() {
  emit('salvar', { tipo: tipo.value, detalhe: detalhe.value, ...(ehFiador.value && { fiadores: fiadores.value }) })
}

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] disabled:cursor-not-allowed disabled:bg-[var(--surface)] disabled:text-[var(--ink-soft)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const rotulo = '[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold'
const botao =
  'min-h-11 cursor-pointer rounded-[10px] border border-[var(--brand)] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
</script>

<template>
  <form class="[display:grid] gap-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4" novalidate @submit.prevent="salvar">
    <h2 class="m-0 text-[length:var(--fs-body)] font-bold">Garantia</h2>
    <div class="[display:grid] gap-3 sm:grid-cols-2">
      <label :class="rotulo">
        Tipo
        <select v-model="tipo" :class="campo" :disabled="!podeEditar" data-testid="garantia-tipo">
          <option v-for="t in TIPOS" :key="t" :value="t">{{ t }}</option>
        </select>
      </label>
      <label :class="rotulo">Detalhes (valor, apólice…)<input v-model="detalhe" :class="campo" :disabled="!podeEditar" autocomplete="off" data-testid="garantia-detalhe" /></label>
    </div>
    <GestaoFiadores v-if="ehFiador" v-model="fiadores" :pode-editar="podeEditar">
      <template #acesso="{ indice }">
        <slot v-if="!alterado" name="acesso-fiador" :indice="indice" />
        <p v-else-if="podeEditar" class="m-0 text-[length:var(--fs-label)] text-[var(--ink-soft)]">Salve a garantia para liberar o acesso deste fiador.</p>
      </template>
    </GestaoFiadores>
    <div v-if="podeEditar"><button type="submit" :class="botao" data-testid="salvar-garantia">Salvar garantia</button></div>
  </form>
</template>
