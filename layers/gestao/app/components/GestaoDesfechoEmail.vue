<script setup lang="ts">
import {
  MOTIVO_EMAIL_NA_TELA,
  ORIENTACAO_EMAIL_DESCONHECIDO,
  textoEmailEnviado,
  TEXTO_NAO_CHEGOU,
  TEXTO_PRAZO_SUSPENSO,
  type DesfechoEmail,
} from '../../domain/vistoria-tela'

/**
 * O que aconteceu com o e-mail da publicação, na própria tela. Antes era um toast de erro que sumia em segundos:
 * a gestão saía sem saber que o prazo não abriu, e o laudo ficava publicado sem ciência correndo.
 *
 * Reenviar aparece em todo motivo de falha, inclusive os que reenviar sozinho não resolve: o servidor refaz a
 * checagem a cada envio, e sem o botão a gestão corrige o cadastro e fica sem como mandar (decisão do jurídico).
 */
const props = defineProps<{ desfecho: DesfechoEmail; podeReenviar: boolean; locacaoId: string; ocupado: boolean }>()
const emit = defineEmits<{ reenviar: [] }>()

const motivo = computed(() => (props.desfecho.tipo === 'nao_chegou' && props.desfecho.motivo ? MOTIVO_EMAIL_NA_TELA[props.desfecho.motivo] : null))
/** Texto 3 da spec: motivo e orientação em todo motivo conhecido, sem destinatário incluído, no mesmo formato. */
const linhaDoMotivo = computed(() => {
  if (props.desfecho.tipo !== 'nao_chegou') return ''
  if (!motivo.value) return ORIENTACAO_EMAIL_DESCONHECIDO
  return `Motivo: ${motivo.value.motivo}. ${motivo.value.orientacao}`
})
/** O acesso do inquilino e o e-mail dele se resolvem na locação: o atalho poupa achá-la pelo menu. */
const levaALocacao = computed(() => props.desfecho.tipo === 'suspenso' || (props.desfecho.tipo === 'nao_chegou' && props.desfecho.motivo === 'sem_destinatario'))
</script>

<template>
  <section
    class="[display:grid] gap-3 rounded-[14px] border bg-[var(--paper)] p-4"
    :class="desfecho.tipo === 'enviado' ? 'border-[var(--line)]' : 'border-[var(--danger)]'"
    aria-labelledby="desfecho-email-titulo"
    data-testid="vistoria-desfecho-email"
  >
    <div class="flex items-start gap-3">
      <span
        class="[display:grid] size-6 flex-none place-items-center rounded-full text-[14px] font-bold"
        :class="desfecho.tipo === 'enviado' ? 'bg-[var(--ok)] text-white' : 'bg-[var(--danger)] text-[var(--paper)]'"
        aria-hidden="true"
      >{{ desfecho.tipo === 'enviado' ? '✓' : '!' }}</span>
      <div class="[display:grid] min-w-0 flex-1 gap-1.5">
        <h2 id="desfecho-email-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">
          {{ desfecho.tipo === 'enviado' ? 'Laudo publicado' : 'E-mail ao inquilino' }}
        </h2>
        <p v-if="desfecho.tipo === 'enviado'" class="m-0" data-testid="desfecho-enviado">{{ textoEmailEnviado(desfecho.prazoAte) }}</p>
        <template v-else-if="desfecho.tipo === 'nao_chegou'">
          <p class="m-0" data-testid="desfecho-nao-chegou">{{ TEXTO_NAO_CHEGOU }}</p>
          <p class="m-0 font-semibold" data-testid="desfecho-motivo">{{ linhaDoMotivo }}</p>
        </template>
        <p v-else class="m-0 font-semibold" data-testid="desfecho-suspenso">{{ TEXTO_PRAZO_SUSPENSO }}.</p>
      </div>
    </div>

    <div v-if="podeReenviar || levaALocacao" class="flex flex-wrap gap-2">
      <NuxtLink
        v-if="levaALocacao"
        :to="`/gestao/locacao/${locacaoId}`"
        class="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] no-underline sm:flex-none"
        data-testid="desfecho-abrir-locacao"
      >
        Abrir a locação
      </NuxtLink>
      <button
        v-if="podeReenviar"
        type="button"
        class="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-xl bg-[var(--gestao-amarelo)] px-4 font-bold text-[#17171a] hover:opacity-90 disabled:cursor-wait disabled:opacity-60 sm:flex-none"
        :disabled="ocupado"
        :aria-busy="ocupado"
        aria-describedby="desfecho-reenvio-nota"
        data-testid="vistoria-reenviar"
        @click="emit('reenviar')"
      >
        Reenviar e-mail
      </button>
    </div>
    <p v-if="podeReenviar" id="desfecho-reenvio-nota" class="m-0 text-[13px] text-[var(--ink-soft)]">O reenvio refaz a checagem antes de enviar.</p>
  </section>
</template>
