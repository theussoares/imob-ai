<script setup lang="ts">
import { falhaDaAcao } from '~~/shared/utils/portal-falha'
import { documentosDoPortal, tamanhoArquivo } from '~~/shared/utils/portal-visao'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Documentos · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * Os documentos que a imobiliária liberou para esta locação, por categoria. Boleto e comprovante não estão
 * aqui (ver `documentosDoPortal`): ficam no Financeiro, junto da cobrança a que pertencem.
 *
 * O download leva `?papel=`: a mesma pessoa pode ser inquilina e fiadora da mesma locação, e o servidor só
 * entrega o documento pelo vínculo que o banco confirma para aquele papel.
 */
const { selecionada, detalhe } = usePortalLocacao()

const grupos = computed(() => documentosDoPortal(detalhe.value?.documentos ?? []))

const baixando = ref<string | null>(null)
const erro = ref<{ id: string; mensagem: string } | null>(null)

// `location.assign` e não janela nova: o iOS bloqueia a janela aberta depois do `await` (ver `portal-mobile.test.ts`).
async function baixar(docId: string) {
  const sel = selecionada.value
  if (!sel || baixando.value) return
  erro.value = null
  baixando.value = docId
  try {
    const { url } = await portalFetch<{ url: string }>(
      `/api/portal/locacoes/${encodeURIComponent(sel.id)}/documentos/${encodeURIComponent(docId)}`,
      { method: 'POST', query: { papel: sel.papel } },
    )
    window.location.assign(url)
  } catch (e) {
    erro.value = { id: docId, mensagem: falhaDaAcao(e, 'baixar').mensagem }
  } finally {
    baixando.value = null
  }
}
</script>

<template>
  <PortalPagina titulo="Documentos" subtitulo="Contrato, vistoria e outros arquivos da sua locação.">
    <template v-if="detalhe">
      <PortalVazio
        v-if="!grupos.length"
        titulo="Nenhum documento disponível"
        texto="Quando a imobiliária liberar um documento desta locação para você, ele aparece aqui. Boletos e comprovantes ficam no Financeiro."
      />
      <section v-for="g in grupos" :key="g.categoria" class="doc-grupo" :aria-labelledby="`doc-${g.categoria}`">
        <h2 :id="`doc-${g.categoria}`">{{ g.rotulo }}</h2>
        <ul class="doc-lista">
          <li v-for="d in g.documentos" :key="d.id" class="doc-item">
            <span class="doc-ic" aria-hidden="true"><AppIcon name="notes" /></span>
            <span class="doc-nome">
              <b>{{ d.nome }}</b>
              <small v-if="tamanhoArquivo(d.tamanho)">{{ tamanhoArquivo(d.tamanho) }}</small>
              <small v-if="erro?.id === d.id" class="doc-erro" role="alert">{{ erro.mensagem }}</small>
            </span>
            <button type="button" class="doc-btn" :disabled="baixando !== null" :aria-busy="baixando === d.id" @click="baixar(d.id)">
              <AppIcon name="download" /> {{ baixando === d.id ? 'Abrindo…' : 'Baixar' }}
            </button>
          </li>
        </ul>
      </section>
    </template>
  </PortalPagina>
</template>

<style scoped>
.doc-grupo {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.doc-grupo h2 {
  margin: 0 0 6px;
  font-size: var(--fs-body);
  font-weight: 800;
}
.doc-lista {
  margin: 0;
  padding: 0;
  list-style: none;
}
.doc-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 12px;
  padding: 12px 0;
  border-top: 1px solid var(--line);
}
.doc-item:first-child {
  border-top: 0;
}
.doc-ic {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--surface);
  font-size: 18px;
}
.doc-nome {
  display: flex;
  flex: 1 1 160px;
  flex-direction: column;
  min-width: 0;
}
.doc-nome b {
  font-size: var(--fs-ui);
  overflow-wrap: anywhere;
}
.doc-nome small {
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
.doc-nome .doc-erro {
  color: var(--danger);
  font-weight: 700;
}
.doc-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  cursor: pointer;
}
.doc-btn:hover {
  background: var(--brand-ghost);
}
.doc-btn:disabled {
  cursor: wait;
  opacity: 0.6;
}
.doc-btn:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
</style>
