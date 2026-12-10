<script setup lang="ts">
import { normalizeWhatsapp } from '~~/shared/utils/phone'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Ajuda · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * Dúvidas frequentes e o contato da imobiliária. As respostas descrevem o que a tela faz hoje (o comprovante
 * passa pela conferência, a segunda via vai pelo WhatsApp): se o fluxo mudar, a resposta muda junto, ou a
 * página de ajuda passa a ensinar um caminho que não existe. As respostas 1 e 2 citam entre «» os rótulos
 * exatos dos botões do Financeiro (`PortalCobrancaInquilino.vue`): renomear o botão lá exige renomear aqui,
 * senão a pessoa procura um botão que não existe. Parafrasear o rótulo foi descartado justamente por isso.
 */
const tenant = useTenant()
const nome = computed(() => tenant.value?.name?.trim() || 'imobiliária')
// Mesmo critério de solicitacoes.vue e do PortalContato: sem canal, «Fale com a X.» convidaria a falar e logo
// abaixo o PortalContato diria que não há canal cadastrado.
const temCanal = computed(() => Boolean(normalizeWhatsapp(tenant.value?.whatsapp) || tenant.value?.email?.trim()))

const PERGUNTAS = [
  {
    p: 'Paguei o aluguel. Como aviso a imobiliária?',
    r: 'No Financeiro, toque em «Já paguei: enviar comprovante» na cobrança e mande a foto ou o PDF. Ela fica «em conferência» até a imobiliária confirmar.',
  },
  {
    p: 'Meu boleto venceu. E agora?',
    r: 'No Financeiro, toque em «Boleto vencido? Pedir segunda via». A mensagem para a imobiliária já sai pronta, com o mês e o valor atualizado.',
  },
  {
    p: 'Não encontro um documento.',
    r: 'Aparecem em Documentos só os arquivos que a imobiliária liberou para você. Boletos e comprovantes ficam no Financeiro. Se faltar algum, peça pelo contato abaixo.',
  },
  {
    p: 'Tenho mais de um contrato ou papel.',
    r: 'Toque no contrato no alto da tela, por exemplo «Apto 12 · Inquilino», e escolha outra locação ou outro papel (inquilino, proprietário ou fiador).',
  },
] as const
</script>

<template>
  <PortalPagina titulo="Ajuda" subtitulo="Respostas rápidas e o contato da imobiliária." sem-locacao>
    <section class="aj" aria-labelledby="aj-faq">
      <h2 id="aj-faq">Dúvidas frequentes</h2>
      <details v-for="q in PERGUNTAS" :key="q.p" class="aj-item">
        <summary>
          <span>{{ q.p }}</span>
          <span class="aj-seta" aria-hidden="true">›</span>
        </summary>
        <p>{{ q.r }}</p>
      </details>
    </section>
    <section aria-labelledby="aj-contato">
      <h2 id="aj-contato" class="aj-h2">Ainda precisa de ajuda?</h2>
      <p v-if="temCanal" class="aj-linha">Fale com a {{ nome }}.</p>
      <PortalContato na-barra />
    </section>
  </PortalPagina>
</template>

<style scoped>
.aj {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.aj h2,
.aj-h2 {
  margin: 0 0 8px;
  font-size: var(--fs-body);
  font-weight: 800;
}
.aj-h2 {
  margin-bottom: 12px;
}
.aj-item {
  border-top: 1px solid var(--line);
}
.aj-item:first-of-type {
  border-top: 0;
}
.aj-item summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 48px;
  padding: 8px 0;
  font-size: var(--fs-ui);
  font-weight: 700;
  cursor: pointer;
  list-style: none;
}
.aj-item summary::-webkit-details-marker {
  display: none;
}
.aj-seta {
  flex: none;
  color: var(--ink-soft);
  transition: transform 0.15s;
}
.aj-item[open] .aj-seta {
  transform: rotate(90deg);
}
@media (prefers-reduced-motion: reduce) {
  .aj-seta {
    transition: none;
  }
}
.aj-linha {
  margin: 0 0 12px;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.aj-item summary:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.aj-item p {
  margin: 0 0 14px;
  font-size: var(--fs-ui);
  line-height: 1.5;
  color: var(--ink);
}
</style>
