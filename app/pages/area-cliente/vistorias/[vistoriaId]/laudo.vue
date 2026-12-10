<script setup lang="ts">
import type { FotoDoLaudo } from '~/components/VistoriaLaudoImpressao.vue'
import { linhasDosAdendos } from '~~/layers/gestao/domain/vistoria-modelo'
import type { VistoriaPortal } from '~~/shared/models/portal-vistoria'

/**
 * O laudo em página de impressão, o mesmo componente do gestão (`VistoriaLaudoImpressao`): «Baixar PDF» é o
 * «Salvar como PDF» do navegador. Sem o layout do portal, que sairia no papel; por isso a sessão é iniciada
 * aqui (o middleware já a conferiu) e a locação e o papel vêm da URL, que o detalhe sempre passa.
 *
 * Só fotos de item, como no gestão. A contestação é do inquilino e não entra no laudo da imobiliária: o
 * proprietário imprimiria um documento diferente do que o inquilino imprime.
 */
definePageMeta({ layout: false, middleware: 'portal' })
useHead({ title: 'Laudo de vistoria · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

const route = useRoute()
const tenant = useTenant()
const vistoriaId = computed(() => String(route.params.vistoriaId))
const locacaoId = computed(() => String(route.query.l ?? ''))
const papel = computed(() => String(route.query.p ?? ''))

const v = ref<VistoriaPortal | null>(null)
const fotos = ref<FotoDoLaudo[]>([])
const erro = ref('')
const carregandoFotos = ref(true)

onMounted(async () => {
  const base = `/api/portal/locacoes/${encodeURIComponent(locacaoId.value)}/vistorias/${encodeURIComponent(vistoriaId.value)}`
  try {
    v.value = await portalFetch<VistoriaPortal>(base, { query: { papel: papel.value } })
  } catch {
    erro.value = 'Não foi possível abrir o laudo. Volte à vistoria e tente de novo.'
    return
  }
  const deItem = v.value.midias.filter((m) => m.alvoTipo === 'item' && m.alvoId)
  fotos.value = await Promise.all(
    deItem.map(async (m) => {
      const url = m.tipo === 'foto'
        ? await portalFetch<{ url: string }>(`${base}/midias/${encodeURIComponent(m.id)}`, { query: { papel: papel.value } }).then((r) => r.url, () => null)
        : null
      return { id: m.id, alvoId: m.alvoId, tipo: m.tipo, url, capturadaEm: m.capturadaEm, sha256: m.sha256 }
    }),
  )
  carregandoFotos.value = false
})

const imprimir = () => window.print()
</script>

<template>
  <main class="min-h-dvh bg-neutral-200 py-6 print:bg-white print:py-0">
    <div class="mx-auto mb-4 flex max-w-[800px] flex-wrap items-center justify-between gap-2 px-4 print:hidden">
      <NuxtLink :to="{ path: `/area-cliente/vistorias/${vistoriaId}`, query: route.query }" class="font-semibold text-neutral-900 underline">
        ← Voltar à vistoria
      </NuxtLink>
      <button
        type="button"
        class="min-h-11 cursor-pointer rounded-[10px] bg-neutral-900 px-4 font-bold text-white hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
        :disabled="!v || carregandoFotos"
        data-testid="laudo-imprimir"
        @click="imprimir"
      >
        {{ carregandoFotos && v ? 'Carregando fotos…' : 'Imprimir ou salvar em PDF' }}
      </button>
    </div>

    <p v-if="erro" role="alert" class="mx-auto max-w-[800px] rounded-lg bg-white px-4 py-3 font-bold text-red-800">{{ erro }}</p>
    <VistoriaLaudoImpressao
      v-else-if="v"
      :imobiliaria="tenant?.name ?? ''"
      :tipo="v.tipo"
      :endereco="v.imovel.endereco"
      :locacao-id="v.locacaoId"
      :laudo="v.laudo"
      :fotos="fotos"
      :estado="v.estado"
      :publicada-em="v.publicadaEm"
      :desfecho="v.desfecho"
      :integridade="v.integridade"
      :adendos="linhasDosAdendos(v.original, v.adendos)"
    />
  </main>
</template>
