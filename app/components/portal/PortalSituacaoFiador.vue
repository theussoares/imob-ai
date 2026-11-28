<script setup lang="ts">
import type { LocacaoFiador } from '~~/shared/models/portal-gestao'
import { resumoFiador } from '~~/shared/utils/portal-financeiro'

/**
 * O que o fiador vê do financeiro: em dia ou não, quantos meses e quanto. Sem cobrança por cobrança, sem
 * boleto e sem comprovante: o fiador responde pela dívida, não administra o aluguel, e a lista mês a mês do
 * inquilino é dado dele (o servidor nem a manda, ver `LocacaoFiador`).
 */
const props = defineProps<{ locacao: LocacaoFiador }>()
const resumo = computed(() => resumoFiador(props.locacao.situacao))
</script>

<template>
  <section :class="['fia', { 'fia-atraso': !locacao.situacao.emDia }]" aria-labelledby="fia-titulo">
    <span class="fia-ic" aria-hidden="true"><AppIcon :name="locacao.situacao.emDia ? 'check' : 'alert'" /></span>
    <div>
      <p class="fia-rot">Situação da locação</p>
      <h2 id="fia-titulo">{{ resumo.titulo }}</h2>
      <p class="fia-det">{{ resumo.detalhe }}</p>
      <p v-if="!locacao.situacao.emDia" class="fia-det">Para entender a situação, fale com a imobiliária.</p>
    </div>
  </section>
</template>

<style scoped>
.fia {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.fia-atraso {
  border-color: var(--danger-line);
}
.fia-ic {
  display: grid;
  place-items: center;
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: var(--surface);
  font-size: 22px;
}
.fia-atraso .fia-ic {
  background: var(--danger-ghost);
  color: var(--danger);
}
.fia h2 {
  margin: 2px 0 0;
  font-size: var(--fs-title);
  font-weight: 800;
}
.fia-rot {
  margin: 0;
  font-size: var(--fs-caption);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ink-soft);
}
.fia-det {
  margin: 4px 0 0;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
</style>
