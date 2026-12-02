<script setup lang="ts">
import type { CampoItem, ItemVistoria, LaudoVistoria } from '../../domain/types'
import type { LaudoVigente } from '../../domain/vistoria-laudo'
import { AMBIENTES_PADRAO, novoAmbiente, numeracao, OPCOES_ESTADO, OPCOES_MATERIAL, OPCOES_PINTURA, type OpcaoVistoria } from '../../domain/vistoria-modelo'

/**
 * Laudo por ambientes e itens, com a numeração «1.1» derivada da posição (nunca guardada). Serve à revisão no
 * escritório e, na Fase 3, ao campo. Edita uma CÓPIA e emite o laudo inteiro: o servidor grava o laudo todo com
 * a versão lida, sem mescla por item, então a tela também pensa no laudo inteiro.
 *
 * Na saída, cada item que veio da entrada mostra o que a entrada dizia logo abaixo (`entrada`): é a comparação
 * que a gestão faz na devolução das chaves, e ter de abrir outra aba para isso é como erro passa.
 */
const props = defineProps<{ modelValue: LaudoVistoria; editavel: boolean; entrada?: LaudoVigente; contagemMidias?: Record<string, number> }>()
const emit = defineEmits<{ 'update:modelValue': [laudo: LaudoVistoria] }>()

const novoId = () => globalThis.crypto.randomUUID()
const numeros = computed(() => numeracao(props.modelValue))

const itensDaEntrada = computed(() => {
  const m = new Map<string, ItemVistoria>()
  for (const a of props.entrada?.ambientes ?? []) for (const i of a.itens) m.set(i.id, i)
  return m
})

const OPCOES: Partial<Record<CampoItem, OpcaoVistoria[]>> = { material: OPCOES_MATERIAL, pintura: OPCOES_PINTURA, estado: OPCOES_ESTADO }
const ROTULO_CAMPO: Record<CampoItem, string> = { material: 'Material', pintura: 'Pintura', cor: 'Cor', estado: 'Estado', leitura: 'Leitura', quantidade: 'Quantidade' }
const rotuloOpcao = (c: CampoItem, v: unknown) => OPCOES[c]?.find((o) => o.valor === v)?.rotulo ?? (v === undefined || v === '' ? '—' : String(v))

/** O que a entrada dizia sobre o item, numa linha. */
function resumoEntrada(refId: string | undefined): string {
  const i = refId ? itensDaEntrada.value.get(refId) : undefined
  if (!i) return ''
  const partes = i.campos.map((c) => `${ROTULO_CAMPO[c].toLowerCase()} ${rotuloOpcao(c, i[c])}`)
  return [partes.join('; '), i.observacao].filter(Boolean).join('. ')
}

// Cópia de trabalho, não a prop: mutar a prop mudaria a «versão lida» na tela, e copiar a prop a cada mudança
// perde edição quando duas chegam no mesmo tick (a prop só volta atualizada no próximo render, e a segunda
// cópia sai sem a primeira; visto no navegador, campo de estado sumindo ao salvar). A cópia segue a prop
// quando ela muda de fora (laudo recarregado do servidor).
const clonar = (l: LaudoVistoria) => JSON.parse(JSON.stringify(l)) as LaudoVistoria
let trabalho = clonar(props.modelValue)
let emitido: LaudoVistoria | null = null
watch(
  () => props.modelValue,
  (l) => {
    if (l !== emitido) trabalho = clonar(l)
  },
)
function mudar(fn: (l: LaudoVistoria) => void) {
  fn(trabalho)
  emitido = clonar(trabalho)
  emit('update:modelValue', emitido)
}

function definirCampo(ia: number, ii: number, c: CampoItem | 'observacao' | 'nome', valor: string) {
  // Nome vazio o servidor recusa (422) e derrubaria o laudo inteiro no salvar: mantém o anterior.
  if (c === 'nome' && !valor.trim()) return
  mudar((l) => {
    const item = l.ambientes[ia]!.itens[ii]! as unknown as Record<string, unknown>
    if (c === 'leitura' || c === 'quantidade') {
      const n = valor.trim() === '' ? undefined : Number(valor.replace(',', '.'))
      // Fora da faixa do servidor (leitura ≥ 0; quantidade inteira até 1000) o salvar do laudo inteiro daria 422.
      const valido = n !== undefined && Number.isFinite(n) && n >= 0 && (c === 'leitura' || (Number.isInteger(n) && n <= 1000))
      if (!valido) delete item[c]
      else item[c] = n
    } else if (valor === '' && c !== 'observacao' && c !== 'nome') delete item[c]
    else item[c] = valor
  })
}

const novoNomeAmbiente = ref('')
function adicionarAmbiente() {
  const nome = novoNomeAmbiente.value.trim()
  if (!nome) return
  mudar((l) => l.ambientes.push(novoAmbiente(nome, novoId)))
  novoNomeAmbiente.value = ''
}
const removerAmbiente = (ia: number) => mudar((l) => l.ambientes.splice(ia, 1))
const moverAmbiente = (ia: number, d: -1 | 1) =>
  mudar((l) => {
    const [a] = l.ambientes.splice(ia, 1)
    l.ambientes.splice(ia + d, 0, a!)
  })
const adicionarItem = (ia: number) =>
  mudar((l) => l.ambientes[ia]!.itens.push({ id: novoId(), nome: 'Item novo', campos: ['material', 'estado'], observacao: '' }))
const removerItem = (ia: number, ii: number) => mudar((l) => l.ambientes[ia]!.itens.splice(ii, 1))

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)] disabled:opacity-70'
const btnPequeno =
  'inline-flex min-h-9 cursor-pointer items-center justify-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-label)] font-bold text-[var(--ink)] hover:bg-[var(--brand-ghost)] disabled:cursor-not-allowed disabled:opacity-50'
