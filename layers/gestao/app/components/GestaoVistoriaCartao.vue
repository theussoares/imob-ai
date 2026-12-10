<script setup lang="ts">
import { ROTULO_ESTADO_VISTORIA, ROTULO_TIPO_VISTORIA, type ResumoVistoria } from '../../domain/vistoria-respostas'
import { emailNaoChegou, proximoPasso, TEXTO_CONTESTADA_LISTA, type BlocoDaLista } from '../../domain/vistoria-tela'

/**
 * Um cartão de vistoria na lista. `principal` é o único amarelo da tela: quem decide qual cartão é fica na
 * página, que enxerga todos os blocos. Decidir aqui deixaria cada cartão pintar o seu, e a tela voltaria a ter
 * vários botões gritando ao mesmo tempo, que é o que a lista nova existe para acabar.
 *
 * O botão e o verbo vêm de `proximoPasso`, o mesmo que a coluna «Próximo passo» da tabela usa.
 */
const props = defineProps<{ vistoria: ResumoVistoria; bloco: BlocoDaLista; principal: boolean; noAparelho?: boolean }>()

const passo = computed(() => proximoPasso(props.vistoria, props.bloco))
const aDetalhe = computed(() => `/gestao/vistorias/${props.vistoria.id}`)
const destino = computed(() => (passo.value?.destino === 'campo' ? `${aDetalhe.value}/campo` : aDetalhe.value))
const semEmail = computed(() => emailNaoChegou(props.vistoria))
// A frase vale para todo cartão «Iniciar no campo» que o aparelho ainda não guardou, e não só para o principal:
// quem tem três vistorias para iniciar precisa do aviso em cada uma. Guardada no aparelho, a frase passa a ser
// falsa (ela manda «abrir com sinal»), e a página diz isso por `noAparelho`; o composable fica fora do cartão
// para não ser lido uma vez por cartão.
const primeiroUso = computed(() => !props.noAparelho && passo.value?.rotulo === 'Iniciar no campo')

// O ícone acompanha o texto do selo e nunca o substitui: cor sozinha some no sol e para quem não a distingue.
const ICONE: Partial<Record<ResumoVistoria['estado'], string>> = {
  devolvida: '!',
  contestada: '!',
  aceita: '✓',
  aprovada_por_decurso: '✓',
}
const icone = computed(() => (semEmail.value ? '!' : ICONE[props.vistoria.estado]))
const falha = computed(() => semEmail.value || props.vistoria.estado === 'devolvida' || props.vistoria.estado === 'contestada')
const rotuloSelo = computed(() => (semEmail.value ? 'E-mail não chegou' : ROTULO_ESTADO_VISTORIA[props.vistoria.estado]))

const itens = computed(() => props.vistoria.progresso)
const porcento = computed(() => (itens.value && itens.value.total > 0 ? Math.round((itens.value.avaliados / itens.value.total) * 100) : 0))
</script>

<template>
  <article class="[display:grid] content-start gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-3.5" data-testid="vistoria-cartao">
    <NuxtLink :to="aDetalhe" class="text-base font-bold text-[var(--ink)] [overflow-wrap:anywhere]">{{ vistoria.imovel.endereco }}</NuxtLink>

    <div class="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--ink-soft)]">
      <span><b class="font-semibold text-[var(--ink)]">{{ ROTULO_TIPO_VISTORIA[vistoria.tipo] }}</b> · {{ vistoria.locacaoId }}</span>
      <span
        class="inline-flex items-center gap-1 rounded-full border py-px pr-2.5 text-[13px] font-semibold whitespace-nowrap"
        :class="[falha ? 'border-[var(--danger)] text-[var(--danger)]' : 'border-[var(--line-controle)] text-[var(--ink-soft)]', icone ? 'pl-px' : 'pl-2.5']"
        data-testid="vistoria-selo"
      >
        <span
          v-if="icone"
          aria-hidden="true"
          class="inline-flex size-6 items-center justify-center rounded-full text-[14px] leading-none font-bold"
          :class="falha ? 'bg-[var(--danger)] text-[var(--paper)]' : 'bg-[var(--ink-soft)] text-[var(--paper)]'"
          >{{ icone }}</span
        >
        {{ rotuloSelo }}
      </span>
    </div>

    <div v-if="itens && bloco === 'campo'" class="flex items-center gap-2.5">
      <div
        class="h-1.5 flex-1 rounded-full bg-[var(--line)]"
        role="progressbar"
        aria-label="Itens avaliados"
        aria-valuemin="0"
        :aria-valuemax="itens.total"
        :aria-valuenow="itens.avaliados"
      >
        <div class="h-1.5 rounded-full bg-[var(--ink)]" :style="{ width: `${porcento}%` }" />
      </div>
      <span class="text-[13px] whitespace-nowrap text-[var(--ink-soft)]">{{ itens.avaliados }} de {{ itens.total }} itens</span>
    </div>

    <!-- O resumo não traz o motivo da devolução: prometer um texto aqui seria inventar; a tela do campo o mostra. -->
    <p v-if="vistoria.estado === 'devolvida'" class="m-0 text-[13px] text-[var(--ink-soft)]">O motivo aparece ao abrir.</p>
    <p v-if="bloco === 'responder'" class="m-0 text-[var(--ink)]">{{ TEXTO_CONTESTADA_LISTA }}</p>
    <p v-if="bloco === 'revisar' && vistoria.vistoriadorNome" class="m-0 text-[13px] text-[var(--ink-soft)]">{{ vistoria.vistoriadorNome }}</p>
    <p v-if="primeiroUso" class="m-0 text-[13px] text-[var(--ink-soft)]" data-testid="vistoria-primeiro-uso">
      Abra a vistoria uma vez com sinal, pelo app instalado; depois dá para preencher sem sinal. Tudo sobe quando o sinal voltar.
    </p>

    <NuxtLink
      v-if="passo"
      :to="destino"
      class="mt-1 inline-flex min-h-11 items-center justify-center rounded-xl px-4 font-bold"
      :class="principal ? 'bg-[var(--gestao-amarelo)] text-[#17171a] hover:opacity-90' : 'border border-[var(--line-controle)] bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--surface)]'"
      :data-testid="principal ? 'vistoria-acao-principal' : 'vistoria-acao'"
      >{{ passo.rotulo }}</NuxtLink
    >
  </article>
</template>
