<script setup lang="ts">
import { instanteDoRelogio, rotuloQuando } from '../../domain/fuso'
import { TEXTO_DATA_CONTESTACAO } from '../../domain/vistoria-tela'

/**
 * Contestação que chegou fora da Área do Cliente (carta no balcão, e-mail à imobiliária). Sem este lançamento ela
 * não existia para o sistema: o decurso aprovava o laudo por cima de uma contestação feita no prazo. A data é a
 * de RECEBIMENTO, e é por ela que o servidor decide se ainda estava no prazo; o anexo é escolhido entre os
 * documentos já enviados da locação (a carta digitalizada sobe pela tela de documentos, como qualquer outro).
 *
 * Os erros ficam dentro da folha, e não em toast: com o `<dialog>` modal aberto, o toast nasce atrás do fundo
 * escurecido e quem preenche não lê. As regras são as mesmas de quando o formulário morava na caixa de ações.
 */
interface ContestacaoExterna {
  recebidaEm: string
  meio: string
  itens: { itemId: string; texto: string }[]
  documentoId?: string
}

const props = defineProps<{
  aberta: boolean
  itens: { id: string; rotulo: string }[]
  documentos: { id: string; nome: string }[]
  ocupado: boolean
}>()
const emit = defineEmits<{ fechar: []; registrar: [dados: ContestacaoExterna] }>()

const MEIOS = [
  { valor: 'presencial', rotulo: 'Entregue em mãos' },
  { valor: 'escrito', rotulo: 'Carta ou documento escrito' },
  { valor: 'email', rotulo: 'E-mail à imobiliária' },
  { valor: 'outro', rotulo: 'Outro meio' },
]

const vazio = () => ({ recebidaEm: '', meio: '', documentoId: '', itens: [{ itemId: '', texto: '' }] })
const form = ref(vazio())
const erro = ref('')
// O preenchido sobrevive a fechar e reabrir: a folha fecha sozinha quando o servidor recusa (o erro aparece em
// toast, fora dela), e redigitar itens e datas para tentar de novo seria o custo. O pai troca a `key` depois de
// registrar, e só aí o formulário recomeça.
watch(
  () => props.aberta,
  (a) => {
    if (a) erro.value = ''
  },
)

/**
 * O instante que vai para o histórico, escrito como o painel o mostra, embaixo do campo e enquanto se digita. Era
 * um `confirm()` na hora de gravar, que no app instalado abre por cima do `<dialog>` modal com o endereço do site
 * no título; e conferir a data só depois de apertar Registrar é tarde para quem digita de outro fuso.
 */
const recebidaNaTela = computed(() => {
  const d = instanteDoRelogio(form.value.recebidaEm)
  return d ? `${rotuloQuando(d.toISOString())} (horário de Mato Grosso do Sul)` : ''
})

function registrar() {
  erro.value = ''
  const e = form.value
  const recebidaEm = instanteDoRelogio(e.recebidaEm)
  if (!recebidaEm) return void (erro.value = 'Informe quando a contestação foi recebida.')
  if (!e.meio) return void (erro.value = 'Informe como a contestação chegou.')
  const itens = e.itens.filter((i) => i.itemId || i.texto.trim())
  if (!itens.length || itens.some((i) => !i.itemId || !i.texto.trim())) return void (erro.value = 'Escolha o item e descreva o que foi contestado em cada linha.')
  if (new Set(itens.map((i) => i.itemId)).size !== itens.length) return void (erro.value = 'Cada item aparece uma vez só na contestação.')
  emit('registrar', {
    recebidaEm: recebidaEm.toISOString(),
    meio: e.meio,
    itens: itens.map((i) => ({ itemId: i.itemId, texto: i.texto.trim() })),
    ...(e.documentoId ? { documentoId: e.documentoId } : {}),
  })
}

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-controle)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ink)]'
const btn =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] hover:bg-[var(--surface)] disabled:cursor-wait disabled:opacity-60'
</script>

