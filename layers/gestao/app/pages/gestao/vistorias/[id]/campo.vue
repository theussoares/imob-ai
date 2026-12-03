<script setup lang="ts">
import type { MotivoRetencao, Retido } from '../../../../../domain/fila-vistoria'
import type { LaudoVistoria } from '../../../../../domain/types'
import { diferencasLaudo, numeracao } from '../../../../../domain/vistoria-modelo'
import { ehVistoriaDaGestao, ROTULO_TIPO_VISTORIA, type AcaoNaTela, type VistoriaDaSessao } from '../../../../../domain/vistoria-respostas'

// Tela do vistoriador no imóvel. A diferença para o detalhe (`index.vue`): aqui nada fala com o servidor
// direto. O laudo e as fotos gravam no aparelho (`useFilaVistoria`) e sobem quando há sinal, e a tela abre
// sem rede a partir da última cópia guardada (`useCampoOffline`). O detalhe continua sendo a tela de revisão.
definePageMeta({ layout: 'gestao', middleware: 'gestao' })

const route = useRoute()
const id = computed(() => String(route.params.id))
const store = useGestaoStore()
const toast = useToast()
const fila = useFilaVistoria()
const campo = useCampoOffline()
const { sair } = useGestaoSessao()

const vistoria = ref<VistoriaDaSessao | null>(null)
const laudo = ref<LaudoVistoria>({ ambientes: [] })
const erro = ref('')
/** A tela mostra a cópia do aparelho (sem rede, ou o servidor não respondeu). Finalizar exige o servidor. */
const daCopia = ref(false)
const ocupado = ref(false)
/** O servidor recusou a sessão ao voltar a rede: a fila espera no aparelho até a pessoa entrar de novo. */
const precisaEntrar = ref(false)
/**
 * Janela própria (app instalado). No iPhone o app da tela de início e o Safari têm armazenamentos separados
 * (spike da Task 12): fotos tiradas no Safari ficariam numa fila que o app não enxerga, e um link de
 * WhatsApp ou e-mail abre no Safari. Começa `true` para não piscar o aviso antes do `onMounted`.
 */
const instalado = ref(true)
const midiasLocais = ref<{ alvoId: string }[]>([])
const midiasServidor = ref<{ alvoId: string; confirmada: boolean }[]>([])
const diferencas = ref<string[] | null>(null)

useHead({ title: () => (vistoria.value ? `Campo · ${ROTULO_TIPO_VISTORIA[vistoria.value.tipo]} · Gestão` : 'Campo · Gestão') })

const motivoDevolucao = computed(() => (vistoria.value && !ehVistoriaDaGestao(vistoria.value) ? vistoria.value.motivoDevolucao : undefined))
const pend = computed(() => fila.pendentes(id.value))
const aguardando = computed(() => pend.value.midias + (pend.value.laudo ? 1 : 0))
const retidos = computed(() => fila.retidos(id.value))
const conflito = computed(() => retidos.value.find((r) => r.item.tipo === 'laudo' && r.motivo === 'conflito') ?? null)
const recusados = computed(() => retidos.value.filter((r) => r !== conflito.value))
const podeFinalizar = computed(() => fila.podeFinalizar(id.value))

/** No demo a captura segue liberada fora do app, para dar para experimentar no computador; o aviso aparece igual. */
const capturaBloqueada = computed(() => !vistoria.value?.podeEditar || (store.http && !instalado.value) || fila.disponivel.value === false || !!conflito.value)

const numeros = computed(() => numeracao(laudo.value))
const itensDoLaudo = computed(() =>
  laudo.value.ambientes.flatMap((a) => a.itens.map((i) => ({ id: i.id, rotulo: `${numeros.value.get(i.id)} ${a.nome} · ${i.nome}` }))),
)
/** O que o servidor já confirmou mais o que ainda está no aparelho: o vistoriador vê a foto que acabou de tirar. */
const contagem = computed(() => {
  const c: Record<string, number> = {}
  for (const m of [...midiasServidor.value.filter((x) => x.confirmada), ...midiasLocais.value]) c[m.alvoId] = (c[m.alvoId] ?? 0) + 1
  return c
})

