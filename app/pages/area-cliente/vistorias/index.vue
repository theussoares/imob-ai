<script setup lang="ts">
import { estadoEfetivo } from '~~/layers/gestao/domain/vistoria-estados'
import { dataDaVistoria, ROTULO_TIPO_VISTORIA, rotuloSituacao } from '~~/shared/utils/portal-vistoria'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Vistorias · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * As vistorias publicadas da locação, a mais recente primeiro. A lista é a mesma que decide o item do menu
 * (`usePortalVistorias`); aqui ela é buscada de novo ao entrar, para quem chega pelo atalho depois de outro
 * inquilino ter respondido não ver a situação velha.
 *
 * A data do desfecho fica no detalhe: o resumo não a traz, e «Aceita» sem data aqui é melhor que uma
 * chamada por vistoria só para completar a frase.
 */
const route = useRoute()
const { selecionada, detalhe } = usePortalLocacao()
const { itens, carregar } = usePortalVistorias()
const carregando = ref(true)

watch(
  () => (selecionada.value ? `${selecionada.value.id}:${selecionada.value.papel}` : ''),
  async (chave) => {
    if (!chave) return
    carregando.value = true
    await carregar()
    carregando.value = false
  },
  { immediate: true },
)

const papel = computed(() => (selecionada.value?.papel === 'proprietario' ? 'proprietario' : 'inquilino'))
// `estadoEfetivo` só por garantia de minuto: o servidor já manda efetivo, e o resumo pode ter ficado aberto.
const linhas = computed(() =>
  itens.value.map((r) => ({ ...r, situacao: rotuloSituacao({ estado: estadoEfetivo(r, new Date()), prazoAte: r.prazoAte, desfecho: null }, papel.value) })),
)
</script>

<template>
  <PortalPagina titulo="Vistorias" subtitulo="Os laudos de entrada e de saída do imóvel, publicados pela imobiliária.">
    <template v-if="detalhe">
      <PortalVazio
        v-if="!carregando && !linhas.length"
        titulo="Nenhuma vistoria publicada"
        texto="Quando a imobiliária publicar a vistoria deste imóvel, ela aparece aqui e você recebe um e-mail."
      />
      <ul v-else class="vl-lista">
        <li v-for="r in linhas" :key="r.id">
          <NuxtLink :to="{ path: `/area-cliente/vistorias/${r.id}`, query: route.query }" class="vl-item" :data-testid="`vistoria-${r.id}`">
            <span class="vl-ic" aria-hidden="true"><AppIcon name="eye" /></span>
            <span class="vl-texto">
              <b>{{ ROTULO_TIPO_VISTORIA[r.tipo] }}</b>
              <small>{{ r.situacao }}</small>
              <small v-if="r.publicadaEm">Publicada em {{ dataDaVistoria(r.publicadaEm) }}</small>
            </span>
            <span class="vl-seta" aria-hidden="true"><AppIcon name="arrow-right" /></span>
          </NuxtLink>
        </li>
      </ul>
      <PortalOcorrencias v-if="papel === 'inquilino' && selecionada" :locacao-id="selecionada.id" />
    </template>
  </PortalPagina>
</template>

<style scoped>
.vl-lista {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.vl-item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 64px;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
  text-decoration: none;
}
.vl-item:hover {
  background: var(--brand-ghost);
}
.vl-item:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.vl-ic {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--surface);
}
.vl-texto {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
.vl-texto b {
  font-size: var(--fs-ui);
}
.vl-texto small {
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
.vl-seta {
  flex: none;
  color: var(--ink-soft);
}
</style>
