<script setup lang="ts">
import type { CampoCorrigivel, CampoItem, CorrecaoItem, LaudoVistoria } from '../../domain/types'
import { correcaoDoFormulario, erroNasCorrecoes, type LaudoVigente } from '../../domain/vistoria-laudo'
import { numeracao, OPCOES_ESTADO, OPCOES_MATERIAL, OPCOES_PINTURA, type OpcaoVistoria } from '../../domain/vistoria-modelo'

/**
 * Correções de um laudo publicado e contestado. Não edita o laudo: monta a lista de correções que o servidor
 * guarda à parte (coluna `adendos`), cada uma com a justificativa que o PDF imprime ao lado.
 *
 * Campo em branco é «manter», e o valor vigente aparece como dica. Partir dos valores atuais preenchidos faria
 * todo campo tocado por engano virar correção, e o PDF diria que o adendo mudou o que não mudou.
 *
 * Os itens contestados já entram na lista (`sugeridos`): é a eles que a gestão responde. Os demais entram por
 * escolha, porque o inquilino toma ciência do laudo corrigido inteiro de novo.
 */
const props = defineProps<{ original: LaudoVistoria; vigente: LaudoVigente; sugeridos: string[]; ocupado: boolean }>()
const emit = defineEmits<{ publicar: [correcoes: CorrecaoItem[]] }>()

interface Linha {
  itemId: string
  valores: Partial<Record<CampoCorrigivel, string>>
  justificativa: string
}

const numeros = computed(() => numeracao(props.original))
const itens = computed(() => new Map(props.vigente.ambientes.flatMap((a) => a.itens).map((i) => [i.id, i])))
const linhas = ref<Linha[]>([])
const escolhido = ref('')
const erro = ref('')

watch(
  () => props.sugeridos,
  (ids) => {
    linhas.value = ids.filter((id) => itens.value.has(id)).map((itemId) => ({ itemId, valores: {}, justificativa: '' }))
  },
  { immediate: true },
)

const disponiveis = computed(() =>
  props.vigente.ambientes.flatMap((a) => a.itens.filter((i) => !linhas.value.some((l) => l.itemId === i.id)).map((i) => ({ id: i.id, rotulo: `${numeros.value.get(i.id)} ${i.nome} (${a.nome})` }))),
)

function adicionar() {
  if (!escolhido.value) return
  linhas.value.push({ itemId: escolhido.value, valores: {}, justificativa: '' })
  escolhido.value = ''
}

const OPCOES: Partial<Record<CampoItem, OpcaoVistoria[]>> = { material: OPCOES_MATERIAL, pintura: OPCOES_PINTURA, estado: OPCOES_ESTADO }
const ROTULO_CAMPO: Record<CampoItem, string> = { material: 'Material', pintura: 'Pintura', cor: 'Cor', estado: 'Estado', leitura: 'Leitura', quantidade: 'Quantidade' }
const atual = (itemId: string, c: CampoItem) => {
  const v = itens.value.get(itemId)?.[c]
  return OPCOES[c]?.find((o) => o.valor === v)?.rotulo ?? (v === undefined || v === '' ? '—' : String(v))
}

function publicar() {
  erro.value = ''
  const correcoes = linhas.value.map((l) => correcaoDoFormulario(itens.value.get(l.itemId)!, l.valores, l.justificativa))
  // As mesmas recusas do servidor, antes de abrir o confirm: a gestão corrige aqui sem perder o que escreveu.
  // O que muda antes do porquê: no formulário em branco, «diga por que» apontaria o campo errado.
  const e = erroNasCorrecoes(props.original, correcoes)
  if (e) return void (erro.value = e)
  if (correcoes.some((c) => !c.justificativa)) return void (erro.value = 'Diga por que cada item foi corrigido.')
  emit('publicar', correcoes)
}

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const btn =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] hover:bg-[var(--brand-ghost)] disabled:cursor-wait disabled:opacity-60'
</script>

<template>
  <section class="[display:grid] gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="adendo-titulo" data-testid="adendo-editor">
    <div>
      <h2 id="adendo-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Adendo</h2>
      <p class="m-0 text-[var(--ink-soft)]">O laudo publicado não muda. As correções saem num adendo, com a justificativa, e o inquilino recebe o laudo corrigido para nova ciência.</p>
    </div>

    <fieldset v-for="(l, n) in linhas" :key="l.itemId" class="m-0 [display:grid] gap-2 rounded-[10px] border border-[var(--line)] p-3" data-testid="adendo-item">
      <legend class="px-1 font-bold">{{ numeros.get(l.itemId) }} · {{ itens.get(l.itemId)?.nome }}</legend>
      <div class="[display:grid] gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label v-for="c in itens.get(l.itemId)?.campos ?? []" :key="c" class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
          {{ ROTULO_CAMPO[c] }}
          <select v-if="OPCOES[c]" v-model="l.valores[c]" :class="campo" :data-testid="`adendo-campo-${c}`">
            <option :value="undefined">Manter ({{ atual(l.itemId, c) }})</option>
            <option v-for="o in OPCOES[c]" :key="o.valor" :value="o.valor">{{ o.rotulo }}</option>
          </select>
          <input
            v-else
            v-model="l.valores[c]"
            :placeholder="`Manter (${atual(l.itemId, c)})`"
            :inputmode="c === 'cor' ? 'text' : 'decimal'"
            :maxlength="c === 'cor' ? 60 : undefined"
            :class="campo"
            :data-testid="`adendo-campo-${c}`"
          />
        </label>
      </div>
      <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
        Nova observação
        <textarea v-model="l.valores.observacao" rows="2" maxlength="4000" :class="campo" class="py-2" :placeholder="itens.get(l.itemId)?.observacao || 'Em branco mantém a atual'" data-testid="adendo-observacao" />
      </label>
      <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
        Por que este item foi corrigido
        <textarea v-model="l.justificativa" rows="2" maxlength="2000" :class="campo" class="py-2" data-testid="adendo-justificativa" />
        <span class="text-[length:var(--fs-caption)] font-normal text-[var(--ink-soft)]">Sai no laudo impresso, ao lado da correção, e o inquilino lê.</span>
      </label>
      <div class="flex justify-end">
        <button type="button" :class="btn" class="text-[var(--danger)]" @click="linhas.splice(n, 1)">Tirar do adendo</button>
      </div>
    </fieldset>

    <form v-if="disponiveis.length" class="flex flex-wrap items-end gap-2" @submit.prevent="adicionar">
      <label class="[display:grid] min-w-56 flex-1 gap-1 text-[length:var(--fs-label)] font-semibold">
        Corrigir outro item
        <select v-model="escolhido" :class="campo" data-testid="adendo-escolher-item">
          <option value="">Escolha o item…</option>
          <option v-for="i in disponiveis" :key="i.id" :value="i.id">{{ i.rotulo }}</option>
        </select>
      </label>
      <button type="submit" :class="btn" :disabled="!escolhido" data-testid="adendo-adicionar-item">+ Item</button>
    </form>

    <p v-if="erro" role="alert" class="m-0 font-bold text-[var(--danger)]" data-testid="adendo-erro">{{ erro }}</p>
    <div class="flex justify-end">
      <button
        type="button"
        class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
        :disabled="ocupado || !linhas.length"
        data-testid="adendo-publicar"
        @click="publicar"
      >
        Publicar adendo
      </button>
    </div>
  </section>
</template>
