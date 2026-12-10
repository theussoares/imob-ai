<script setup lang="ts">
import { normalizeWhatsapp } from '~~/shared/utils/phone'

/**
 * Como falar com a imobiliária: o WhatsApp e o e-mail cadastrados dela, de `useTenant()`.
 *
 * Solicitações e Ajuda usam este bloco e nada mais: chamado e chat dentro do portal ficaram fora do escopo
 * por decisão (a imobiliária já atende por esses dois canais). Canal que a imobiliária não cadastrou não é
 * desenhado: um botão para lugar nenhum seria pior que nada. Sem nenhum dos dois, a tela diz isso.
 *
 * O WhatsApp passa por `normalizeWhatsapp` e não pelo número cru: o cadastro aceita número sem DDI, e o
 * `wa.me` sem o 55 abre uma conversa com outro número.
 */
const props = defineProps<{ mensagem?: string }>()
const tenant = useTenant()

const whatsapp = computed(() => {
  const numero = normalizeWhatsapp(tenant.value?.whatsapp)
  if (!numero) return null
  const texto = props.mensagem ? `?text=${encodeURIComponent(props.mensagem)}` : ''
  return `https://wa.me/${numero}${texto}`
})
const email = computed(() => tenant.value?.email?.trim() || null)
</script>

<template>
  <div class="contato">
    <a v-if="whatsapp" :href="whatsapp" target="_blank" rel="noopener noreferrer" class="canal">
      <span class="canal-ic" aria-hidden="true"><AppIcon name="wa" /></span>
      <span class="canal-txt">
        <b>WhatsApp</b>
        <small>Fale com a {{ tenant?.name || 'imobiliária' }}</small>
      </span>
    </a>
    <a v-if="email" :href="`mailto:${email}`" class="canal">
      <span class="canal-ic" aria-hidden="true"><AppIcon name="mail" /></span>
      <span class="canal-txt">
        <b>E-mail</b>
        <small>{{ email }}</small>
      </span>
    </a>
    <p v-if="!whatsapp && !email" class="contato-nada">
      A imobiliária ainda não cadastrou um canal de contato. Procure o atendimento que ela já usa com você.
    </p>
  </div>
</template>

<style scoped>
.contato {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
}
.canal {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 64px;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
  text-decoration: none;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.canal:hover {
  border-color: var(--line-2);
  background: var(--brand-ghost);
}
.canal:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.canal-ic {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--gestao-amarelo);
  color: #17171a;
  font-size: 20px;
}
.canal-txt {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.canal-txt b {
  font-size: var(--fs-body);
}
.canal-txt small {
  font-size: var(--fs-ui);
  color: var(--ink-soft);
  overflow-wrap: anywhere;
}
.contato-nada {
  margin: 0;
  grid-column: 1 / -1;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
</style>
