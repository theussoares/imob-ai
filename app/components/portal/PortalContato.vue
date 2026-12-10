<script setup lang="ts">
import { mailtoComMensagem } from '~~/shared/utils/portal-contato'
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
 *
 * Duas variantes: cartões (padrão, também no «Nenhum contrato» e na Ajuda) e, com `naBarra`, botões
 * contornados na `PortalBarraAcao`, para o pedido ficar ao alcance do polegar. Os botões não usam o
 * `bloqueada` da barra: WhatsApp e e-mail abrem outro app, que tem a própria fila de envio e não chama o
 * nosso servidor, então sem rede o link continua útil. Desabilitá-los tiraria da pessoa o único caminho
 * que ainda funciona. Nenhum é amarelo: canal de contato não é «a» próxima ação da tela.
 */
const props = defineProps<{ mensagem?: string; naBarra?: boolean }>()
const tenant = useTenant()
/**
 * No SSR `usePortalCelular()` é false, então na recarga do celular o par de botões nasce no meio da página e
 * salta para a barra do pé depois da hidratação. Escondê-lo no celular até montar evita o salto. Alternativa
 * descartada: adivinhar o celular pelo User-Agent no servidor (erra tablet e janela estreita; ver
 * `usePortalCelular`). Custo: sem JS o celular não vê os botões, aceito porque a Área do Cliente já não
 * funciona sem JS (o login é no cliente).
 */
const montado = useMounted()

const whatsapp = computed(() => {
  const numero = normalizeWhatsapp(tenant.value?.whatsapp)
  if (!numero) return null
  const texto = props.mensagem ? `?text=${encodeURIComponent(props.mensagem)}` : ''
  return `https://wa.me/${numero}${texto}`
})
const email = computed(() => tenant.value?.email?.trim() || null)
// O corpo é a mesma mensagem que o WhatsApp já recebe; sem assunto, para não criar texto novo na política.
const mailto = computed(() => (email.value ? mailtoComMensagem(email.value, props.mensagem) : undefined))
</script>

<template>
  <div class="contato" :class="{ 'contato--barra': naBarra, 'contato--antes': !montado }">
    <PortalBarraAcao v-if="naBarra && (whatsapp || email)" rotulo="Falar com a imobiliária">
      <div class="contato-par">
        <a v-if="whatsapp" :href="whatsapp" target="_blank" rel="noopener noreferrer" class="contato-btn">
          <span aria-hidden="true"><AppIcon name="wa" /></span>
          WhatsApp
        </a>
        <a v-if="email" :href="mailto" class="contato-btn">
          <span aria-hidden="true"><AppIcon name="mail" /></span>
          E-mail
        </a>
      </div>
    </PortalBarraAcao>
    <template v-else-if="!naBarra">
      <a v-if="whatsapp" :href="whatsapp" target="_blank" rel="noopener noreferrer" class="canal">
        <span class="canal-ic" aria-hidden="true"><AppIcon name="wa" /></span>
        <span class="canal-txt">
          <b>WhatsApp</b>
          <small>Fale com a {{ tenant?.name || 'imobiliária' }}</small>
        </span>
      </a>
      <a v-if="email" :href="mailto" class="canal">
        <span class="canal-ic" aria-hidden="true"><AppIcon name="mail" /></span>
        <span class="canal-txt">
          <b>E-mail</b>
          <small>{{ email }}</small>
        </span>
      </a>
    </template>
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
.contato--barra {
  display: block;
}
/*
 * Um único filho para a barra: a barra do pé é `nowrap` com filhos `flex: 1`, e a 200% de zoom (188 px) dois
 * botões soltos viravam 73 px cada, com «WhatsApp» cortado e «E-mail» em duas linhas. Aqui o par quebra de
 * linha quando não cabe lado a lado (base de 8em); a 375 px continuam lado a lado, e um canal só ocupa a linha.
 */
.contato-par {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  width: 100%;
}
.contato-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex: 1 1 8em;
  min-width: 0;
  min-height: 48px;
  white-space: nowrap;
  max-width: 260px;
  padding: 0 16px;
  border: 1.5px solid var(--line-controle);
  border-radius: 12px;
  background: var(--paper);
  color: var(--ink);
  font-size: var(--fs-body);
  font-weight: 700;
  text-decoration: none;
}
.contato-btn:hover {
  background: var(--brand-ghost);
}
.contato-btn:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.contato-btn > span {
  display: grid;
  font-size: 20px;
  color: currentColor;
}
/* Na barra do pé (ou num cartão estreito) os botões dividem a linha inteira. */
@media (max-width: 767px) {
  .contato--antes .contato-par {
    display: none;
  }
  .contato-btn {
    max-width: none;
  }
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
