<script setup lang="ts">
import type { Pessoa } from '../../domain/types'

/**
 * Lista de fiadores da garantia (até 3), com `v-model` de `Pessoa[]`. É componente próprio porque
 * a locação já vigente (modal «Contrato já vigente») usa a mesma lista. A regra (CPF de 11 ou 14
 * dígitos, nome obrigatório) é do domínio e do servidor: aqui a tela só junta os dados e deixa a
 * frase de erro de quem salva chegar ao operador.
 *
 * O slot `acesso` recebe o índice: a página da locação encaixa ali o controle da Área do Cliente,
 * que o modal de abertura não tem (ainda não há locação nem vínculo).
 */
const MAX = 3
const modelo = defineModel<Pessoa[]>({ default: () => [] })
defineProps<{ podeEditar: boolean }>()

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] disabled:cursor-not-allowed disabled:bg-[var(--surface)] disabled:text-[var(--ink-soft)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const rotulo = '[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold'
const botao =
  'min-h-11 cursor-pointer rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3.5 font-bold hover:bg-[var(--brand-ghost)] disabled:cursor-not-allowed disabled:opacity-50'

const adicionar = () => {
  if (modelo.value.length < MAX) modelo.value = [...modelo.value, { nome: '', cpf: '', telefone: '', email: '' }]
}
const remover = (i: number) => (modelo.value = modelo.value.filter((_, j) => j !== i))
const atualizar = (i: number, parte: Partial<Pessoa>) => (modelo.value = modelo.value.map((f, j) => (j === i ? { ...f, ...parte } : f)))
</script>

<template>
  <div class="[display:grid] gap-3" data-testid="fiadores">
    <fieldset v-for="(f, i) in modelo" :key="i" class="[display:grid] gap-3 rounded-[10px] border border-[var(--line)] p-3" :data-testid="`fiador-${i}`">
      <legend class="px-1 text-[length:var(--fs-label)] font-bold">Fiador {{ i + 1 }}</legend>
      <div class="[display:grid] items-start gap-3 sm:grid-cols-2">
        <label :class="rotulo">Nome<input :value="f.nome" :class="campo" :disabled="!podeEditar" autocomplete="off" data-testid="fiador-nome" @input="atualizar(i, { nome: ($event.target as HTMLInputElement).value })" /></label>
        <label :class="rotulo">CPF ou CNPJ<input :value="f.cpf" :class="campo" :disabled="!podeEditar" inputmode="numeric" autocomplete="off" data-testid="fiador-cpf" @input="atualizar(i, { cpf: ($event.target as HTMLInputElement).value })" /></label>
        <label :class="rotulo">Telefone<GestaoCampoTelefone :model-value="f.telefone ?? ''" :classe="campo" :disabled="!podeEditar" data-testid="fiador-telefone" @update:model-value="atualizar(i, { telefone: $event })" /></label>
        <label :class="rotulo">E-mail<input :value="f.email ?? ''" :class="campo" :disabled="!podeEditar" type="email" autocomplete="off" data-testid="fiador-email" @input="atualizar(i, { email: ($event.target as HTMLInputElement).value })" /></label>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <slot name="acesso" :indice="i" />
        <button v-if="podeEditar" type="button" :class="[botao, 'ml-auto']" :aria-label="`Remover fiador ${i + 1}`" data-testid="remover-fiador" @click="remover(i)">Remover</button>
      </div>
    </fieldset>
    <div v-if="podeEditar">
      <button type="button" :class="botao" :disabled="modelo.length >= MAX" data-testid="adicionar-fiador" @click="adicionar">
        {{ modelo.length >= MAX ? `Máximo de ${MAX} fiadores` : '+ Adicionar fiador' }}
      </button>
    </div>
  </div>
</template>
