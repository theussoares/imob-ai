<script setup lang="ts">
import { TEXTO_VISTORIA, type SaidaResposta } from '~~/shared/utils/portal-vistoria'

/**
 * Confirmação do aceite, numa folha. Substitui o bloco que se abria dentro da barra fixa: no celular ele
 * empurrava a barra para cima e o texto jurídico, que a pessoa precisa ler antes de aceitar, ficava espremido
 * entre o laudo e as abas. A folha tem espaço para o texto inteiro e mantém o foco dentro dela.
 *
 * Só apresenta: o pai chama o servidor e decide o que fazer com cada saída da falha.
 */
const props = defineProps<{
  aberta: boolean
  registrando: boolean
  erro: string
  /** Quantos itens diferem da entrada; `null` fora da vistoria de saída. */
  diferencas: number | null
  /** Só preenchido junto com `erro`: o que a falha deixa fazer. `prazo` o pai resolve fechando a folha. */
  saida?: SaidaResposta | null
}>()
const emit = defineEmits<{ fechar: []; confirmar: []; verComparacao: []; recarregar: [] }>()

/**
 * Sem rede ou com a sessão expirada, «Sim, aceitar» fica `aria-disabled` (o botão segue no foco, o motivo é lido)
 * e o clique não emite: o navegador ainda o entrega. O motivo mora na folha, porque o diálogo modal deixa a
 * página atrás inerte; o id é próprio para não repetir o da página enquanto as duas estão no documento.
 */
const bloqueio = usePortalBloqueio('vistoria')
/** «Recarregar a vistoria» busca no servidor: sem rede o erro era engolido e a folha fechava como se tivesse recarregado. */
const attrsRecarregar = computed(() =>
  bloqueio.value ? { 'aria-disabled': 'true' as const, 'aria-describedby': 'va-motivo' } : {},
)
const attrsConfirma = computed(() => ({
  'aria-disabled': props.registrando || bloqueio.value ? ('true' as const) : undefined,
  'aria-describedby': bloqueio.value ? 'va-motivo' : undefined,
}))

const raiz = ref<HTMLElement | null>(null)
/**
 * O Chrome fecha o `<dialog>` num segundo Esc sem `cancel` cancelável: o elemento fecha e `aberta` segue
 * verdadeira, e o `GestaoFolha` nunca chamaria `showModal` de novo. Quem pede para fechar durante o registro
 * força um ciclo fechar/abrir, para a folha (e o «Registrando…») não ficar num diálogo invisível. Alternativa
 * descartada: mudar o `GestaoFolha`, que o painel da gestão divide.
 */
const reabrindo = ref(false)
function fechar() {
  if (!props.registrando) return emit('fechar')
  const d = raiz.value?.closest('dialog')
  if (d && !d.open) {
    reabrindo.value = true
    void nextTick(() => (reabrindo.value = false))
  }
}
</script>

<template>
  <GestaoFolha :aberta="aberta && !reabrindo" :titulo="TEXTO_VISTORIA.tituloAceite" :descricao="TEXTO_VISTORIA.folhaAceite" @fechar="fechar">
    <div ref="raiz" class="va">
      <p v-if="diferencas !== null" class="va-dif">
        O que mudou desde a entrada: {{ diferencas }} {{ diferencas === 1 ? 'item' : 'itens' }}
        <button type="button" class="va-ver" :aria-disabled="registrando ? 'true' : undefined" @click="!registrando && emit('verComparacao')">Ver</button>
      </p>
      <p v-if="bloqueio" id="va-motivo" class="va-motivo">{{ bloqueio }}</p>
      <p v-if="registrando" role="status" class="va-aguarde">Aguarde: o aceite está sendo registrado.</p>
      <p v-if="erro" role="alert" class="va-erro"><span aria-hidden="true">!</span> {{ erro }}</p>
      <button v-if="erro && saida === 'recarregar'" type="button" class="va-sec" v-bind="attrsRecarregar" @click="!bloqueio && emit('recarregar')">Recarregar a vistoria</button>
    </div>

    <template #acoes>
      <button type="button" class="va-sec" :aria-disabled="registrando ? 'true' : undefined" @click="fechar">Voltar</button>
      <button type="button" class="va-escuro" data-testid="vistoria-aceitar-confirma" v-bind="attrsConfirma" @click="!registrando && !bloqueio && emit('confirmar')">
        {{ registrando ? 'Registrando…' : 'Sim, aceitar' }}
      </button>
    </template>
  </GestaoFolha>
</template>

<style scoped>
.va {
  display: grid;
  gap: 12px;
  justify-items: start;
}
.va p {
  margin: 0;
  font-size: var(--fs-ui);
}
.va-dif {
  font-weight: 700;
}
.va-ver {
  min-height: 44px;
  padding: 0 8px;
  border: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  font-weight: 700;
  text-decoration: underline;
  cursor: pointer;
}
.va-aguarde {
  color: var(--ink-soft);
}
/* `.va p` (mais específico) fixa o tamanho do parágrafo; sem o prefixo o `--fs-label` daqui nunca valeria. */
.va .va-motivo {
  margin: 0;
  color: var(--ink-soft);
  font-size: var(--fs-label);
}
.va-erro {
  padding: 8px 12px;
  border: 1px solid var(--danger-line);
  border-radius: 8px;
  background: var(--danger-ghost);
  color: var(--danger);
  font-weight: 700;
}
.va-sec,
.va-escuro {
  min-height: 44px;
  padding: 0 18px;
  border-radius: 10px;
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  cursor: pointer;
}
.va-sec {
  border: 1px solid var(--line-2);
  background: var(--paper);
  color: var(--ink);
}
.va-escuro {
  border: 1px solid var(--ink);
  background: var(--ink);
  color: var(--paper);
}
.va-escuro[aria-disabled='true'],
.va-sec[aria-disabled='true'],
.va-ver[aria-disabled='true'] {
  cursor: wait;
  opacity: 0.6;
}
.va-ver:focus-visible,
.va-sec:focus-visible,
.va-escuro:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
</style>
