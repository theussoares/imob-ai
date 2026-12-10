<script setup lang="ts">
import { normalizeWhatsapp } from '~~/shared/utils/phone'
import { mostraAtalhoDeProblema } from '~~/shared/utils/portal-contato'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Solicitações · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * Solicitações são os canais da imobiliária, e não um formulário de chamado: chamado e chat dentro do portal
 * ficaram fora do escopo por decisão (ver `PortalContato`). Não depende de contrato (`sem-locacao`): quem está
 * sem vínculo é justamente quem precisa pedir alguma coisa.
 *
 * A mensagem pronta cita a locação selecionada, para a imobiliária saber de qual contrato se trata sem
 * perguntar; não leva nome, documento nem telefone, que ficariam no histórico do WhatsApp das duas pontas.
 * Ela é mostrada na tela porque o mesmo texto vai no WhatsApp e no corpo do e-mail: a pessoa vê o que sai.
 */
const route = useRoute()
const tenant = useTenant()
const { selecionada } = usePortalLocacao()
const { itens } = usePortalVistorias()

const mensagem = computed(() =>
  selecionada.value ? `Olá! Tenho uma solicitação sobre a locação ${selecionada.value.id} (${selecionada.value.imovel}).` : 'Olá! Tenho uma solicitação.',
)

// Mesmo critério do `PortalContato` (WhatsApp normalizado ou e-mail preenchido), repetido aqui de propósito:
// um composable só para isto seria mais código que a duplicação. Sem canal, a caixa «Mensagem pronta»
// prometeria um envio que não existe, e o `PortalContato` já explica a falta.
const temCanal = computed(() => Boolean(normalizeWhatsapp(tenant.value?.whatsapp) || tenant.value?.email?.trim()))

// `temVistorias` segue a regra que põe «Vistorias» no «Mais»: o atalho não pode levar a uma página que o menu esconde.
const mostraAtalho = computed(() =>
  mostraAtalhoDeProblema({
    papel: selecionada.value?.papel ?? null,
    encerrada: selecionada.value?.encerrada ?? false,
    temVistorias: itens.value.length > 0,
  }),
)
</script>

<template>
  <PortalPagina titulo="Solicitações" subtitulo="Pedidos são feitos direto com a imobiliária, pelo WhatsApp ou e-mail." sem-locacao>
    <p class="sol-aviso">Não é um chamado com número de protocolo: a imobiliária responde pelo mesmo canal.</p>

    <section v-if="temCanal" class="sol">
      <h2>Mensagem pronta</h2>
      <p class="sol-msg">{{ mensagem }}</p>
      <p class="sol-dica">Vai junto no canal que você escolher. Dá para completar antes de enviar.</p>
    </section>

    <NuxtLink
      v-if="mostraAtalho"
      class="sol-atalho"
      :to="{ path: '/area-cliente/vistorias/problemas', query: route.query }"
      aria-label="Problema no imóvel? Registre com fotos. Vistorias, Problemas no imóvel"
    >
      <b>Problema no imóvel? Registre com fotos</b>
      <small>Vistorias <span aria-hidden="true">›</span> Problemas no imóvel</small>
    </NuxtLink>

    <PortalContato na-barra :mensagem="mensagem" />
  </PortalPagina>
</template>

<style scoped>
.sol-aviso {
  margin: 0;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.sol {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.sol h2 {
  margin: 0 0 8px;
  font-size: var(--fs-body);
  font-weight: 800;
}
.sol-msg {
  margin: 0 0 8px;
  font-size: var(--fs-body);
  overflow-wrap: anywhere;
}
.sol-dica {
  margin: 0;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.sol-atalho {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-height: 48px;
  padding: 12px 16px;
  border: 1.5px solid var(--line-controle);
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
  text-decoration: none;
}
.sol-atalho b {
  font-size: var(--fs-body);
  font-weight: 800;
}
.sol-atalho small {
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.sol-atalho:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
</style>
