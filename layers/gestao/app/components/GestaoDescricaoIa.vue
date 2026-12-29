<script setup lang="ts">
import { AI_TONE_LABELS } from '~~/shared/models/ai-tone'
import { COTA_MENSAL_DESCRICAO } from '~~/shared/models/ai-generation'
import { corpoGeracaoDescricao, faltaParaGerar, mensagemDeFalha, type RecursoDescricaoIa } from '../../domain/descricao-ia'
import type { NovoImovel } from '../../domain/imoveis-acoes'
import { paraFalha, traduzirErro } from '../services/clienteGestao'

interface Props {
  /** O formulário inteiro, só para leitura: a IA descreve o que já foi preenchido. */
  form: NovoImovel
  /** `null` no cadastro: o imóvel ainda não existe, e o servidor aceita o id `novo`. */
  imovelId: string | null
  /** Capa já enviada; no cadastro as fotos ainda não subiram, então não há. */
  imagemUrl?: string | null
}
const props = withDefaults(defineProps<Props>(), { imagemUrl: null })
const descricao = defineModel<string>({ required: true })

/**
 * Sem backend (modo mock) não há IA para chamar. Sem o recurso contratado o bloco nem aparece, mas isso é
 * conveniência de tela: quem recusa a geração é o servidor.
 */
const http = useGestaoHttp()
const api = useGestaoApi()
const recurso = ref<RecursoDescricaoIa>({ ativo: false })
const restantes = ref<number | null>(null)

onMounted(async () => {
  if (!http) return
  try {
    const r = await api.get<RecursoDescricaoIa>('/api/gestao/recursos/descricao-ia')
    recurso.value = r
    if (r.ativo) restantes.value = r.restantes
  } catch {
    // Não conseguir saber o saldo não pode travar o cadastro: o bloco simplesmente não aparece.
  }
})

const dicas = ref('')
const gerando = ref(false)
const erro = ref('')
const falta = computed(() => faltaParaGerar(props.form))
const semSaldo = computed(() => restantes.value === 0)
// O pedido de preencher título, tipo ou finalidade some assim que a pessoa preenche.
watch(falta, (_agora, antes) => {
  if (erro.value === antes) erro.value = ''
})

/**
 * O texto gerado fica numa PRÉVIA até a pessoa aceitar. Gerar não toca na descrição atual: dá para comparar,
 * pedir outra sem perder nada, e o «nada vai ao ar sem você ler» é o fluxo da tela, não promessa. A IA pode
 * inventar um atributo a partir da foto; a leitura humana é a trava contra publicidade enganosa.
 */
const sugestao = ref<string | null>(null)
const anterior = ref<string | null>(null)
const aceito = ref<string | null>(null)

/** «Desfazer» só existe enquanto a descrição for, letra por letra, o texto aceito: editar à mão o apaga. */
const podeDesfazer = computed(() => anterior.value !== null && descricao.value === aceito.value)

async function gerar() {
  // O Enter nas dicas também chega aqui, e nele não há botão desabilitado para barrar.
  if (gerando.value || semSaldo.value) return
  if (falta.value) {
    erro.value = falta.value
    return
  }
  gerando.value = true
  erro.value = ''
  try {
    const r = await api.post<{ texto: string; restanteNoMes: number }>(
      `/api/gestao/recursos/descricao-ia/${props.imovelId ? encodeURIComponent(props.imovelId) : 'novo'}`,
      corpoGeracaoDescricao(props.form, dicas.value, props.imagemUrl),
    )
    sugestao.value = r.texto
    restantes.value = r.restanteNoMes
  } catch (e) {
    erro.value = mensagemDeFalha(traduzirErro(e).status, paraFalha(e).erro)
  } finally {
    gerando.value = false
  }
}

function usar() {
  if (sugestao.value === null) return
  anterior.value = descricao.value
  descricao.value = sugestao.value
  aceito.value = sugestao.value
  sugestao.value = null
}

function desfazer() {
  if (!podeDesfazer.value || anterior.value === null) return
  descricao.value = anterior.value
  anterior.value = null
  aceito.value = null
}

