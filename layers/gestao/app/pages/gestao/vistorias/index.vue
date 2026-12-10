<script setup lang="ts">
import { rotuloQuando } from '../../../../domain/fuso'
import type { EstadoVistoria } from '../../../../domain/types'
import { ROTULO_ESTADO_VISTORIA, ROTULO_TIPO_VISTORIA, type OcorrenciaDaGestao, type ResumoVistoria } from '../../../../domain/vistoria-respostas'
import { blocosDaLista, proximoPasso, type BlocoDaLista } from '../../../../domain/vistoria-tela'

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
/** Ids guardados neste aparelho: o `localStorage` não é reativo, então a página lê quando carrega e entrega o boolean ao cartão. */
const idsNoAparelho = ref<Set<string>>(new Set())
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
  idsNoAparelho.value = new Set(campo.vistorias().map((x) => x.id))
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

// Contagem por estado sobre a lista inteira (o servidor devolve até 200, o volume de uma imobiliária pequena).
const contagens = computed(() => {
  const c = new Map<string, number>()
  for (const v of lista.value) c.set(v.estado, (c.get(v.estado) ?? 0) + 1)
  return c
})
// Dois grupos no filtro: o que ainda corre e o que já terminou. Estado sem vistoria some, a não ser o filtrado
// agora (a URL pode trazê-lo): sumir com a opção marcada deixaria a folha sem nenhum radio marcado.
const GRUPOS: { titulo: string; estados: EstadoVistoria[] }[] = [
  { titulo: 'Em andamento', estados: ['rascunho', 'devolvida', 'em_revisao', 'publicada', 'contestada'] },
  { titulo: 'Encerradas', estados: ['aceita', 'aprovada_por_decurso', 'substituida'] },
]
const grupos = computed(() =>
  GRUPOS.map((g) => ({
    titulo: g.titulo,
    opcoes: g.estados.filter((e) => contagens.value.get(e) || e === estado.value).map((e) => ({ estado: e, rotulo: ROTULO_ESTADO_VISTORIA[e], total: contagens.value.get(e) ?? 0 })),
  })).filter((g) => g.opcoes.length),
)
const visiveis = computed(() => (estado.value ? lista.value.filter((v) => v.estado === estado.value) : lista.value))
const rotuloFiltro = computed(() => (estado.value ? ROTULO_ESTADO_VISTORIA[estado.value] : 'Todas'))
const filtroAberto = ref(false)

// «Gere» = quem não é vistoriador. O servidor já recorta a lista do vistoriador; aqui só decide quais blocos
// fazem sentido para o perfil (ninguém «responde» nem «revisa» sem gerir).
const gere = computed(() => !vistoriador.value)
const blocos = computed(() => blocosDaLista(visiveis.value, gere.value))
const BLOCOS: { chave: BlocoDaLista; titulo: string }[] = [
  { chave: 'campo', titulo: 'Com você no campo' },
  { chave: 'responder', titulo: 'Responder ao inquilino' },
  { chave: 'revisar', titulo: 'Para revisar' },
  { chave: 'outras', titulo: 'Outras' },
]
const blocosComItens = computed(() => BLOCOS.filter((b) => blocos.value[b.chave].length))
// O amarelo é de um cartão só, escolhido aqui onde os blocos estão lado a lado: primeiro do campo; sem campo, o
// primeiro a responder; senão nenhum. «Revisar» nunca é amarelo: não bloqueia ninguém na rua.
const principalId = computed(() => blocos.value.campo[0]?.id ?? blocos.value.responder[0]?.id ?? null)
const blocoDe = computed(() => {
  const m = new Map<string, BlocoDaLista>()
  for (const b of BLOCOS) for (const v of blocos.value[b.chave]) m.set(v.id, b.chave)
  return m
})
const passoDe = (v: ResumoVistoria) => proximoPasso(v, blocoDe.value.get(v.id) ?? 'outras')
const destinoDe = (v: ResumoVistoria) => (passoDe(v)?.destino === 'campo' ? `/gestao/vistorias/${v.id}/campo` : `/gestao/vistorias/${v.id}`)

const podeCriar = computed(() => !vistoriador.value && !!store.caps()?.vistorias)