</script>

<template>
  <div class="[display:grid] gap-3" data-testid="laudo-editor">
    <details
      v-for="(a, ia) in modelValue.ambientes"
      :key="a.id"
      open
      class="rounded-[14px] border border-[var(--line)] bg-[var(--paper)]"
      data-testid="laudo-ambiente"
    >
      <summary class="flex min-h-12 cursor-pointer items-center gap-2 px-4 font-bold">
        <span class="text-[var(--ink-soft)]">{{ numeros.get(a.id) }}</span>
        <span class="flex-1 uppercase">{{ a.nome }}</span>
        <span class="text-[length:var(--fs-caption)] font-semibold text-[var(--ink-soft)]">{{ a.itens.length }} {{ a.itens.length === 1 ? 'item' : 'itens' }}</span>
      </summary>

      <div class="[display:grid] gap-3 border-t border-[var(--line)] p-4">
        <div v-if="editavel" class="flex flex-wrap gap-2">
          <button type="button" :class="btnPequeno" :disabled="ia === 0" :aria-label="`Subir ${a.nome}`" @click="moverAmbiente(ia, -1)">↑</button>
          <button type="button" :class="btnPequeno" :disabled="ia === modelValue.ambientes.length - 1" :aria-label="`Descer ${a.nome}`" @click="moverAmbiente(ia, 1)">↓</button>
          <button type="button" :class="btnPequeno" class="text-[var(--danger)]" data-testid="laudo-remover-ambiente" @click="removerAmbiente(ia)">Remover ambiente</button>
        </div>

        <p v-if="!a.itens.length" class="m-0 text-[var(--ink-soft)]">Nenhum item neste ambiente.</p>

        <fieldset
          v-for="(item, ii) in a.itens"
          :key="item.id"
          class="m-0 [display:grid] gap-2 rounded-[10px] border border-[var(--line)] p-3"
          data-testid="laudo-item"
        >
          <legend class="px-1 font-bold">
            {{ numeros.get(item.id) }} · {{ item.nome }}
            <span v-if="contagemMidias?.[item.id]" class="ml-1 text-[length:var(--fs-caption)] font-semibold text-[var(--ink-soft)]">
              ({{ contagemMidias[item.id] }} {{ contagemMidias[item.id] === 1 ? 'mídia' : 'mídias' }})
            </span>
          </legend>
          <p v-if="item.refEntradaId && resumoEntrada(item.refEntradaId)" class="m-0 rounded-lg bg-[var(--surface)] px-3 py-2 text-[length:var(--fs-label)] text-[var(--ink-soft)]" data-testid="laudo-na-entrada">
            Na entrada: {{ resumoEntrada(item.refEntradaId) }}
          </p>
          <label v-if="editavel" class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
            Nome do item
            <input :value="item.nome" :class="campo" maxlength="120" @change="definirCampo(ia, ii, 'nome', ($event.target as HTMLInputElement).value)" />
          </label>
          <div class="[display:grid] gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label v-for="c in item.campos" :key="c" class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
              {{ ROTULO_CAMPO[c] }}
              <select
                v-if="OPCOES[c]"
                :value="item[c] ?? ''"
                :disabled="!editavel"
                :class="campo"
                :data-testid="`laudo-campo-${c}`"
                @change="definirCampo(ia, ii, c, ($event.target as HTMLSelectElement).value)"
              >
                <option value="">—</option>
                <option v-for="o in OPCOES[c]" :key="o.valor" :value="o.valor">{{ o.rotulo }}</option>
              </select>
              <input
                v-else
                :value="item[c] ?? ''"
                :disabled="!editavel"
                :inputmode="c === 'cor' ? 'text' : 'decimal'"
                :maxlength="c === 'cor' ? 60 : undefined"
                :class="campo"
                :data-testid="`laudo-campo-${c}`"
                @change="definirCampo(ia, ii, c, ($event.target as HTMLInputElement).value)"
              />
            </label>
          </div>
          <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
            Observações
            <textarea
              :value="item.observacao"
              :disabled="!editavel"
              rows="2"
              maxlength="4000"
              :class="campo"
              class="py-2"
              data-testid="laudo-observacao"
              @change="definirCampo(ia, ii, 'observacao', ($event.target as HTMLTextAreaElement).value)"
            />
          </label>
          <div v-if="editavel" class="flex justify-end">
            <button type="button" :class="btnPequeno" class="text-[var(--danger)]" @click="removerItem(ia, ii)">Remover item</button>
          </div>
        </fieldset>

        <div v-if="editavel">
          <button type="button" :class="btnPequeno" data-testid="laudo-adicionar-item" @click="adicionarItem(ia)">+ Item</button>
        </div>
      </div>
    </details>

    <form v-if="editavel" class="flex flex-wrap items-end gap-2" @submit.prevent="adicionarAmbiente">
      <label class="[display:grid] min-w-56 flex-1 gap-1 text-[length:var(--fs-label)] font-semibold">
        Novo ambiente
        <input v-model="novoNomeAmbiente" list="laudo-ambientes-padrao" :class="campo" maxlength="120" placeholder="Ex.: Dormitório 3" data-testid="laudo-novo-ambiente" />
        <datalist id="laudo-ambientes-padrao">
          <option v-for="p in AMBIENTES_PADRAO" :key="p.nome" :value="p.nome" />
        </datalist>
      </label>
      <button type="submit" :class="btnPequeno" class="min-h-11" data-testid="laudo-adicionar-ambiente">+ Ambiente</button>
    </form>
  </div>
</template>