async function atualizarMidiasLocais() {
  midiasLocais.value = await fila.midiasNoAparelho(id.value)
}
watch(aguardando, () => void atualizarMidiasLocais())

async function carregar() {
  erro.value = ''
  const local = await fila.rascunho(id.value)
  const r = campo.semRede.value ? null : await store.vistorias.obter(id.value)
  if (r?.ok) {
    vistoria.value = r.vistoria
    // Edição do aparelho que ainda não subiu (ou presa num conflito) é a que a tela mostra.
    laudo.value = local && (pend.value.laudo || conflito.value) ? local.laudo : r.vistoria.laudo
    daCopia.value = false
    await fila.guardarCopia(r.vistoria)
    campo.lembrar({ id: r.vistoria.id, rotulo: `${ROTULO_TIPO_VISTORIA[r.vistoria.tipo]} · ${r.vistoria.imovel.endereco}` })
    const m = await store.vistorias.midias(id.value)
    if (m.ok) midiasServidor.value = m.midias
  } else if (local?.vistoria) {
    vistoria.value = local.vistoria
    laudo.value = local.laudo
    daCopia.value = true
  } else {
    erro.value = r && !r.ok && !campo.semRede.value ? r.erro : 'Esta vistoria não está guardada neste aparelho. Abra-a com sinal antes de ir ao imóvel.'
  }
  await atualizarMidiasLocais()
}

let espera: ReturnType<typeof setTimeout> | undefined
/** Grava no aparelho meio segundo depois da última tecla: a cada tecla seria um rascunho por letra. */
function atualizarLaudo(l: LaudoVistoria) {
  laudo.value = l
  clearTimeout(espera)
  espera = setTimeout(() => void gravarLaudo(), 500)
}
async function gravarLaudo() {
  clearTimeout(espera)
  espera = undefined
  if (!vistoria.value?.podeEditar) return
  try {
    await fila.salvarLaudo(id.value, laudo.value, vistoria.value.versao)
  } catch (e) {
    toast.error((e as Error)?.message || 'Não foi possível guardar o laudo no aparelho.')
  }
}
// Sair do app com a gravação no prazo perderia a última edição: o iOS congela a página sem aviso.
const gravarJa = () => espera && void gravarLaudo()

async function aoVoltarRede() {
  const r = await campo.reconectar()
  if (r === 'entrar') return void (precisaEntrar.value = true)
  if (r === 'sem-rede') return
  if (daCopia.value) await carregar()
  void fila.processar()
}
const aoMudarVisibilidade = () => (document.visibilityState === 'hidden' ? gravarJa() : void aoVoltarRede())

onMounted(async () => {
  instalado.value = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  await fila.iniciar()
  await carregar()
  window.addEventListener('online', aoVoltarRede)
  window.addEventListener('pagehide', gravarJa)
  document.addEventListener('visibilitychange', aoMudarVisibilidade)
})
onBeforeUnmount(() => {
  gravarJa()
  window.removeEventListener('online', aoVoltarRede)
  window.removeEventListener('pagehide', gravarJa)
  document.removeEventListener('visibilitychange', aoMudarVisibilidade)
})

// Avisos da fila (recusa, arquivo sumido): um toast por aviso desta vistoria.
let avisosVistos = fila.avisos.value.length
watch(
  () => fila.avisos.value.length,
  (n) => {
    for (const a of fila.avisos.value.slice(avisosVistos)) {
      if (a.vistoriaId !== id.value) continue
      toast.error(a.motivo === 'arquivo_ausente' ? 'Uma foto sumiu do aparelho antes de subir (o navegador apagou os dados).' : `Não subiu: ${MOTIVO[a.motivo]}.`)
    }
    avisosVistos = n
  },
)

// Conflito: mostra o que muda entre as duas cópias, com a do servidor relida agora.
watch(
  conflito,
  async (c) => {
    diferencas.value = null
    if (!c) return
    const r = await store.vistorias.obter(id.value)
    diferencas.value = r.ok ? diferencasLaudo(laudo.value, r.vistoria.laudo) : []
  },
  { immediate: true },
)

