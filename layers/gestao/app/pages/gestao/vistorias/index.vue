<script setup lang="ts">
import { rotuloQuando } from '../../../../domain/fuso'
import type { EstadoVistoria } from '../../../../domain/types'
import { ROTULO_ESTADO_VISTORIA, ROTULO_TIPO_VISTORIA, type OcorrenciaDaGestao, type ResumoVistoria } from '../../../../domain/vistoria-respostas'

// Fila da gestão (todas no escopo) ou «Minhas vistorias» do vistoriador: o recorte é do servidor.
//
// Sem `store.carregar(...)` de fatia nenhuma além da `base` do layout: o vistoriador recebe 403 em
// `locacoes` e `imoveis`, e a lista dele quebraria. Tudo que a tela mostra vem do próprio resumo.
definePageMeta({ layout: 'gestao', middleware: 'gestao' })

const store = useGestaoStore()
const { sessao } = useGestaoSessao()
const campo = useCampoOffline()
/** Sem rede (sessão vinda da marca do aparelho): a lista é a das vistorias que este aparelho abriu com sinal. */
const noAparelho = ref<{ id: string; rotulo: string }[]>([])
const vistoriador = computed(() => sessao.value?.perfil === 'vistoriador')
useHead({ title: () => (vistoriador.value ? 'Minhas vistorias · Gestão' : 'Vistorias · Gestão') })

const ligado = ref<boolean | null>(null)
const lista = ref<ResumoVistoria[]>([])
const erro = ref('')
const carregando = ref(true)
const modal = ref<{ abrir: () => void } | null>(null)

const route = useRoute()
const ORDEM: EstadoVistoria[] = ['rascunho', 'devolvida', 'em_revisao', 'publicada', 'contestada', 'aceita', 'aprovada_por_decurso', 'substituida']
// O filtro vive na URL, como nas outras listas: voltar do detalhe mantém a aba.
const estado = computed<EstadoVistoria | ''>(() => (ORDEM.includes(route.query.estado as EstadoVistoria) ? (route.query.estado as EstadoVistoria) : ''))
const mudarEstado = (e: string) => navigateTo({ query: { ...route.query, estado: e || undefined } }, { replace: true })

