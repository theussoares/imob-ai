<script setup lang="ts">
import type { TipoVistoria, Vistoria } from '../../domain/types'
import { ROTULO_ESTADO_VISTORIA, type ResumoVistoria } from '../../domain/vistoria-respostas'

/**
 * Vistoria na locação (etapa 6 a entrada, etapa 8 a saída). Com a flag `vistorias` ligada, quem manda é o módulo:
 * a etapa mostra a vistoria de lá (ou o botão de criar) e o formulário antigo fica só leitura, como registro do
 * que foi anotado antes do módulo. Editar os dois lugares daria dois laudos da mesma entrada, e o inquilino
 * receberia só um deles.
 *
 * Sem a flag, nada muda: é o formulário simples de antes (data, responsável, observação, nomes de foto).
 */
const props = defineProps<{ titulo: string; vistoria?: Vistoria; podeEditar: boolean; demo?: boolean; locacaoId: string; tipo: TipoVistoria }>()
const emit = defineEmits<{ salvar: [vistoria: Vistoria] }>()

const store = useGestaoStore()
const ligado = ref<boolean | null>(null)
const doModulo = ref<ResumoVistoria | null>(null)
const modal = ref<{ abrir: (o: { locacaoId?: string; tipo?: TipoVistoria }) => void } | null>(null)
const podeCriar = computed(() => !!store.caps()?.vistorias)

onMounted(async () => {
  ligado.value = await store.vistoriasLigadas()
  if (!ligado.value) return
  // Quem não tem a permissão `vistorias` recebe 403 aqui: fica sem o resumo, e a etapa diz só que é com a gestão.
  const r = await store.vistorias.listar({ locacaoId: props.locacaoId })
  if (r.ok) doModulo.value = r.vistorias.find((v) => v.tipo === props.tipo && v.estado !== 'substituida') ?? null
})
const editavelLegado = computed(() => props.podeEditar && ligado.value === false)
const abrirCriada = (id: string) => navigateTo(`/gestao/vistorias/${id}`)

const data = ref(props.vistoria?.data ?? '')
const responsavel = ref(props.vistoria?.responsavel ?? '')
const observacao = ref(props.vistoria?.observacao ?? '')
const fotos = ref<string[]>([...(props.vistoria?.fotos ?? [])])

// O demo guarda só o nome da foto (sem binário), como os documentos.
function escolheu(e: Event) {
  const input = e.target as HTMLInputElement
  fotos.value.push(...Array.from(input.files ?? [], (f) => f.name))
  input.value = ''
}
const exemplo = () => fotos.value.push(`foto-${fotos.value.length + 1}.jpg`)
const tirar = (i: number) => fotos.value.splice(i, 1)

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] disabled:cursor-not-allowed disabled:bg-[var(--surface)] disabled:text-[var(--ink-soft)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const rotulo = '[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold'
const botao =
  'min-h-11 cursor-pointer rounded-[10px] border border-[var(--brand)] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
</script>

<template>
  <section v-if="ligado" class="[display:grid] gap-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4" data-testid="vistoria-modulo">
    <h2 class="m-0 text-[length:var(--fs-body)] font-bold">{{ titulo }}</h2>
    <div v-if="doModulo" class="flex flex-wrap items-center gap-3">
      <GestaoVistoriaEstado :estado="doModulo.estado" />
      <span class="text-[var(--ink-soft)]">{{ doModulo.vistoriadorNome ?? '' }}</span>
      <NuxtLink :to="`/gestao/vistorias/${doModulo.id}`" class="font-bold text-[var(--brand)]" data-testid="vistoria-modulo-abrir">
        {{ ['rascunho', 'devolvida', 'em_revisao'].includes(doModulo.estado) ? 'Abrir a vistoria' : `Ver o laudo (${ROTULO_ESTADO_VISTORIA[doModulo.estado].toLowerCase()})` }}
      </NuxtLink>
    </div>
    <template v-else>
      <p class="m-0 text-[var(--ink-soft)]">
        {{ podeCriar ? 'Nenhuma vistoria criada para esta etapa. A etapa conclui quando o laudo for publicado ao inquilino.' : 'A vistoria é criada e publicada pela gestão.' }}
      </p>
      <button
        v-if="podeCriar"
        type="button"
        class="w-fit min-h-11 cursor-pointer rounded-[10px] border border-[var(--brand)] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90"
        data-testid="vistoria-modulo-criar"
        @click="modal?.abrir({ locacaoId, tipo })"
      >
        + Nova vistoria de {{ tipo === 'entrada' ? 'entrada' : 'saída' }}
      </button>
    </template>
    <GestaoVistoriaNovaModal v-if="podeCriar" ref="modal" @criada="abrirCriada" />
  </section>

  <form
    v-if="ligado === false || vistoria"
    class="[display:grid] gap-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4"
    novalidate
    @submit.prevent="emit('salvar', { data, responsavel, observacao, fotos: [...fotos] })"
  >
    <h2 class="m-0 text-[length:var(--fs-body)] font-bold">{{ ligado ? 'Registro anterior ao módulo (só leitura)' : titulo }}</h2>
    <div class="[display:grid] gap-3 sm:grid-cols-2">
      <label :class="rotulo">Data<input v-model="data" type="date" :class="campo" :disabled="!editavelLegado" data-testid="vistoria-data" /></label>
      <label :class="rotulo">Responsável<input v-model="responsavel" :class="campo" :disabled="!editavelLegado" autocomplete="off" data-testid="vistoria-responsavel" /></label>
    </div>
    <label :class="rotulo">Observações<textarea v-model="observacao" :class="campo" rows="3" :disabled="!editavelLegado" /></label>
    <ul class="m-0 flex list-none flex-wrap gap-2 p-0" data-testid="vistoria-fotos">
      <li v-for="(f, i) in fotos" :key="f + i" class="inline-flex items-center gap-2 rounded-full bg-[#e7e9e6] px-3 py-1 text-[length:var(--fs-caption)] font-bold text-[#2b2f33]">
        {{ f }}
        <button v-if="editavelLegado" type="button" class="min-h-6 cursor-pointer font-bold" :aria-label="`Remover ${f}`" @click="tirar(i)">×</button>
      </li>
      <li v-if="!fotos.length" class="text-[var(--ink-soft)]">Nenhuma foto anexada.</li>
    </ul>
    <div v-if="editavelLegado" class="flex flex-wrap gap-2">
      <label class="inline-flex min-h-11 cursor-pointer items-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 font-bold hover:bg-[var(--brand-ghost)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--brand)]">
        Anexar fotos
        <input type="file" class="sr-only" accept="image/*" multiple data-testid="vistoria-arquivo" @change="escolheu" />
      </label>
      <button v-if="demo" type="button" class="min-h-11 cursor-pointer rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 font-bold hover:bg-[var(--brand-ghost)]" data-testid="vistoria-exemplo" @click="exemplo">Anexar foto de exemplo</button>
      <button type="submit" :class="botao" data-testid="salvar-vistoria">Salvar vistoria</button>
    </div>
  </form>
</template>