<template>
  <GestaoFolha :aberta="aberta" titulo="Registrar contestação recebida por outro meio" @fechar="emit('fechar')">
    <form id="contestacao-externa-form" class="[display:grid] gap-3" data-testid="vistoria-contestacao-externa-form" novalidate @submit.prevent="registrar">
      <p class="m-0 text-[15px] text-[var(--ink-soft)]">
        Para a contestação que o inquilino entregou na imobiliária ou mandou por e-mail. {{ TEXTO_DATA_CONTESTACAO }}
      </p>
      <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
        Recebida em (horário de Mato Grosso do Sul)
        <input
          v-model="form.recebidaEm"
          type="datetime-local"
          required
          :class="campo"
          aria-describedby="contestacao-externa-recebida-nota"
          data-testid="vistoria-externa-recebida"
        />
        <span id="contestacao-externa-recebida-nota" class="text-[14px] font-normal text-[var(--ink-soft)]" aria-live="polite" data-testid="vistoria-externa-recebida-rotulo">
          <template v-if="recebidaNaTela">Vai ao histórico como recebida em {{ recebidaNaTela }}. A vistoria passa a contestada, com o seu nome.</template>
        </span>
      </label>
      <fieldset class="m-0 [display:grid] min-w-0 gap-1 border-0 p-0">
        <legend class="mb-1 p-0 text-[length:var(--fs-label)] font-semibold">Como chegou</legend>
        <label
          v-for="m in MEIOS"
          :key="m.valor"
          class="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--line-controle)] px-3.5 font-semibold has-[:checked]:border-[var(--ink)] has-[:checked]:bg-[var(--ink)] has-[:checked]:text-[var(--paper)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
        >
          <input v-model="form.meio" type="radio" name="contestacao-externa-meio" :value="m.valor" class="sr-only" :data-testid="`vistoria-externa-meio-${m.valor}`" />
          <span v-if="form.meio === m.valor" aria-hidden="true">✓</span>
          {{ m.rotulo }}
        </label>
      </fieldset>
      <fieldset class="m-0 [display:grid] min-w-0 gap-2 border-0 p-0">
        <legend class="mb-1 p-0 text-[length:var(--fs-label)] font-semibold">Itens contestados</legend>
        <div v-for="(it, n) in form.itens" :key="n" class="[display:grid] gap-2 rounded-[10px] border border-[var(--line)] p-2" data-testid="vistoria-externa-item">
          <select v-model="it.itemId" :class="campo" :aria-label="`Item ${n + 1}`">
            <option value="">Item do laudo…</option>
            <option v-for="i in itens" :key="i.id" :value="i.id">{{ i.rotulo }}</option>
          </select>
          <textarea v-model="it.texto" rows="2" maxlength="2000" :class="campo" class="py-2" :aria-label="`O que o inquilino contestou no item ${n + 1}`" placeholder="O que o inquilino contestou" />
          <button v-if="form.itens.length > 1" type="button" :class="btn" class="w-fit" @click="form.itens.splice(n, 1)">Tirar</button>
        </div>
        <button type="button" :class="btn" class="w-fit" @click="form.itens.push({ itemId: '', texto: '' })">Adicionar item</button>
      </fieldset>
      <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
        Documento da contestação (opcional)
        <select v-model="form.documentoId" :class="campo" data-testid="vistoria-externa-documento">
          <option value="">Sem documento</option>
          <option v-for="d in documentos" :key="d.id" :value="d.id">{{ d.nome }}</option>
        </select>
        <span class="text-[13px] font-normal text-[var(--ink-soft)]">Envie a carta ou o e-mail digitalizado nos documentos da locação e escolha aqui.</span>
      </label>
      <p v-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]">{{ erro }}</p>
    </form>
    <template #acoes>
      <button type="button" :class="btn" @click="emit('fechar')">Voltar</button>
      <button type="submit" form="contestacao-externa-form" :class="btn" :disabled="ocupado" :aria-busy="ocupado" data-testid="vistoria-externa-confirmar">Registrar contestação</button>
    </template>
  </GestaoFolha>
</template>