async function carregar() {
  carregando.value = true
  erro.value = ''
  try {
    if (campo.semRede.value) return void (noAparelho.value = campo.vistorias())
    ligado.value = await store.vistoriasLigadas()
    if (!ligado.value) return
    const [r] = await Promise.all([store.vistorias.listar(), carregarProblemas()])
    if (r.ok) lista.value = r.vistorias
    else erro.value = r.erro
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)
// A rede voltou com a lista aberta: refaz a sessão pelo cookie e troca a lista do aparelho pela do servidor.
async function aoVoltarRede() {
  if (campo.semRede.value && (await campo.reconectar()) === 'ok') await carregar()
}
// O app instalado não tem botão de recarregar, e no iPhone nem puxar para baixo recarrega: sem isto, a lista
// ficava a do momento em que a tela abriu (a vistoria atribuída depois não aparecia até fechar o app). Volta ao
// primeiro plano recarrega; o botão «Atualizar» cobre quem ficou com a tela aberta.
function aoVoltarAoApp() {
  if (document.visibilityState === 'visible' && navigator.onLine && !carregando.value) void carregar()
}
onMounted(() => {
  window.addEventListener('online', aoVoltarRede)
  document.addEventListener('visibilitychange', aoVoltarAoApp)
})
onBeforeUnmount(() => {
  window.removeEventListener('online', aoVoltarRede)
  document.removeEventListener('visibilitychange', aoVoltarAoApp)
})

// Contagem por aba sobre a lista inteira (o servidor devolve até 200, o volume de uma imobiliária pequena).
const contagens = computed(() => {
  const c = new Map<string, number>()
  for (const v of lista.value) c.set(v.estado, (c.get(v.estado) ?? 0) + 1)
  return c
})
const abas = computed(() => [
  { estado: '', rotulo: 'Todas', total: lista.value.length },
  ...ORDEM.filter((e) => contagens.value.get(e) || e === estado.value).map((e) => ({ estado: e, rotulo: ROTULO_ESTADO_VISTORIA[e], total: contagens.value.get(e) ?? 0 })),
])
const visiveis = computed(() => (estado.value ? lista.value.filter((v) => v.estado === estado.value) : lista.value))

const podeCriar = computed(() => !vistoriador.value && !!store.caps()?.vistorias)

// «Problemas não vistos»: o relato do inquilino (a goteira) mora aqui, e não numa tela própria, porque quem
// cuida dele é quem cuida das vistorias. O vistoriador não vê: o servidor responde 403, e a tela nem pergunta.
const problemas = ref<OcorrenciaDaGestao[]>([])
const erroProblemas = ref('')
async function carregarProblemas() {
  if (!podeCriar.value) return
  const r = await store.vistorias.ocorrencias({ naoVistas: true })
  if (r.ok) problemas.value = r.ocorrencias
  else erroProblemas.value = r.erro
}
// Visto sai da fila na hora: a fila é dos não vistos, e manter o cartão com «Visto» confundiria a contagem.
const tirarDaFila = (o: OcorrenciaDaGestao) => (problemas.value = problemas.value.filter((x) => x.id !== o.id))
const abrirCriada = (id: string) => navigateTo(`/gestao/vistorias/${id}`)

const th = 'px-3 py-2 text-left text-[length:var(--fs-caption)] font-bold text-[var(--ink-soft)]'
const td = 'px-3 py-2 align-top text-[length:var(--fs-ui)]'
</script>

<template>
  <section class="[display:grid] gap-4">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">{{ vistoriador ? 'Minhas vistorias' : 'Vistorias' }}</h1>
        <p class="mt-1 text-[var(--ink-soft)]">
          {{ vistoriador ? 'As vistorias atribuídas a você.' : 'Do rascunho do vistoriador à ciência do inquilino.' }}
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          v-if="ligado && !campo.semRede.value"
          type="button"
          class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] hover:bg-[var(--brand-ghost)] disabled:cursor-wait disabled:opacity-60"
          :disabled="carregando"
          data-testid="vistorias-atualizar"
          @click="carregar"
        >
          {{ carregando ? 'Atualizando…' : 'Atualizar' }}
        </button>
        <button
          v-if="podeCriar && ligado"
          type="button"
          class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90"
          data-testid="nova-vistoria"
          @click="modal?.abrir()"
        >
          + Nova vistoria
        </button>
      </div>
    </header>

    <section v-if="campo.semRede.value" class="[display:grid] gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" data-testid="vistorias-no-aparelho">
      <h2 class="m-0 text-[length:var(--fs-title-sm)] font-bold">Sem conexão: vistorias guardadas neste aparelho</h2>
      <p v-if="!noAparelho.length" class="m-0 text-[var(--ink-soft)]">Nenhuma. Abra a vistoria com sinal antes de ir ao imóvel.</p>
      <ul v-else class="m-0 [display:grid] list-none gap-1 p-0">
        <li v-for="v in noAparelho" :key="v.id">
          <NuxtLink :to="`/gestao/vistorias/${v.id}/campo`" class="font-bold text-[var(--brand)]">{{ v.rotulo }}</NuxtLink>
        </li>
      </ul>
    </section>

    <p v-else-if="ligado === false" class="m-0 rounded-[14px] border border-dashed border-[var(--line-2)] bg-[var(--paper)] p-5 text-[var(--ink-soft)]" data-testid="vistorias-desligado">
      O módulo de vistorias não está ativo para esta imobiliária. Fale com o suporte para ativar.
    </p>

    <template v-else>
      <section v-if="problemas.length || erroProblemas" id="problemas" class="[display:grid] gap-2 rounded-[14px] border border-[var(--gestao-amarelo)] bg-[var(--paper)] p-4" aria-labelledby="problemas-titulo" data-testid="problemas-nao-vistos">
        <h2 id="problemas-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Problemas não vistos ({{ problemas.length }})</h2>
        <p class="m-0 text-[var(--ink-soft)]">Relatados pelo inquilino na Área do Cliente. Ele é avisado só pelo canal de sempre: marque como visto depois de falar com ele.</p>
        <p v-if="erroProblemas" role="alert" class="m-0 font-bold text-[var(--danger)]">{{ erroProblemas }}</p>
        <GestaoOcorrenciaCard v-for="o in problemas" :key="o.id" :ocorrencia="o" pode-marcar com-imovel @vista="tirarDaFila" />
      </section>

      <div role="tablist" aria-label="Filtrar por estado" class="flex gap-1 overflow-x-auto border-b border-[var(--line)]" data-testid="vistorias-abas">
        <button
          v-for="a in abas"
          :key="a.estado || 'todas'"
          type="button"
          role="tab"
          :aria-selected="estado === a.estado"
          class="-mb-px inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 border-b-[3px] px-4 font-semibold whitespace-nowrap"
          :class="estado === a.estado ? 'border-[var(--brand)] text-[var(--ink)]' : 'border-transparent text-[var(--ink-soft)] hover:text-[var(--ink)]'"
          :data-testid="`vistorias-aba-${a.estado || 'todas'}`"
          @click="mudarEstado(a.estado)"
        >
          {{ a.rotulo }}
          <span class="rounded-full bg-[var(--surface)] px-2 text-[length:var(--fs-label)] font-bold text-[var(--ink)]">{{ a.total }}</span>
        </button>
      </div>

      <div v-if="carregando" class="[display:grid] gap-2" aria-busy="true">
        <GestaoSkeletonCard v-for="n in 3" :key="n" />
      </div>
      <p v-else-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]">
        {{ erro }}
        <button type="button" class="ml-2 cursor-pointer underline" @click="carregar">Tentar de novo</button>
      </p>
      <p v-else-if="!visiveis.length" class="m-0 rounded-[14px] border border-dashed border-[var(--line-2)] bg-[var(--paper)] p-5 text-[var(--ink-soft)]" data-testid="vistorias-vazio">
        {{ lista.length ? 'Nenhuma vistoria neste estado.' : vistoriador ? 'Nenhuma vistoria atribuída a você.' : 'Nenhuma vistoria ainda.' }}
      </p>

      <div v-else class="overflow-x-auto rounded-[14px] border border-[var(--line)] bg-[var(--paper)]">
        <table class="w-full border-collapse" data-testid="vistorias-tabela">
          <caption class="sr-only">Vistorias, da mais recente à mais antiga</caption>
          <thead>
            <tr>
              <th :class="th">Imóvel</th>
              <th :class="th">Tipo</th>
              <th :class="th">Estado</th>
              <th v-if="!vistoriador" :class="th">Vistoriador</th>
              <th v-if="!vistoriador" :class="th">Prazo do inquilino</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="v in visiveis" :key="v.id" class="border-t border-[var(--line)]" data-testid="vistorias-linha">
              <td :class="td">
                <NuxtLink :to="`/gestao/vistorias/${v.id}`" class="font-bold text-[var(--brand)]">{{ v.imovel.endereco }}</NuxtLink>
                <div class="text-[length:var(--fs-caption)] text-[var(--ink-soft)]">{{ v.locacaoId }}</div>
                <NuxtLink
                  v-if="v.podeEditar"
                  :to="`/gestao/vistorias/${v.id}/campo`"
                  class="mt-1 inline-flex font-semibold text-[var(--brand)]"
                  data-testid="vistorias-abrir-campo"
                  >Abrir no campo</NuxtLink
                >
              </td>
              <td :class="td">{{ ROTULO_TIPO_VISTORIA[v.tipo] }}</td>
              <td :class="td"><GestaoVistoriaEstado :estado="v.estado" /></td>
              <td v-if="!vistoriador" :class="td">{{ v.vistoriadorNome ?? '—' }}</td>
              <td v-if="!vistoriador" :class="td" class="whitespace-nowrap">{{ v.prazoAte ? rotuloQuando(v.prazoAte) : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <GestaoVistoriaNovaModal v-if="podeCriar" ref="modal" @criada="abrirCriada" />
  </section>
</template>