// «Problemas não vistos»: o relato do inquilino (a goteira) mora aqui, e não numa tela própria, porque quem
// cuida dele é quem cuida das vistorias. O vistoriador não vê: o servidor responde 403, e a tela nem pergunta.
const problemas = ref<OcorrenciaDaGestao[]>([])
const erroProblemas = ref('')
async function carregarProblemas() {
  erroProblemas.value = ''
  if (!podeCriar.value) return
  const r = await store.vistorias.ocorrencias({ naoVistas: true })
  if (r.ok) problemas.value = r.ocorrencias
  else erroProblemas.value = r.erro
}
// Visto sai da fila na hora: a fila é dos não vistos, e manter o cartão com «Visto» confundiria a contagem.
const tirarDaFila = (o: OcorrenciaDaGestao) => (problemas.value = problemas.value.filter((x) => x.id !== o.id))
// A tela de locação aponta para `/gestao/vistorias#problemas`: com a linha recolhida, a âncora levaria a lugar nenhum.
const verProblemas = ref(false)
onMounted(() => {
  if (route.hash === '#problemas') verProblemas.value = true
})
const abrirCriada = (id: string) => navigateTo(`/gestao/vistorias/${id}`)

const th = 'px-3 py-2 text-left text-[13px] font-bold text-[var(--ink-soft)]'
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
      <!-- Os dois botões são contornados: o amarelo da tela é do cartão que o usuário deve abrir agora. -->
      <div class="flex flex-wrap gap-2">
        <button
          v-if="ligado && !campo.semRede.value"
          type="button"
          class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] hover:bg-[var(--surface)] disabled:cursor-wait disabled:opacity-60"
          :disabled="carregando"
          data-testid="vistorias-atualizar"
          @click="carregar"
        >
          {{ carregando ? 'Atualizando…' : 'Atualizar' }}
        </button>
        <button
          v-if="podeCriar && ligado"
          type="button"
          class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] hover:bg-[var(--surface)]"
          data-testid="nova-vistoria"
          @click="modal?.abrir()"
        >
          + Nova vistoria
        </button>
      </div>
    </header>

    <template v-if="campo.semRede.value">
      <p role="status" class="m-0 rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-3 py-2.5 text-[14px]" data-testid="vistorias-no-aparelho">
        Sem conexão — mostrando só as vistorias guardadas neste aparelho. Quando o sinal voltar, a lista completa volta sozinha.
      </p>
      <p v-if="!noAparelho.length" class="m-0 text-[var(--ink-soft)]">Nenhuma. Abra a vistoria com sinal antes de ir ao imóvel.</p>
      <ul v-else class="m-0 [display:grid] list-none gap-2 p-0">
        <li v-for="v in noAparelho" :key="v.id" class="flex items-center justify-between gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-3.5">
          <span class="font-bold [overflow-wrap:anywhere]">{{ v.rotulo }}</span>
          <NuxtLink
            :to="`/gestao/vistorias/${v.id}/campo`"
            class="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)]"
            data-testid="vistorias-abrir-aparelho"
            >Abrir</NuxtLink
          >
        </li>
      </ul>
    </template>

    <p v-else-if="ligado === false" class="m-0 rounded-[14px] border border-dashed border-[var(--line-2)] bg-[var(--paper)] p-5 text-[var(--ink-soft)]" data-testid="vistorias-desligado">
      O módulo de vistorias não está ativo para esta imobiliária. Fale com o suporte para ativar.
    </p>

    <template v-else>
      <div v-if="!carregando && !erro && lista.length" class="flex items-center justify-between gap-3">
        <button
          type="button"
          class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] hover:bg-[var(--surface)]"
          data-testid="vistorias-filtrar"
          @click="filtroAberto = true"
        >
          Filtrar
          <span class="font-semibold text-[var(--ink-soft)]">· {{ rotuloFiltro }}</span>
        </button>
      </div>

      <div v-if="carregando" class="[display:grid] gap-2" aria-busy="true">
        <GestaoSkeletonCard v-for="n in 3" :key="n" />
      </div>
      <p v-else-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]">
        {{ erro }}
        <button type="button" class="ml-2 inline-flex min-h-11 cursor-pointer items-center underline" @click="carregar">Tentar de novo</button>
      </p>
      <p v-else-if="!visiveis.length" class="m-0 rounded-[14px] border border-dashed border-[var(--line-2)] bg-[var(--paper)] p-5 text-[var(--ink-soft)]" data-testid="vistorias-vazio">
        {{ lista.length ? 'Nenhuma vistoria neste estado.' : vistoriador ? 'Nenhuma vistoria atribuída a você.' : 'Nenhuma vistoria ainda.' }}
      </p>

      <template v-else>
        <!-- Celular: blocos empilhados na ordem do que fazer. Desktop: os três blocos de ação lado a lado e «Outras»
             some daqui, porque a tabela de baixo já lista tudo; mostrar nos dois repetiria cada vistoria. -->
        <div class="[display:grid] gap-5 lg:grid-cols-[repeat(auto-fit,minmax(18rem,1fr))] lg:items-start" data-testid="vistorias-blocos">
          <section v-for="b in blocosComItens" :key="b.chave" class="[display:grid] content-start gap-2" :class="b.chave === 'outras' && 'lg:hidden'" :aria-labelledby="`bloco-${b.chave}`">
            <h2 :id="`bloco-${b.chave}`" class="m-0 flex items-center gap-2.5 text-[18px] leading-tight font-bold">
              <span aria-hidden="true" class="inline-block size-2 shrink-0 bg-[var(--gestao-amarelo)]" />
              {{ b.titulo }} · {{ blocos[b.chave].length }}
            </h2>
            <GestaoVistoriaCartao v-for="v in blocos[b.chave]" :key="v.id" :vistoria="v" :bloco="b.chave" :principal="v.id === principalId" :no-aparelho="idsNoAparelho.has(v.id)" />
          </section>
        </div>

        <div class="hidden overflow-x-auto rounded-[14px] border border-[var(--line)] bg-[var(--paper)] lg:block">
          <table class="w-full border-collapse" data-testid="vistorias-tabela">
            <caption class="sr-only">Vistorias, da mais recente à mais antiga</caption>
            <thead>
              <tr>
                <th :class="th">Imóvel</th>
                <th :class="th">Tipo</th>
                <th :class="th">Estado</th>
                <th v-if="!vistoriador" :class="th">Vistoriador</th>
                <th v-if="!vistoriador" :class="th">Prazo do inquilino</th>
                <th :class="th">Próximo passo</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="v in visiveis" :key="v.id" class="border-t border-[var(--line)]" data-testid="vistorias-linha">
                <td :class="td">
                  <NuxtLink :to="`/gestao/vistorias/${v.id}`" class="font-bold text-[var(--brand)]">{{ v.imovel.endereco }}</NuxtLink>
                  <div class="text-[13px] text-[var(--ink-soft)]">{{ v.locacaoId }}</div>
                </td>
                <td :class="td">{{ ROTULO_TIPO_VISTORIA[v.tipo] }}</td>
                <td :class="td"><GestaoVistoriaEstado :estado="v.estado" /></td>
                <td v-if="!vistoriador" :class="td">{{ v.vistoriadorNome ?? '—' }}</td>
                <td v-if="!vistoriador" :class="td" class="whitespace-nowrap">{{ v.prazoAte ? rotuloQuando(v.prazoAte) : '—' }}</td>
                <td :class="td">
                  <NuxtLink
                    v-if="passoDe(v)"
                    :to="destinoDe(v)"
                    class="inline-flex min-h-9 items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-3 font-bold whitespace-nowrap text-[var(--ink)] hover:bg-[var(--surface)]"
                    data-testid="vistorias-proximo-passo"
                    >{{ passoDe(v)!.rotulo }}</NuxtLink
                  >
                  <span v-else aria-label="Sem ação">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <!-- Linha discreta: o relato do inquilino não compete com as vistorias pelo topo da tela. O id fica na linha
           (e não só na seção aberta) para a âncora da locação sempre achar o destino. -->
      <div v-if="problemas.length || erroProblemas" id="problemas" class="[display:grid] gap-2" data-testid="problemas-nao-vistos">
        <!-- Falha ao carregar fica na própria linha: dentro da seção recolhida o alerta nunca seria visto e a linha diria «0 problemas». -->
        <p v-if="erroProblemas" role="alert" class="m-0 rounded-xl border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3.5 py-2.5 font-bold text-[var(--danger)]">
          Não foi possível carregar os problemas relatados. Use «Atualizar» para tentar de novo.
        </p>
        <div v-else class="flex items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3.5 py-1">
          <span class="text-[14px] text-[var(--ink-soft)]">{{ problemas.length }} {{ problemas.length === 1 ? 'problema relatado' : 'problemas relatados' }}</span>
          <button
            type="button"
            class="inline-flex min-h-11 cursor-pointer items-center px-1 font-bold text-[var(--ink)] underline"
            :aria-expanded="verProblemas"
            :aria-controls="verProblemas ? 'problemas-lista' : undefined"
            @click="verProblemas = !verProblemas"
          >
            {{ verProblemas ? 'Recolher' : 'Ver' }}
          </button>
        </div>
        <section v-if="verProblemas && !erroProblemas" id="problemas-lista" class="[display:grid] gap-2 rounded-[14px] border border-[var(--gestao-amarelo)] bg-[var(--paper)] p-4" aria-labelledby="problemas-titulo">
          <h2 id="problemas-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Problemas não vistos ({{ problemas.length }})</h2>
          <p class="m-0 text-[var(--ink-soft)]">Relatados pelo inquilino na Área do Cliente. Ele é avisado só pelo canal de sempre: marque como visto depois de falar com ele.</p>
          <GestaoOcorrenciaCard v-for="o in problemas" :key="o.id" :ocorrencia="o" pode-marcar com-imovel @vista="tirarDaFila" />
        </section>
      </div>
    </template>

    <GestaoFolha :aberta="filtroAberto" titulo="Filtrar vistorias" @fechar="filtroAberto = false">
      <div class="[display:grid] gap-3">
        <label class="relative flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--line-controle)] px-3.5 font-semibold has-[:checked]:border-[var(--ink)] has-[:checked]:bg-[var(--ink)] has-[:checked]:text-[var(--paper)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2">
          <input type="radio" name="vistorias-estado" value="" class="sr-only" :checked="estado === ''" @change="mudarEstado('')" />
          <span v-if="estado === ''" aria-hidden="true">✓</span>
          Todas
          <span class="ml-auto font-semibold" aria-hidden="true">{{ lista.length }}</span>
          <span class="sr-only">, {{ lista.length }}</span>
        </label>
        <fieldset v-for="g in grupos" :key="g.titulo" class="m-0 [display:grid] min-w-0 gap-1 border-0 p-0">
          <legend class="mb-1 p-0 text-[13px] font-bold tracking-wide text-[var(--ink-soft)] uppercase">{{ g.titulo }}</legend>
          <label
            v-for="o in g.opcoes"
            :key="o.estado"
            class="relative flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--line-controle)] px-3.5 font-semibold has-[:checked]:border-[var(--ink)] has-[:checked]:bg-[var(--ink)] has-[:checked]:text-[var(--paper)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
          >
            <input type="radio" name="vistorias-estado" :value="o.estado" class="sr-only" :checked="estado === o.estado" :data-testid="`vistorias-aba-${o.estado}`" @change="mudarEstado(o.estado)" />
            <span v-if="estado === o.estado" aria-hidden="true">✓</span>
            {{ o.rotulo }}
            <span class="ml-auto font-semibold" aria-hidden="true">{{ o.total }}</span>
            <span class="sr-only">, {{ o.total }}</span>
          </label>
        </fieldset>
        <p role="status" class="m-0 text-[14px] text-[var(--ink-soft)]">Mostrando {{ visiveis.length }} de {{ lista.length }}</p>
      </div>
      <template #acoes>
        <button type="button" class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-5 font-bold text-[var(--ink)]" @click="filtroAberto = false">Fechar</button>
      </template>
    </GestaoFolha>

    <GestaoVistoriaNovaModal v-if="podeCriar" ref="modal" @criada="abrirCriada" />
  </section>
</template>