async function resolver(escolha: 'minha' | 'servidor') {
  if (escolha === 'servidor' && !confirm('Usar a cópia do servidor descarta as suas alterações neste aparelho. Continuar?')) return
  ocupado.value = true
  try {
    const r = await fila.resolverConflito(id.value, escolha)
    if (!r.ok) return void toast.error(r.erro)
    if (escolha === 'servidor') {
      const local = await fila.rascunho(id.value)
      if (local) laudo.value = local.laudo
    }
    toast.success(escolha === 'minha' ? 'A sua cópia vai substituir a do servidor.' : 'Usando a cópia do servidor.')
  } finally {
    ocupado.value = false
  }
}

const MOTIVO: Record<MotivoRetencao, string> = {
  sem_direito: 'a vistoria não está mais com você',
  publicada: 'a vistoria já foi publicada',
  locacao_encerrada: 'a locação foi encerrada',
  id_em_uso: 'o servidor já tem outro arquivo com este identificador',
  formato: 'o servidor recusou o formato',
  conflito: 'o laudo mudou no servidor',
}

/** Recusa definitiva não apaga (decisão da spec): o vistoriador baixa a cópia antes de descartar. */
async function baixar(r: Retido) {
  let blob: Blob
  let nome: string
  if (r.item.tipo === 'midia') {
    const midiaId = r.item.midiaId
    const m = (await fila.midiasRetidas(id.value)).find((x) => x.midiaId === midiaId)
    if (!m) return void toast.error('O arquivo não está mais no aparelho.')
    blob = new Blob([m.bytes], { type: m.mime })
    nome = `vistoria-${id.value}-${m.midiaId}.${m.mime.split('/')[1] === 'quicktime' ? 'mov' : m.mime.split('/')[1]}`
  } else {
    const local = await fila.rascunho(id.value)
    if (!local) return void toast.error('O laudo não está mais no aparelho.')
    blob = new Blob([JSON.stringify(local.laudo, null, 2)], { type: 'application/json' })
    nome = `vistoria-${id.value}-laudo.json`
  }
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: nome })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

async function descartar(r: Retido) {
  if (!confirm('Descartar apaga esta cópia do aparelho, e ela não chegou ao servidor. Baixou antes? Descartar mesmo assim?')) return
  await fila.descartarRetido(r.item.tipo === 'midia' ? { tipo: 'midia', midiaId: r.item.midiaId } : { tipo: 'laudo', vistoriaId: r.item.vistoriaId })
  await atualizarMidiasLocais()
}

async function agir(acao: Extract<AcaoNaTela, 'enviarRevisao' | 'publicar'>) {
  if (!vistoria.value || ocupado.value) return
  if (acao === 'publicar' && !confirm('Publicar envia o laudo ao inquilino e abre o prazo de ciência. Depois disso, só adendo muda o laudo. Publicar?')) return
  ocupado.value = true
  try {
    // Edição ainda no prazo da gravação: grava e espera a fila subir. Gravar sem edição reenfileiraria o
    // laudo à toa e a própria ação se travaria em «ainda há o que subir».
    if (espera) {
      await gravarLaudo()
      await fila.processar()
    }
    if (!fila.podeFinalizar(id.value)) return void toast.error('Ainda há o que subir deste aparelho.')
    // A versão da tela fica para trás a cada envio da fila: a ação vai com a que o servidor tem agora.
    const atual = await store.vistorias.obter(id.value)
    if (!atual.ok) return void toast.error(atual.erro)
    const r = await store.vistorias.agir(id.value, acao, atual.vistoria.versao)
    if (!r.ok) return void toast.error(r.erro)
    vistoria.value = r.vistoria
    laudo.value = r.vistoria.laudo
    await fila.guardarCopia(r.vistoria)
    toast.success(acao === 'publicar' ? 'Vistoria publicada.' : 'Vistoria enviada para revisão.')
  } finally {
    ocupado.value = false
  }
}

