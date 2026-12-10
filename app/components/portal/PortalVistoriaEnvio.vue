<script setup lang="ts">
import { TEXTO_VISTORIA, type SaidaResposta } from '~~/shared/utils/portal-vistoria'

/**
 * Última conferência antes de enviar a contestação, numa folha: a lista do que vai, na ordem do laudo, e o
 * aviso de que depois de enviada ela não se edita. Lê-se aqui o que a pessoa escreveu em vários ambientes,
 * de uma vez, e só então se envia. Alternativa descartada: enviar direto do botão da barra, que deixava a
 * pessoa descobrir um item esquecido (ou uma foto a mais) depois do envio, sem como desfazer.
 *
 * Só apresenta: o pai chama o servidor e decide a saída de cada falha.
 */
const props = defineProps<{
  aberta: boolean
  enviando: boolean
  erro: string
  saida: SaidaResposta | null
  itens: { itemId: string; numero: string; nome: string; ambiente: string; texto: string; fotos: number }[]
}>()
const emit = defineEmits<{ fechar: []; confirmar: []; recarregar: [] }>()

/** Mesmo bloqueio e mesmo motivo de `PortalVistoriaAceite`, com id próprio (as duas folhas coexistem no documento). */
const bloqueio = usePortalBloqueio('vistoria')
/** «Recarregar a vistoria» busca no servidor: sem rede o erro era engolido e a folha fechava como se tivesse recarregado. */
const attrsRecarregar = computed(() =>
  bloqueio.value ? { 'aria-disabled': 'true' as const, 'aria-describedby': 've-motivo' } : {},
)
const attrsConfirma = computed(() => ({
  'aria-disabled': props.enviando || bloqueio.value ? ('true' as const) : undefined,
  'aria-describedby': bloqueio.value ? 've-motivo' : undefined,
}))

const raiz = ref<HTMLElement | null>(null)
/** Mesmo motivo de `PortalVistoriaAceite`: o segundo Esc do Chrome fecha o `<dialog>` sem `cancel` cancelável. */
const reabrindo = ref(false)
function fechar() {
  if (!props.enviando) return emit('fechar')
  const d = raiz.value?.closest('dialog')
  if (d && !d.open) {
    reabrindo.value = true
    void nextTick(() => (reabrindo.value = false))
  }
}
</script>

<template>
  <GestaoFolha :aberta="aberta && !reabrindo" titulo="Enviar a contestação?" @fechar="fechar">
    <div ref="raiz" class="ve">
      <p v-if="bloqueio" id="ve-motivo" class="ve-motivo">{{ bloqueio }}</p>
      <p v-if="erro" role="alert" class="ve-erro"><span aria-hidden="true">!</span> {{ erro }}</p>
      <button v-if="erro && saida === 'recarregar'" type="button" class="ve-sec" v-bind="attrsRecarregar" @click="!bloqueio && emit('recarregar')">Recarregar a vistoria</button>
      <ul class="ve-itens">
        <li v-for="i in itens" :key="i.itemId" class="ve-item">
          <p class="ve-nome">{{ i.numero }} {{ i.nome }}</p>
          <p class="ve-meta">{{ i.fotos }} {{ i.fotos === 1 ? 'foto' : 'fotos' }} · {{ i.ambiente }}</p>
          <p class="ve-texto">«{{ i.texto }}»</p>
        </li>
      </ul>
      <p class="ve-aviso">{{ TEXTO_VISTORIA.folhaContestacao }}</p>
    </div>

    <template #acoes>
      <button type="button" class="ve-sec" :aria-disabled="enviando ? 'true' : undefined" @click="fechar">Voltar</button>
      <button type="button" class="ve-escuro" data-testid="vistoria-enviar-confirma" v-bind="attrsConfirma" @click="!enviando && !bloqueio && emit('confirmar')">
        {{ enviando ? 'Enviando…' : 'Enviar contestação' }}
      </button>
    </template>
  </GestaoFolha>
</template>

<style scoped>
.ve {
  display: grid;
  gap: 12px;
  justify-items: start;
}
.ve p {
  margin: 0;
  font-size: var(--fs-ui);
}
/* Prefixo pelo mesmo motivo de `.va .va-motivo`: `.ve p` ganharia do tamanho só da classe. */
.ve .ve-motivo {
  margin: 0;
  color: var(--ink-soft);
  font-size: var(--fs-label);
}
.ve-erro {
  padding: 8px 12px;
  border: 1px solid var(--danger-line);
  border-radius: 8px;
  background: var(--danger-ghost);
  color: var(--danger);
  font-weight: 700;
}
.ve-itens {
  display: grid;
  gap: 0;
  width: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}
.ve-item {
  display: grid;
  gap: 2px;
  padding: 10px 0;
  border-top: 1px solid var(--line);
  min-width: 0;
}
.ve-item:first-child {
  border-top: 0;
}
.ve-nome {
  font-weight: 800;
}
.ve-meta {
  color: var(--ink-soft);
  font-size: var(--fs-caption);
}
.ve-texto {
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.ve-aviso {
  color: var(--ink-soft);
}
.ve-sec,
.ve-escuro {
  min-height: 44px;
  padding: 0 18px;
  border-radius: 10px;
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  cursor: pointer;
}
.ve-sec {
  border: 1px solid var(--line-2);
  background: var(--paper);
  color: var(--ink);
}
.ve-escuro {
  border: 1px solid var(--ink);
  background: var(--ink);
  color: var(--paper);
}
.ve-escuro[aria-disabled='true'],
.ve-sec[aria-disabled='true'] {
  cursor: wait;
  opacity: 0.6;
}
.ve-sec:focus-visible,
.ve-escuro:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
</style>
