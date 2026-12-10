<script setup lang="ts">
import { TEXTO_VISTORIA } from '~~/shared/utils/portal-vistoria'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Problemas no imóvel · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * Tela própria dos problemas no imóvel (antes uma seção no pé da lista de vistorias). A lista de relatos é
 * buscada pelo `PortalOcorrencias`, que avisa por `falhou` quando o servidor recusa (404 a quem não é inquilino
 * e com o módulo desligado): a página troca o conteúdo pelo estado vazio, sem uma segunda chamada só para
 * descobrir isso. O proprietário vê o mesmo vazio sem chamar nada, e o fiador, o aviso: nenhum dos dois chama
 * `/ocorrencias`.
 */
const route = useRoute()
const { selecionada, detalhe } = usePortalLocacao()

const fiador = computed(() => selecionada.value?.papel === 'fiador')
const inquilino = computed(() => selecionada.value?.papel === 'inquilino')

// Falha é da locação em que ocorreu: trocar de locação começa de novo (a chave também remonta o componente).
const falhou = ref(false)
watch(
  () => selecionada.value?.id,
  () => (falhou.value = false),
)
</script>

<template>
  <PortalPagina titulo="Problemas no imóvel" subtitulo="Apareceu um problema durante a locação, como uma goteira? Avise a imobiliária por aqui, com fotos.">
    <template v-if="detalhe">
      <NuxtLink :to="{ path: '/area-cliente/vistorias', query: route.query }" class="pb-volta"><span aria-hidden="true">‹</span> Vistorias</NuxtLink>
      <p v-if="fiador" class="pb-fiador"><span aria-hidden="true">i</span> {{ TEXTO_VISTORIA.fiador }}</p>
      <PortalVazio v-else-if="!inquilino || falhou" titulo="Problemas no imóvel ficam com quem aluga.">
        <NuxtLink :to="{ path: '/area-cliente/vistorias', query: route.query }" class="pb-volta">Ir para Vistorias</NuxtLink>
      </PortalVazio>
      <PortalOcorrencias v-else-if="selecionada" :key="selecionada.id" :locacao-id="selecionada.id" :encerrada="selecionada.encerrada" @falhou="falhou = true" />
    </template>
  </PortalPagina>
</template>

<style scoped>
.pb-volta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  color: var(--ink);
  font-size: var(--fs-ui);
  font-weight: 700;
  text-decoration: underline;
}
.pb-volta:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.pb-fiador {
  margin: 0;
  color: var(--ink-soft);
  font-size: var(--fs-ui);
}
</style>
