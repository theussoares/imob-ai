<script setup lang="ts">
definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Solicitações · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * Solicitações são os canais da imobiliária, e não um formulário de chamado: chamado e chat dentro do portal
 * ficaram fora do escopo por decisão (ver `PortalContato`). Não depende de contrato (`sem-locacao`): quem está
 * sem vínculo é justamente quem precisa pedir alguma coisa.
 *
 * A mensagem pronta cita a locação selecionada, para a imobiliária saber de qual contrato se trata sem
 * perguntar; não leva nome, documento nem telefone, que ficariam no histórico do WhatsApp das duas pontas.
 */
const { selecionada } = usePortalLocacao()
const mensagem = computed(() =>
  selecionada.value ? `Olá! Tenho uma solicitação sobre a locação ${selecionada.value.id} (${selecionada.value.imovel}).` : 'Olá! Tenho uma solicitação.',
)
</script>

<template>
  <PortalPagina titulo="Solicitações" subtitulo="Precisa de reparo, de uma declaração ou de outra coisa? Fale direto com a imobiliária." sem-locacao>
    <section class="sol">
      <h2>Como pedir</h2>
      <ol>
        <li>Escolha o canal abaixo.</li>
        <li>Conte o que precisa; pelo WhatsApp a mensagem já sai com o código da sua locação.</li>
        <li>A imobiliária responde por ali mesmo.</li>
      </ol>
    </section>
    <PortalContato :mensagem="mensagem" />
  </PortalPagina>
</template>

<style scoped>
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
.sol ol {
  display: grid;
  gap: 6px;
  margin: 0;
  padding-left: 20px;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
</style>
