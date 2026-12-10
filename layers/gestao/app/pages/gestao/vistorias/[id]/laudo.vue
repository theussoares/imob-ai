<script setup lang="ts">
import type { FotoDoLaudo } from '~/components/VistoriaLaudoImpressao.vue'
import { desfechoDe, integridadeDoLaudo } from '../../../../../domain/vistoria-estados'
import { laudoVigente, type LaudoVigente } from '../../../../../domain/vistoria-laudo'
import { linhasDosAdendos } from '../../../../../domain/vistoria-modelo'
import { ehVistoriaDaGestao, type VistoriaDaSessao } from '../../../../../domain/vistoria-respostas'

// Sem o layout do gestão: menu e cabeçalho sairiam no PDF. A barra de cima some na impressão (`print:hidden`).
definePageMeta({ layout: false, middleware: 'gestao' })

const route = useRoute()
const store = useGestaoStore()
const tenant = useTenant()
const id = computed(() => String(route.params.id))

const vistoria = ref<VistoriaDaSessao | null>(null)
const vigente = ref<LaudoVigente | null>(null)
const fotos = ref<FotoDoLaudo[]>([])
const erro = ref('')
const carregandoFotos = ref(true)

useHead({ title: 'Laudo de vistoria · Gestão' })

const gestao = computed(() => (vistoria.value && ehVistoriaDaGestao(vistoria.value) ? vistoria.value : null))
// A mesma regra da Área do Cliente (`desfechoDe` do domínio): decurso datado pelo prazo, aceite pelo evento.
const adendos = computed(() => (gestao.value ? linhasDosAdendos(gestao.value.laudo, gestao.value.adendos) : []))
const desfecho = computed(() => (gestao.value ? desfechoDe(gestao.value, gestao.value.eventos, new Date()) : null))
const integridade = computed(() => (gestao.value ? integridadeDoLaudo(gestao.value.eventos) : null))

onMounted(async () => {
  // A fatia `base` é a que o layout do gestão carrega para todo perfil; sem layout, a página carrega por conta
  // própria. No demo é dela que o mock tira o endereço e o estado da locação (sem ela o laudo sai sem endereço).
  await store.carregar(false, ['base'])
  if (!(await store.vistoriasLigadas())) return void (erro.value = 'O módulo de vistorias não está ativo para esta imobiliária.')
  const r = await store.vistorias.obter(id.value)
  if (!r.ok) return void (erro.value = r.erro)
  vistoria.value = r.vistoria
  // Com os adendos aplicados e marcados: o PDF é o laudo vigente, não o original. O vistoriador não recebe
  // adendos (só existem depois da publicação, quando a vistoria já não é dele).
  vigente.value = laudoVigente(r.vistoria.laudo, ehVistoriaDaGestao(r.vistoria) ? r.vistoria.adendos : [])

  const m = await store.vistorias.midias(id.value)
  if (m.ok) {
    const confirmadas = m.midias.filter((x) => x.confirmada && x.alvoTipo === 'item')
    // Uma URL assinada por foto, em paralelo. Vídeo não entra no papel: a URL seria pedida à toa.
    fotos.value = await Promise.all(
      confirmadas.map(async (x) => {
        const u = x.tipo === 'foto' ? await store.vistorias.urlMidia(id.value, x.id) : null
        return { id: x.id, alvoId: x.alvoId, tipo: x.tipo, url: u?.ok ? u.url : null, capturadaEm: x.capturadaEm, sha256: x.sha256 }
      }),
    )
  }
  carregandoFotos.value = false
})

const imprimir = () => window.print()
</script>

<template>
  <main class="min-h-dvh bg-neutral-200 py-6 print:bg-white print:py-0">
    <div class="mx-auto mb-4 flex max-w-[800px] flex-wrap items-center justify-between gap-2 px-4 print:hidden">
      <NuxtLink :to="`/gestao/vistorias/${id}`" class="font-semibold text-neutral-900 underline">← Voltar à vistoria</NuxtLink>
      <button
        type="button"
        class="min-h-11 cursor-pointer rounded-[10px] bg-neutral-900 px-4 font-bold text-white hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
        :disabled="!vigente || carregandoFotos"
        data-testid="laudo-imprimir"
        @click="imprimir"
      >
        {{ carregandoFotos && vigente ? 'Carregando fotos…' : 'Imprimir ou salvar em PDF' }}
      </button>
      <p v-if="vistoria && !gestao?.publicadaEm" class="m-0 w-full text-[14px] text-neutral-800" data-testid="laudo-rascunho">
        Esta vistoria ainda não foi publicada: o laudo pode mudar até a publicação.
      </p>
    </div>

    <p v-if="erro" role="alert" class="mx-auto max-w-[800px] rounded-lg bg-white px-4 py-3 font-bold text-red-800">{{ erro }}</p>
    <VistoriaLaudoImpressao
      v-else-if="vistoria && vigente"
      :imobiliaria="tenant?.name ?? ''"
      :tipo="vistoria.tipo"
      :endereco="vistoria.imovel.endereco"
      :locacao-id="vistoria.locacaoId"
      :laudo="vigente"
      :fotos="fotos"
      :estado="vistoria.estado"
      :publicada-em="gestao?.publicadaEm ?? null"
      :desfecho="desfecho"
      :integridade="integridade"
      :adendos="adendos"
    />
    <p v-else class="mx-auto max-w-[800px] px-4 text-neutral-800" aria-busy="true">Carregando o laudo…</p>
  </main>
</template>