const botao =
  'min-h-10 cursor-pointer rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 text-[length:var(--fs-label)] font-bold hover:bg-[var(--paper-2)] disabled:cursor-not-allowed disabled:opacity-50'
const botaoPrimario =
  'min-h-10 cursor-pointer rounded-[10px] border-0 bg-[var(--gestao-amarelo)] px-4 text-[length:var(--fs-label)] font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
</script>

<template>
  <section v-if="recurso.ativo" class="[display:grid] gap-2 rounded-[10px] border border-[var(--line-2)] bg-[var(--paper-2)] p-3 md:col-span-2" aria-labelledby="ia-titulo" data-testid="descricao-ia">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 id="ia-titulo" class="m-0 text-[length:var(--fs-label)] font-bold">Descrição por IA</h3>
      <span v-if="restantes !== null" class="text-[length:var(--fs-caption)] font-semibold" :class="restantes <= 5 ? 'text-[var(--danger)]' : 'text-[var(--ink-soft)]'" data-testid="ia-saldo">
        Restam {{ restantes }} de {{ COTA_MENSAL_DESCRICAO }} neste mês
      </span>
    </div>
    <!-- Tom só para leitura: é da imobiliária, não do imóvel. Deixar cada corretor escolher faria o site falar com várias vozes. -->
    <p class="m-0 text-[length:var(--fs-caption)] text-[var(--ink-soft)]">
      Tom: <strong>{{ AI_TONE_LABELS[recurso.tom] }}</strong>. Nada vai ao site sem você ler e salvar.
    </p>
    <!-- O campo mora dentro do <form> do imóvel: sem barrar o Enter, quem digita uma dica publica o imóvel sem descrição. -->
    <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">Dicas para a IA (opcional)
      <input
        v-model="dicas"
        maxlength="500"
        autocomplete="off"
        placeholder="Quintal grande, rua tranquila, reformado em 2024"
        class="min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] font-normal text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]"
        data-testid="ia-dicas"
        @keydown.enter.prevent="gerar"
      />
    </label>
    <div class="flex flex-wrap gap-2">
      <button type="button" :class="botaoPrimario" :disabled="gerando || semSaldo" data-testid="ia-gerar" @click="gerar">
        {{ gerando ? 'Gerando…' : sugestao !== null ? 'Gerar outra' : descricao.trim() ? 'Melhorar com IA' : 'Gerar com IA' }}
      </button>
      <button v-if="podeDesfazer && sugestao === null" type="button" :class="botao" :disabled="gerando" data-testid="ia-desfazer" @click="desfazer">Desfazer</button>
    </div>
    <p v-if="semSaldo" class="m-0 text-[length:var(--fs-caption)] text-[var(--ink-soft)]" data-testid="ia-sem-saldo">As gerações deste mês acabaram. O saldo volta no dia 1º.</p>
    <p v-if="erro" role="alert" class="m-0 text-[length:var(--fs-label)] font-semibold text-[var(--danger)]" data-testid="ia-erro">{{ erro }}</p>
    <!-- aria-live: a prévia nasce depois do clique; sem o anúncio, quem usa leitor de tela não sabe que o texto chegou. -->
    <div aria-live="polite">
      <div v-if="sugestao !== null" class="[display:grid] gap-2 rounded-[10px] border-2 border-[var(--brand)] bg-[var(--paper)] p-3" data-testid="ia-previa">
        <p class="m-0 text-[length:var(--fs-label)] font-bold">Sugestão da IA. Confira os dados antes de usar.</p>
        <p class="m-0 whitespace-pre-line text-[length:var(--fs-ui)]">{{ sugestao }}</p>
        <div class="flex flex-wrap gap-2">
          <button type="button" :class="botaoPrimario" data-testid="ia-usar" @click="usar">Usar este texto</button>
          <button type="button" :class="botao" :disabled="gerando" data-testid="ia-descartar" @click="sugestao = null">Descartar</button>
        </div>
      </div>
    </div>
  </section>
</template>