async function entrarDeNovo() {
  await sair()
  await navigateTo('/gestao/login')
}

const btn =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] hover:bg-[var(--brand-ghost)] disabled:cursor-not-allowed disabled:opacity-50'
const btnPrimario =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
const alerta = 'm-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 text-[var(--danger)]'
const nota = 'm-0 rounded-lg border border-[var(--line-2)] bg-[var(--surface)] px-3 py-2'
</script>

<template>
  <section class="[display:grid] gap-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <NuxtLink to="/gestao/vistorias" class="w-fit font-semibold text-[var(--brand)]">← Vistorias</NuxtLink>
      <NuxtLink v-if="vistoria && !campo.semRede.value" :to="`/gestao/vistorias/${vistoria.id}`" class="font-semibold text-[var(--brand)]">Ver detalhe</NuxtLink>
    </div>

    <p v-if="!instalado" role="alert" :class="alerta" data-testid="campo-fora-do-app">
      <strong>Faça a vistoria pelo ícone do app na tela de início.</strong>
      Aberta no navegador, as fotos ficam guardadas só nele, separadas do app, e podem não chegar ao escritório.
      <template v-if="store.http">A captura está bloqueada aqui.</template>
      <template v-else>No demo a captura segue liberada para você experimentar.</template>
    </p>
    <p v-if="fila.disponivel.value === false" role="alert" :class="alerta" data-testid="campo-sem-armazenamento">
      Este navegador não deixou guardar a vistoria no aparelho (janela anônima ou espaço negado). Use o app instalado.
    </p>
    <p v-if="precisaEntrar" role="alert" :class="alerta" data-testid="campo-entrar">
      Sua sessão venceu. Entre de novo para enviar o que está no aparelho: nada se perde.
      <button type="button" class="ml-1 cursor-pointer font-bold underline" @click="entrarDeNovo">Entrar</button>
    </p>

    <p v-if="erro" role="alert" :class="alerta" class="font-bold" data-testid="campo-erro">{{ erro }}</p>
    <div v-else-if="!vistoria" class="[display:grid] gap-2" aria-busy="true"><GestaoSkeletonCard v-for="n in 2" :key="n" /></div>

    <template v-else>
      <header class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Vistoria de {{ ROTULO_TIPO_VISTORIA[vistoria.tipo].toLowerCase() }}</h1>
          <p class="mt-1 text-[var(--ink-soft)]">{{ vistoria.imovel.endereco }}</p>
        </div>
        <GestaoVistoriaEstado :estado="vistoria.estado" />
      </header>

      <p v-if="motivoDevolucao" :class="alerta" data-testid="campo-motivo-devolucao"><strong>Devolvida pela revisão:</strong> {{ motivoDevolucao }}</p>

      <p v-if="daCopia" :class="nota" data-testid="campo-copia">Sem conexão: você está na cópia guardada neste aparelho. O que fizer aqui sobe quando o sinal voltar.</p>

      <div
        class="[display:grid] gap-1 rounded-[14px] border p-3"
        :class="aguardando ? 'border-[var(--gestao-amarelo)] bg-[var(--paper)]' : 'border-[var(--line)] bg-[var(--paper)]'"
        aria-live="polite"
        data-testid="campo-fila"
      >
        <strong data-testid="campo-aguardando">{{ aguardando ? `${aguardando} aguardando envio` : 'Tudo enviado' }}</strong>
        <span class="text-[length:var(--fs-caption)] text-[var(--ink-soft)]">
          {{ aguardando ? 'Não desinstale o app nem limpe os dados do navegador até tudo subir.' : 'Nada deste aparelho falta chegar ao servidor.' }}
        </span>
      </div>

      <section v-if="conflito" role="alert" class="[display:grid] gap-2 rounded-[14px] border border-[var(--danger-line)] bg-[var(--danger-ghost)] p-4" data-testid="campo-conflito">
        <h2 class="m-0 text-[length:var(--fs-title-sm)] font-bold text-[var(--danger)]">O laudo mudou no servidor enquanto você editava</h2>
        <p class="m-0">Escolha qual cópia vale. A outra é descartada inteira, sem mistura.</p>
        <p v-if="diferencas === null" class="m-0 text-[var(--ink-soft)]">Comparando com a cópia do servidor…</p>
        <template v-else-if="diferencas.length">
          <p class="m-0 font-semibold">O que muda:</p>
          <ul class="m-0 pl-5" data-testid="campo-diferencas">
            <li v-for="d in diferencas" :key="d">{{ d }}</li>
          </ul>
        </template>
        <p v-else class="m-0 text-[var(--ink-soft)]">Sem sinal para comparar agora; as duas cópias podem ser iguais.</p>
        <div class="flex flex-wrap gap-2">
          <button type="button" :class="btnPrimario" :disabled="ocupado" data-testid="campo-manter-minha" @click="resolver('minha')">Manter a minha</button>
          <button type="button" :class="btn" :disabled="ocupado" data-testid="campo-usar-servidor" @click="resolver('servidor')">Usar a do servidor</button>
        </div>
      </section>

      <section v-if="recusados.length" class="[display:grid] gap-2 rounded-[14px] border border-[var(--danger-line)] bg-[var(--paper)] p-4" data-testid="campo-retidos">
        <h2 class="m-0 text-[length:var(--fs-title-sm)] font-bold">Recusados pelo servidor</h2>
        <p class="m-0 text-[var(--ink-soft)]">Continuam só neste aparelho. Baixe uma cópia antes de descartar.</p>
        <ul class="m-0 [display:grid] list-none gap-2 p-0">
          <li v-for="r in recusados" :key="r.item.tipo === 'midia' ? r.item.midiaId : 'laudo'" class="flex flex-wrap items-center gap-2">
            <span class="flex-1">{{ r.item.tipo === 'midia' ? 'Foto ou vídeo' : 'Laudo' }}: {{ MOTIVO[r.motivo] }}</span>
            <button type="button" :class="btn" @click="baixar(r)">Baixar</button>
            <button type="button" :class="btn" @click="descartar(r)">Descartar</button>
          </li>
        </ul>
      </section>

      <p v-if="!vistoria.podeEditar" :class="nota" data-testid="campo-somente-leitura">
        {{ ['em_revisao'].includes(vistoria.estado) ? 'A vistoria foi enviada para revisão e não muda mais. Se o escritório devolver, ela volta para você.' : 'Esta vistoria não está com você para editar.' }}
      </p>

      <GestaoCapturaMidia v-if="vistoria.podeEditar" :vistoria-id="vistoria.id" :itens="itensDoLaudo" :bloqueado="capturaBloqueada" />

      <GestaoLaudoEditor
        :model-value="laudo"
        :editavel="vistoria.podeEditar && !conflito"
        :entrada="vistoria.entradaVigente"
        :contagem-midias="contagem"
        @update:model-value="atualizarLaudo"
      />

      <div v-if="vistoria.acoes.includes('enviarRevisao') || vistoria.acoes.includes('publicar')" class="[display:grid] gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-3" data-testid="campo-acoes">
        <div class="flex flex-wrap gap-2">
          <button
            v-if="vistoria.acoes.includes('enviarRevisao')"
            type="button"
            :class="btnPrimario"
            :disabled="ocupado || !podeFinalizar || daCopia"
            data-testid="campo-enviar"
            @click="agir('enviarRevisao')"
          >
            Enviar para revisão
          </button>
          <button
            v-if="vistoria.acoes.includes('publicar')"
            type="button"
            :class="btnPrimario"
            :disabled="ocupado || !podeFinalizar || daCopia"
            data-testid="campo-publicar"
            @click="agir('publicar')"
          >
            Publicar
          </button>
        </div>
        <p v-if="!podeFinalizar || daCopia" class="m-0 text-[length:var(--fs-caption)] text-[var(--ink-soft)]" data-testid="campo-acoes-espera">
          {{ daCopia ? 'Precisa de sinal para enviar.' : 'Disponível quando tudo deste aparelho tiver subido e nada estiver recusado.' }}
        </p>
      </div>
    </template>
  </section>
</template>
