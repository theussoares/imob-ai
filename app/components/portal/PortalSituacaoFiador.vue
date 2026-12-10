<script setup lang="ts">
import type { LocacaoFiador } from '~~/shared/models/portal-gestao'
import { resumoFiador } from '~~/shared/utils/portal-financeiro'

/**
 * O que o fiador vê do financeiro: em dia ou não, quantos meses e quanto. Sem cobrança por cobrança, sem
 * boleto e sem comprovante: o fiador responde pela dívida, não administra o aluguel, e a lista mês a mês do
 * inquilino é dado dele (o servidor nem a manda, ver `LocacaoFiador`).
 *
 * «Falar com a imobiliária» abre o `PortalContato` numa folha, nos dois casos (em dia ou em atraso): quem
 * garante o aluguel tem dúvida mesmo sem atraso. Uma página de contato à parte foi descartada porque tiraria
 * o fiador do cartão que acabou de ler.
 */
const props = defineProps<{ locacao: LocacaoFiador }>()
const resumo = computed(() => resumoFiador(props.locacao.situacao))
const contatoAberto = ref(false)
</script>

<template>
  <section :class="['fia', { 'fia-atraso': !locacao.situacao.emDia }]" aria-labelledby="fia-titulo">
    <span class="fia-ic" aria-hidden="true"><AppIcon :name="locacao.situacao.emDia ? 'check' : 'alert'" /></span>
    <div class="fia-corpo">
      <p class="fia-rot">Situação da locação</p>
      <h2 id="fia-titulo"><span aria-hidden="true">{{ locacao.situacao.emDia ? '✓' : '!' }}</span> {{ resumo.titulo }}</h2>
      <p class="fia-det">{{ resumo.detalhe }}</p>
      <p v-if="!locacao.situacao.emDia" class="fia-det">Para entender a situação, fale com a imobiliária.</p>
      <button type="button" class="fia-falar" aria-haspopup="dialog" @click="contatoAberto = true">
        <AppIcon name="wa" /> Falar com a imobiliária
      </button>
    </div>
  </section>
  <p class="fia-nota">Você vê só a situação. Os valores de cada mês e o boleto são do inquilino.</p>

  <GestaoFolha :aberta="contatoAberto" titulo="Falar com a imobiliária" @fechar="contatoAberto = false">
    <PortalContato />
    <template #acoes>
      <button type="button" class="fia-fechar" @click="contatoAberto = false">Fechar</button>
    </template>
  </GestaoFolha>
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
.fia-corpo {
  min-width: 0;
}
.fia-falar,
.fia-fechar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 600;
  cursor: pointer;
}
.fia-falar {
  /* Ao lado do ícone, a 188 px (fonte a 200% num celular de 375) o rótulo numa linha só passava do cartão.
     Alternativa descartada: \`flex-wrap\` no \`.fia\`, que derrubaria o texto inteiro para baixo do ícone. */
  max-width: 100%;
  margin-top: 14px;
  white-space: normal;
  text-align: center;
}
.fia-fechar {
  width: 100%;
}
.fia-falar:hover,
.fia-fechar:hover {
  background: var(--surface);
}
.fia-falar:focus-visible,
.fia-fechar:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
.fia-nota {
  margin: 12px 0 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
</style>
