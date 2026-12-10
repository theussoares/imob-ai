<script setup lang="ts">
import type { MotivoRetencao, Retido } from '../../../../../domain/fila-vistoria'
import type { LaudoVistoria } from '../../../../../domain/types'
import { ambienteParaAbrir, diferencasLaudo, numeracao, progressoDoAmbiente } from '../../../../../domain/vistoria-modelo'
import { ehVistoriaDaGestao, ROTULO_TIPO_VISTORIA, type AcaoNaTela, type MidiaDaVistoria, type VistoriaDaSessao } from '../../../../../domain/vistoria-respostas'
import {
  amareloDoCampo,
  fotoEmDestaque,
  itemPassa,
  midiasDoItemNoCampo,
  motivoCapturaBloqueada,
  motivoDaTrava,
  progressoEmItens,
  proximoNaoAvaliado,
  resumoParaPublicar,
  seloDeEnvio,
  type FiltroRevisao,
  type MidiaNaTela,
} from '../../../../../domain/vistoria-tela'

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
const midiasLocais = ref<{ midiaId: string; alvoId: string; tipo: 'foto' | 'video'; mime: string }[]>([])
const midiasServidor = ref<MidiaDaVistoria[]>([])
const diferencas = ref<string[] | null>(null)
/** Depois de Enviar para revisão: a frase fica no topo, com o foco, no lugar do toast que some. */
const enviado = ref(false)
const enviadoEl = ref<HTMLElement | null>(null)
const folha = ref<'envio' | 'publicar' | null>(null)

useHead({ title: () => (vistoria.value ? `Campo · ${ROTULO_TIPO_VISTORIA[vistoria.value.tipo]} · Gestão` : 'Campo · Gestão') })

const motivoDevolucao = computed(() => (vistoria.value && !ehVistoriaDaGestao(vistoria.value) ? vistoria.value.motivoDevolucao : undefined))
const pend = computed(() => fila.pendentes(id.value))
const aguardando = computed(() => pend.value.midias + (pend.value.laudo ? 1 : 0))
const retidos = computed(() => fila.retidos(id.value))
const conflito = computed(() => retidos.value.find((r) => r.item.tipo === 'laudo' && r.motivo === 'conflito') ?? null)
const recusados = computed(() => retidos.value.filter((r) => r !== conflito.value))

/** A fila diz quantos; a lista local diz quais são fotos e quais vídeos (`seloDeEnvio` cobre o instante em que discordam). */
const envio = computed(() => ({
  midias: pend.value.midias,
  fotos: midiasLocais.value.filter((m) => m.tipo === 'foto').length,
  videos: midiasLocais.value.filter((m) => m.tipo === 'video').length,
  laudo: pend.value.laudo,
  recusados: pend.value.retidos,
}))
const selo = computed(() => seloDeEnvio(envio.value, campo.semRede.value))
/** Travado só pela fila e pela cópia do aparelho (`podeFinalizar || daCopia`); o texto vai dentro do botão. */
const trava = computed(() => motivoDaTrava(envio.value, daCopia.value))

/**
 * O que a região viva fala. Começa vazia e só muda quando muda a SITUAÇÃO: o selo inteiro numa `role=status`
 * anunciaria cada foto que sobe, e o leitor de tela falaria sem parar durante a vistoria.
 */
const falado = ref('')
watch(
  () => (vistoria.value ? selo.value.falado : null),
  (novo, antes) => {
    if (novo && antes) falado.value = novo
  },
)

const motivoCaptura = computed(() =>
  motivoCapturaBloqueada({ foraDoApp: !instalado.value, exigeApp: store.http, semArmazenamento: fila.disponivel.value === false, conflito: !!conflito.value }),
)

const numeros = computed(() => numeracao(laudo.value))
const nomes = computed(() => new Map(laudo.value.ambientes.flatMap((a) => a.itens.map((i) => [i.id, i.nome] as const))))
const rotuloDoItem = (itemId: string) => `${numeros.value.get(itemId) ?? ''} ${nomes.value.get(itemId) ?? ''}`.trim()
const progresso = computed(() => progressoEmItens(laudo.value))
const resumo = computed(() => resumoParaPublicar(laudo.value, midiasServidor.value))
const devolvida = computed(() => vistoria.value?.estado === 'devolvida')
const podeEnviar = computed(() => !!vistoria.value?.acoes.includes('enviarRevisao') && !trava.value)

// ---------------------------------------------------------------- barra de baixo

const editor = ref<{ abrirAmbiente(id: string): void; proximoNaoAvaliado(): string | null } | null>(null)
const laudoEl = ref<HTMLElement | null>(null)
/**
 * O último item para onde «Próximo item não avaliado» levou. O editor guarda o mesmo ponto de partida; repetir a
 * conta aqui (mesma função pura, mesmo ponto) é o que deixa o botão dizer o NOME do próximo antes do toque.
 */
const ultimoIr = ref<string | null>(null)
const proximo = computed(() => proximoNaoAvaliado(laudo.value, ultimoIr.value))
const rotuloProximo = computed(() => {
  if (!proximo.value) return 'Todos os itens avaliados'
  if (devolvida.value && !ultimoIr.value) return 'Ir ao 1º item por avaliar'
  return `Próximo item não avaliado: ${rotuloDoItem(proximo.value.itemId)}`
})
const amarelo = computed(() =>
  amareloDoCampo({ devolvida: devolvida.value, temNaoAvaliado: !!proximo.value, podeEnviar: podeEnviar.value, podeCapturar: !!vistoria.value?.podeEditar && !motivoCaptura.value }),
)

/** Ambiente que a barra mostra. Começa no mesmo que o editor abre (`ambienteParaAbrir`) e segue a navegação. */
const ambienteAtual = ref('')
watch(
  () => laudo.value.ambientes.map((a) => a.id).join(),
  () => {
    if (!laudo.value.ambientes.some((a) => a.id === ambienteAtual.value)) ambienteAtual.value = ambienteParaAbrir(laudo.value) ?? laudo.value.ambientes[0]?.id ?? ''
  },
  { immediate: true },
)
const indiceAtual = computed(() => laudo.value.ambientes.findIndex((a) => a.id === ambienteAtual.value))
function irAmbiente(ambienteId: string | undefined) {
  if (!ambienteId) return
  ambienteAtual.value = ambienteId
  editor.value?.abrirAmbiente(ambienteId)
}
function irAoProximo() {
  const itemId = editor.value?.proximoNaoAvaliado()
  if (!itemId) return
  ultimoIr.value = itemId
  ambienteAtual.value = laudo.value.ambientes.find((a) => a.itens.some((i) => i.id === itemId))?.id ?? ambienteAtual.value
}
const rotuloAmbiente = (a: LaudoVistoria['ambientes'][number]) => {
  const p = progressoDoAmbiente(a)
  return `${numeros.value.get(a.id) ?? ''} ${a.nome} · ${p.avaliados} de ${p.total} itens`
}

/** Só a Foto do próximo item por avaliar é amarela; nos outros itens ela é contornada. */
const fotoDestaque = computed(() => fotoEmDestaque(laudo.value, ultimoIr.value, amarelo.value))

// A barra fixa cobre o fim do laudo: o espaçador tem a altura dela, e o aviso de item removido sobe junto
// (`--barra-campo`, lida pelo editor).
const barra = ref<HTMLElement | null>(null)
const alturaBarra = ref(0)
let medidor: ResizeObserver | null = null
watch(barra, (el) => {
  medidor?.disconnect()
  if (!el) return void (alturaBarra.value = 0)
  if (typeof ResizeObserver === 'undefined') return
  medidor = new ResizeObserver(() => (alturaBarra.value = el.offsetHeight))
  medidor.observe(el)
})

// ---------------------------------------------------------------- mídia do item

const midiasPorItem = computed(() => {
  const r: Record<string, MidiaNaTela[]> = {}
  for (const a of laudo.value.ambientes)
    for (const i of a.itens) {
      const lista = midiasDoItemNoCampo(midiasServidor.value, midiasLocais.value, i.id, rotuloDoItem(i.id))
      if (lista.length) r[i.id] = lista
    }
  return r
})
/** A última foto do item, em ~120 px: é a conferência de «saiu boa?» sem abrir nada. */
const ultimaFoto = (itemId: string) => {
  const lista = midiasPorItem.value[itemId] ?? []
  const fotos = lista.filter((m) => m.tipo === 'foto')
  const m = fotos.at(-1)
  return m ? { midia: m, indice: lista.indexOf(m), n: fotos.length } : null
}

const urls = useUrlsDeMidia(async (midiaId) => {
  const r = await store.vistorias.urlMidia(id.value, midiaId)
  return r.ok ? r.url : null
})
/**
 * Object URLs das fotos ainda no aparelho. Criadas só para os ambientes abertos (cada uma prende o arquivo na
 * memória) e revogadas quando a foto sobe ou a tela desmonta. Nunca se pede URL assinada de um id local: o
 * servidor não o tem ainda, e o `null` ficaria guardado para ele mesmo depois de subir.
 */
const locais = shallowRef<Readonly<Record<string, string>>>({})
let desmontada = false
const idsLocais = computed(() => new Set(midiasLocais.value.map((m) => m.midiaId)))
async function pedirLocais(ids: string[]) {
  for (const mid of ids) {
    if (locais.value[mid]) continue
    const blob = await fila.blobDaMidia(mid)
    // Durante a leitura a foto pode ter subido (e a revogação já passou por ela): guardar agora deixaria uma
    // object URL que ninguém mais revoga, segurando o arquivo na memória até fechar a tela.
    if (!blob || !idsLocais.value.has(mid)) continue
    const u = URL.createObjectURL(blob)
    if (desmontada || locais.value[mid]) {
      URL.revokeObjectURL(u)
      continue
    }
    locais.value = { ...locais.value, [mid]: u }
  }
}
function revogarLocais(manter: ReadonlySet<string>) {
  const fica: Record<string, string> = {}
  for (const [mid, u] of Object.entries(locais.value)) {
    if (manter.has(mid)) fica[mid] = u
    else URL.revokeObjectURL(u)
  }
  locais.value = fica
}
const urlDaMidia = (mid: string) => locais.value[mid] ?? urls.url(mid)
function pedirMidias(lista: MidiaNaTela[]) {
  const doAparelho = lista.filter((m) => m.noAparelho).map((m) => m.id)
  const doServidor = lista.filter((m) => !m.noAparelho).map((m) => m.id)
  if (doAparelho.length) void pedirLocais(doAparelho)
  if (doServidor.length && !campo.semRede.value) void urls.pedir(doServidor)
}

/** Só as fotos dos ambientes abertos: com 60 itens, pedir tudo gastaria o 4G de quem está no imóvel. */
function pedirAbertos() {
  for (const el of laudoEl.value?.querySelectorAll('[data-testid="laudo-ambiente"]') ?? []) {
    if (el instanceof HTMLDetailsElement && !el.open) continue
    const amb = laudo.value.ambientes.find((a) => `laudo-ambiente-${a.id}` === el.id)
    if (amb) pedirMidias(amb.itens.flatMap((i) => (midiasPorItem.value[i.id] ?? []).filter((m) => m.tipo === 'foto')))
  }
}
function aoAlternarAmbiente(e: Event) {
  const el = e.target
  if (!(el instanceof HTMLDetailsElement) || !el.open || el.dataset.testid !== 'laudo-ambiente') return
  ambienteAtual.value = el.id.replace('laudo-ambiente-', '')
  pedirAbertos()
}
watch([midiasPorItem, laudoEl], () => void nextTick(pedirAbertos), { flush: 'post' })
// `toggle` não borbulha: o ouvinte na captura do contêiner pega o de qualquer ambiente, inclusive dos que nascem depois.
watch(laudoEl, (el, antes) => {
  antes?.removeEventListener('toggle', aoAlternarAmbiente, true)
  el?.addEventListener('toggle', aoAlternarAmbiente, true)
})

const visor = ref<{ midias: MidiaNaTela[]; inicial: number | null }>({ midias: [], inicial: null })
function abrirVisor(lista: MidiaNaTela[], indice: number) {
  visor.value = { midias: lista, inicial: indice }
  pedirMidias(lista)
}
const fecharVisor = () => (visor.value = { ...visor.value, inicial: null })
/** Object URL não expira; só a assinada do servidor tem o que renovar. */
const renovar = (mid: string) => (idsLocais.value.has(mid) ? undefined : void urls.renovar(mid))

/**
 * Relê o que está no aparelho. Se alguma mídia saiu da fila (subiu, ou foi recusada), relê também a lista do
 * servidor: sem isso, a foto que acabou de subir sumia do item até recarregar a tela.
 */
async function atualizarMidiasLocais() {
  const antes = idsLocais.value
  midiasLocais.value = await fila.midiasNoAparelho(id.value)
  const saiu = [...antes].some((mid) => !idsLocais.value.has(mid))
  if (saiu && !campo.semRede.value && !daCopia.value) {
    const m = await store.vistorias.midias(id.value)
    if (m.ok) midiasServidor.value = m.midias
  }
  revogarLocais(idsLocais.value)
}
watch(aguardando, () => void atualizarMidiasLocais())

// ---------------------------------------------------------------- carregar e gravar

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
  desmontada = true
  revogarLocais(new Set())
  medidor?.disconnect()
  laudoEl.value?.removeEventListener('toggle', aoAlternarAmbiente, true)
  window.removeEventListener('online', aoVoltarRede)
  window.removeEventListener('pagehide', gravarJa)
  document.removeEventListener('visibilitychange', aoMudarVisibilidade)
})

// Avisos da fila (recusa, arquivo sumido): um toast por aviso desta vistoria. O detalhe fica na folha de envio.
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

// ---------------------------------------------------------------- conflito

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

// ---------------------------------------------------------------- folha de envio

const MOTIVO: Record<MotivoRetencao, string> = {
  sem_direito: 'a vistoria não está mais com você',
  publicada: 'a vistoria já foi publicada',
  locacao_encerrada: 'a locação foi encerrada',
  id_em_uso: 'o servidor já tem outro arquivo com este identificador',
  formato: 'o servidor recusou o formato',
  conflito: 'o laudo mudou no servidor',
}

/** De qual item e de que tipo é cada mídia recusada: o estado da fila só guarda o id, os detalhes estão na IndexedDB. */
const retidasDoAparelho = ref(new Map<string, { alvoId: string; tipo: 'foto' | 'video' }>())
async function lerRetidas() {
  const ms = await fila.midiasRetidas(id.value)
  retidasDoAparelho.value = new Map(ms.map((m) => [m.midiaId, { alvoId: m.alvoId, tipo: m.tipo }]))
}
watch(() => recusados.value.length, () => void lerRetidas())
function abrirEnvio() {
  folha.value = 'envio'
  void lerRetidas()
}
function rotuloDoRetido(r: Retido): { onde: string; oque: string } {
  if (r.item.tipo === 'laudo') return { onde: 'Laudo', oque: 'Laudo' }
  const m = retidasDoAparelho.value.get(r.item.midiaId)
  if (!m) return { onde: 'Foto ou vídeo', oque: 'Arquivo' }
  return { onde: rotuloDoItem(m.alvoId) || 'Item que saiu do laudo', oque: m.tipo === 'foto' ? 'Foto' : 'Vídeo' }
}
const chaveDoRetido = (r: Retido) => (r.item.tipo === 'midia' ? r.item.midiaId : 'laudo')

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

/**
 * Descartar é o único caminho que apaga uma cópia que não chegou ao servidor: confirma numa folha própria, por
 * cima da de envio (o `<dialog>` de cima deixa o de baixo inerte, e ao fechar o foco volta ao Descartar).
 */
const descartando = ref<Retido | null>(null)
const tituloDescarte = computed(() => {
  const r = descartando.value
  if (!r) return 'Descartar?'
  const { onde, oque } = rotuloDoRetido(r)
  return r.item.tipo === 'laudo' ? 'Descartar o laudo deste aparelho?' : `Descartar ${oque === 'Vídeo' ? 'o vídeo' : 'a foto'} de ${onde}?`
})
async function descartar() {
  const r = descartando.value
  if (!r) return
  descartando.value = null
  await fila.descartarRetido(r.item.tipo === 'midia' ? { tipo: 'midia', midiaId: r.item.midiaId } : { tipo: 'laudo', vistoriaId: r.item.vistoriaId })
  await atualizarMidiasLocais()
}

const tentando = ref(false)
async function tentarAgora() {
  if (campo.semRede.value || tentando.value) return
  tentando.value = true
  try {
    await fila.tentarAgora()
  } finally {
    tentando.value = false
  }
}

// ---------------------------------------------------------------- enviar e publicar

/** O toast de erro fica atrás do fundo do `<dialog>` modal: fecha a folha antes de avisar. */
const falhar = (msg: string) => {
  folha.value = null
  toast.error(msg)
}

async function agir(acao: Extract<AcaoNaTela, 'enviarRevisao' | 'publicar'>) {
  if (!vistoria.value || ocupado.value) return
  ocupado.value = true
  try {
    // Edição ainda no prazo da gravação: grava e espera a fila subir. Gravar sem edição reenfileiraria o
    // laudo à toa e a própria ação se travaria em «ainda há o que subir».
    if (espera) {
      await gravarLaudo()
      await fila.processar()
    }
    if (!fila.podeFinalizar(id.value)) return void falhar('Ainda há o que subir deste aparelho.')
    // A versão da tela fica para trás a cada envio da fila: a ação vai com a que o servidor tem agora.
    const atual = await store.vistorias.obter(id.value)
    if (!atual.ok) return void falhar(atual.erro)
    const r = await store.vistorias.agir(id.value, acao, atual.vistoria.versao)
    if (!r.ok) return void falhar(r.erro)
    folha.value = null
    vistoria.value = r.vistoria
    laudo.value = r.vistoria.laudo
    await fila.guardarCopia(r.vistoria)
    // Publicada, o que importa é se o e-mail saiu (o prazo só começa com ele): o detalhe mostra o desfecho
    // (`GestaoDesfechoEmail`). Um «Publicado!» aqui seria falso quando o e-mail não chegou.
    if (acao === 'publicar') return void (await navigateTo(`/gestao/vistorias/${r.vistoria.id}`))
    enviado.value = true
    await nextTick()
    enviadoEl.value?.focus()
    enviadoEl.value?.scrollIntoView({ block: 'start' })
  } finally {
    ocupado.value = false
  }
}
/** O botão travado continua focável (`aria-disabled`) para o motivo ser lido; o clique é que não faz nada. */
function enviar() {
  if (trava.value) return
  void agir('enviarRevisao')
}
function abrirPublicar() {
  if (trava.value) return
  folha.value = 'publicar'
}
/**
 * «Ver» da folha de Publicar: sem filtro no campo, leva ao primeiro item daquele tipo. Para «sem estado» usa o
 * mesmo atalho da barra, que segue do último visto em vez de voltar sempre ao primeiro.
 */
function verDoPublicar(filtro: FiltroRevisao) {
  folha.value = null
  if (filtro === 'nao_avaliado') return irAoProximo()
  const so = new Set([filtro])
  for (const a of laudo.value.ambientes) {
    const item = a.itens.find((i) => itemPassa(i, so, new Set()))
    if (!item) continue
    irAmbiente(a.id)
    setTimeout(() => document.getElementById(`laudo-item-${item.id}`)?.scrollIntoView({ block: 'center' }), 350)
    return
  }
}

async function entrarDeNovo() {
  await sair()
  await navigateTo('/gestao/login')
}

const itens = (n: number) => `${n} ${n === 1 ? 'item' : 'itens'}`

const btn =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] no-underline hover:bg-[var(--surface)] disabled:cursor-wait disabled:opacity-60'
const btnPrimario =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--gestao-amarelo)] px-4 font-bold text-[#17171a] no-underline hover:opacity-90 disabled:cursor-wait disabled:opacity-60'
/** Travado é sólido, com cadeado e o motivo dentro: contornado cinza parecia ativo, e tracejado some no sol. */
const btnTravado = 'inline-flex min-h-11 cursor-not-allowed flex-wrap items-center justify-center gap-x-2 rounded-xl bg-[var(--surface)] px-4 py-1 font-bold text-[var(--ink)]'
const link = 'inline-flex min-h-11 cursor-pointer items-center px-1 font-semibold text-[var(--ink)] underline underline-offset-3'
const icone = '[display:grid] size-6 shrink-0 place-items-center rounded-full text-[14px] font-bold'
const aviso = 'm-0 [display:grid] gap-1 rounded-[14px] border px-4 py-3'
</script>

<template>
  <section class="[display:grid] gap-4" :style="{ '--barra-campo': `${alturaBarra}px` }">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <NuxtLink to="/gestao/vistorias" class="inline-flex min-h-11 items-center font-semibold text-[var(--ink)]">‹ Vistorias</NuxtLink>
      <template v-if="vistoria">
        <button
          type="button"
          class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border bg-[var(--paper)] py-1 pr-4 pl-2 text-[15px] font-bold"
          :class="selo.tipo === 'recusado' ? 'border-[var(--danger)] text-[var(--danger)]' : 'border-[var(--line-controle)] text-[var(--ink)]'"
          aria-haspopup="dialog"
          data-testid="campo-selo"
          @click="abrirEnvio"
        >
          <span
            :class="[icone, selo.tipo === 'recusado' ? 'bg-[var(--danger)] text-[var(--paper)]' : selo.tipo === 'aguardando' ? 'border border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)]' : 'bg-[var(--ink)] text-[var(--paper)]']"
            aria-hidden="true"
          >{{ selo.tipo === 'recusado' ? '!' : selo.tipo === 'aguardando' ? '↑' : '✓' }}</span>
          <span data-testid="campo-aguardando">{{ selo.rotulo }}</span>
        </button>
        <span class="ml-auto text-[14px] font-semibold text-[var(--ink-soft)] tabular-nums" data-testid="campo-progresso">{{ progresso.avaliados }} de {{ itens(progresso.total) }}</span>
        <!-- Sem sinal o detalhe não abre (ele lê o servidor): o link só aparece com rede. -->
        <NuxtLink v-if="!campo.semRede.value" :to="`/gestao/vistorias/${vistoria.id}`" :class="link" data-testid="campo-ver-detalhe">Ver detalhe</NuxtLink>
      </template>
      <span class="sr-only" role="status" aria-atomic="true">{{ falado }}</span>
    </div>

    <!-- Avisos que surgem no uso: alerta, um de cada vez. A sessão vem antes porque, vencida, nem resolver o
         conflito funciona (ele relê o servidor). -->
    <section v-if="precisaEntrar" role="alert" :class="aviso" class="border-[var(--danger-line)] bg-[var(--danger-ghost)]" data-testid="campo-entrar">
      <h2 class="m-0 text-[length:var(--fs-title-sm)] font-bold text-[var(--danger)]">Sua sessão venceu.</h2>
      <p class="m-0">Entre de novo para enviar o que está no aparelho: nada se perde.</p>
      <button type="button" :class="btn" class="w-fit" @click="entrarDeNovo">Entrar</button>
    </section>

    <p v-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]" data-testid="campo-erro">{{ erro }}</p>
    <div v-else-if="!vistoria" class="[display:grid] gap-2" aria-busy="true"><GestaoSkeletonCard v-for="n in 2" :key="n" /></div>

    <template v-else>
      <header class="[display:grid] gap-1">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Vistoria de {{ ROTULO_TIPO_VISTORIA[vistoria.tipo].toLowerCase() }}</h1>
          <GestaoVistoriaEstado :estado="vistoria.estado" />
        </div>
        <p class="m-0 text-[var(--ink-soft)]">{{ vistoria.imovel.endereco }}</p>
      </header>

      <p v-if="enviado" ref="enviadoEl" tabindex="-1" role="status" class="m-0 flex scroll-mt-4 gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] px-4 py-3 outline-none" data-testid="campo-enviado">
        <span :class="icone" class="bg-[var(--ink)] text-[var(--paper)]" aria-hidden="true">✓</span>
        <span><strong>Enviado para revisão.</strong> Se voltar para correção, ela aparece como Devolvida na sua lista.</span>
      </p>

      <!-- Avisos presentes ao abrir: seção com título, não alerta. Alerta anunciaria por cima do título da página
           algo que não mudou; o leitor de tela acha a seção pelo título. -->
      <section v-if="!instalado" aria-labelledby="campo-fora-t" :class="aviso" class="border-[var(--danger-line)] bg-[var(--danger-ghost)]" data-testid="campo-fora-do-app">
        <h2 id="campo-fora-t" class="m-0 text-[length:var(--fs-title-sm)] font-bold text-[var(--danger)]">Faça a vistoria pelo ícone do app na tela de início.</h2>
        <p class="m-0">
          Aberta no navegador, as fotos ficam guardadas só nele, separadas do app, e podem não chegar ao escritório.
          <template v-if="store.http">A captura está bloqueada aqui.</template>
          <template v-else>No demo a captura segue liberada para você experimentar.</template>
        </p>
      </section>
      <section v-if="fila.disponivel.value === false" aria-labelledby="campo-sem-armazenamento-t" :class="aviso" class="border-[var(--danger-line)] bg-[var(--danger-ghost)]" data-testid="campo-sem-armazenamento">
        <h2 id="campo-sem-armazenamento-t" class="m-0 text-[length:var(--fs-title-sm)] font-bold text-[var(--danger)]">Este navegador não deixou guardar a vistoria no aparelho.</h2>
        <p class="m-0">Janela anônima ou espaço negado. Use o app instalado.</p>
      </section>
      <section v-if="daCopia" aria-labelledby="campo-copia-t" :class="aviso" class="border-[var(--line-controle)] bg-[var(--surface)]" data-testid="campo-copia">
        <h2 id="campo-copia-t" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Sem conexão: você está na cópia guardada neste aparelho.</h2>
        <p class="m-0">O que fizer aqui sobe quando o sinal voltar. Enviar para revisão precisa de sinal.</p>
      </section>

      <section v-if="motivoDevolucao" aria-labelledby="campo-devolvida-t" :class="aviso" class="border-[var(--danger-line)] bg-[var(--danger-ghost)]" data-testid="campo-motivo-devolucao">
        <h2 id="campo-devolvida-t" class="m-0 flex items-center gap-2 text-[length:var(--fs-title-sm)] font-bold text-[var(--danger)]">
          <span :class="icone" class="bg-[var(--danger)] text-[var(--paper)]" aria-hidden="true">!</span>Devolvida pela revisão
        </h2>
        <p class="m-0">«{{ motivoDevolucao }}»</p>
      </section>

      <section v-if="conflito && !precisaEntrar" role="alert" :class="aviso" class="gap-2 border-[var(--danger-line)] bg-[var(--danger-ghost)]" data-testid="campo-conflito">
        <h2 class="m-0 text-[length:var(--fs-title-sm)] font-bold text-[var(--danger)]">O laudo mudou no servidor enquanto você editava</h2>
        <p class="m-0">Escolha qual cópia vale. A outra é descartada inteira, sem mistura. Até escolher, o laudo e a câmera ficam parados.</p>
        <p v-if="diferencas === null" class="m-0 text-[var(--ink-soft)]">Comparando com a cópia do servidor…</p>
        <template v-else-if="diferencas.length">
          <p class="m-0 font-semibold">O que muda:</p>
          <ul class="m-0 pl-5" data-testid="campo-diferencas">
            <li v-for="d in diferencas" :key="d">{{ d }}</li>
          </ul>
        </template>
        <p v-else class="m-0 text-[var(--ink-soft)]">Sem sinal para comparar agora; as duas cópias podem ser iguais.</p>
        <div class="flex flex-wrap gap-2">
          <button type="button" :class="btn" :disabled="ocupado" data-testid="campo-manter-minha" @click="resolver('minha')">Manter a minha</button>
          <button type="button" :class="btn" :disabled="ocupado" data-testid="campo-usar-servidor" @click="resolver('servidor')">Usar a do servidor</button>
        </div>
      </section>

      <p v-if="!vistoria.podeEditar && !enviado" class="m-0 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2" data-testid="campo-somente-leitura">
        {{ vistoria.estado === 'em_revisao' ? 'A vistoria foi enviada para revisão e não muda mais. Se o escritório devolver, ela volta para você.' : 'Esta vistoria não está com você para editar.' }}
      </p>

      <div ref="laudoEl">
        <GestaoLaudoEditor
          ref="editor"
          :model-value="laudo"
          :editavel="vistoria.podeEditar && !conflito"
          :entrada="vistoria.entradaVigente"
          @update:model-value="atualizarLaudo"
        >
          <template #item-acoes="{ item }">
            <div class="[display:grid] gap-2" data-testid="campo-item-midias">
              <GestaoCapturaMidia
                v-if="vistoria.podeEditar"
                :vistoria-id="vistoria.id"
                :alvo-id="item.id"
                :rotulo="rotuloDoItem(item.id)"
                :bloqueado="!!motivoCaptura"
                :motivo-bloqueio="motivoCaptura ?? undefined"
                :destaque="fotoDestaque === item.id"
                @guardada="atualizarMidiasLocais"
              />
              <div v-if="ultimaFoto(item.id)" class="flex items-end gap-3">
                <button
                  type="button"
                  class="relative [display:grid] size-30 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-[10px] border-2 border-[var(--line-controle)] bg-[var(--surface)] p-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                  :aria-label="`Abrir ${ultimaFoto(item.id)!.midia.legenda}`"
                  data-testid="campo-ultima-foto"
                  @click="abrirVisor(midiasPorItem[item.id]!, ultimaFoto(item.id)!.indice)"
                >
                  <img v-if="urlDaMidia(ultimaFoto(item.id)!.midia.id)" :src="urlDaMidia(ultimaFoto(item.id)!.midia.id)!" alt="" decoding="async" class="absolute inset-0 size-full object-cover" />
                  <span v-if="ultimaFoto(item.id)!.midia.noAparelho" :class="icone" class="absolute top-1 right-1 bg-[var(--ink)] text-[var(--paper)]" aria-hidden="true">↑</span>
                </button>
                <p class="m-0 [display:grid] gap-0.5 text-[13px]">
                  <span class="font-semibold">Foto {{ ultimaFoto(item.id)!.n }} de {{ ultimaFoto(item.id)!.n }}</span>
                  <span v-if="ultimaFoto(item.id)!.midia.noAparelho" class="text-[var(--ink-soft)]">↑ Na fila; sobe sozinha.</span>
                </p>
              </div>
              <GestaoMiniaturas
                v-if="(midiasPorItem[item.id]?.length ?? 0) > (ultimaFoto(item.id) ? 1 : 0)"
                :midias="midiasPorItem[item.id]!"
                :url="urlDaMidia"
                @abrir="(i: number) => abrirVisor(midiasPorItem[item.id]!, i)"
                @repetir="(id: string) => void urls.pedir([id])"
              />
            </div>
          </template>
        </GestaoLaudoEditor>
      </div>

      <section
        v-if="vistoria.acoes.includes('enviarRevisao') || vistoria.acoes.includes('publicar')"
        aria-labelledby="campo-acoes-t"
        class="[display:grid] gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-3"
        data-testid="campo-acoes"
      >
        <h2 id="campo-acoes-t" class="sr-only">Enviar a vistoria</h2>
        <p v-if="resumo.semEstado" class="m-0 flex items-center gap-2" data-testid="campo-sem-estado">
          <span :class="icone" class="border border-[var(--line-controle)]" aria-hidden="true">i</span>
          {{ itens(resumo.semEstado) }} sem estado. Não impede o envio.
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            v-if="vistoria.acoes.includes('enviarRevisao')"
            type="button"
            :class="trava ? btnTravado : amarelo === 'enviar' ? btnPrimario : btn"
            :aria-disabled="!!trava || ocupado"
            :aria-busy="ocupado"
            data-testid="campo-enviar"
            @click="enviar"
          >
            <GestaoCadeado v-if="trava" />
            <span>Enviar para revisão</span>
            <span v-if="trava" class="text-[13px] font-semibold">{{ trava }}</span>
          </button>
          <button
            v-if="vistoria.acoes.includes('publicar')"
            type="button"
            :class="trava ? btnTravado : btn"
            :aria-disabled="!!trava || ocupado"
            aria-haspopup="dialog"
            data-testid="campo-publicar"
            @click="abrirPublicar"
          >
            <GestaoCadeado v-if="trava" />
            <span>Publicar sem revisão</span>
            <span v-if="trava" class="text-[13px] font-semibold">{{ trava }}</span>
          </button>
        </div>
        <p v-if="!trava" class="m-0 text-[13px] text-[var(--ink-soft)]">Tudo deste aparelho já subiu.</p>
        <button type="button" :class="link" class="w-fit" aria-haspopup="dialog" data-testid="campo-ver-envio" @click="abrirEnvio">Ver envio deste aparelho</button>
      </section>

      <template v-if="vistoria.podeEditar && laudo.ambientes.length">
        <div aria-hidden="true" :style="{ height: `${alturaBarra}px` }" />
        <nav
          ref="barra"
          aria-label="Navegar pelo laudo"
          class="fixed inset-x-0 bottom-0 z-20 [display:grid] gap-2 border-t border-[var(--line-2)] bg-[var(--paper)] px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:left-58"
          data-testid="campo-barra"
        >
          <button
            type="button"
            :class="conflito ? btnTravado : amarelo === 'proximo' ? btnPrimario : btn"
            class="w-full"
            :aria-disabled="!proximo || !!conflito"
            data-testid="campo-proximo"
            @click="!conflito && irAoProximo()"
          >
            <GestaoCadeado v-if="conflito" />
            <span class="truncate">{{ rotuloProximo }}</span>
            <span v-if="conflito" class="text-[13px] font-semibold">· Escolha a cópia do laudo antes</span>
            <span v-else-if="proximo" aria-hidden="true">›</span>
          </button>
          <div class="flex items-center gap-2">
            <button type="button" :class="btn" class="w-11 shrink-0 px-0" aria-label="Ambiente anterior" :disabled="indiceAtual <= 0" @click="irAmbiente(laudo.ambientes[indiceAtual - 1]?.id)">‹</button>
            <label class="min-w-0 flex-1">
              <span class="sr-only">Ambiente</span>
              <select
                :value="ambienteAtual"
                class="min-h-11 w-full rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-3 text-[15px] font-semibold text-[var(--ink)]"
                data-testid="campo-ambiente"
                @change="irAmbiente(($event.target as HTMLSelectElement).value)"
              >
                <option v-for="a in laudo.ambientes" :key="a.id" :value="a.id">{{ rotuloAmbiente(a) }}</option>
              </select>
            </label>
            <button type="button" :class="btn" class="w-11 shrink-0 px-0" aria-label="Próximo ambiente" :disabled="indiceAtual >= laudo.ambientes.length - 1" @click="irAmbiente(laudo.ambientes[indiceAtual + 1]?.id)">›</button>
          </div>
        </nav>
      </template>

      <GestaoPublicarFolha :aberta="folha === 'publicar'" :resumo="resumo" :ocupado="ocupado" @fechar="folha = null" @confirmar="agir('publicar')" @ver="verDoPublicar" />

      <GestaoFolha
        :aberta="folha === 'envio'"
        titulo="Envio deste aparelho"
        :descricao="aguardando || retidos.length ? 'Não desinstale o app nem limpe os dados do navegador até tudo subir.' : undefined"
        @fechar="folha = null"
      >
        <div class="[display:grid] gap-4 text-[15px]" data-testid="campo-envio-folha">
          <section v-if="retidos.length" class="[display:grid] gap-2" aria-labelledby="campo-recusados-t" data-testid="campo-retidos">
            <h3 id="campo-recusados-t" class="m-0 text-[13px] font-bold tracking-wide text-[var(--ink-soft)] uppercase">Recusados pelo servidor · {{ retidos.length }}</h3>
            <ul class="m-0 [display:grid] list-none gap-3 p-0">
              <li v-if="conflito" class="flex gap-2">
                <span :class="icone" class="bg-[var(--danger)] text-[var(--paper)]" aria-hidden="true">!</span>
                <span><strong>Laudo:</strong> {{ MOTIVO.conflito }}. Escolha a cópia no aviso do topo.</span>
              </li>
              <li v-for="r in recusados" :key="chaveDoRetido(r)" class="[display:grid] gap-2">
                <p class="m-0 flex gap-2">
                  <span :class="icone" class="bg-[var(--danger)] text-[var(--paper)]" aria-hidden="true">!</span>
                  <span><strong>{{ rotuloDoRetido(r).onde }}</strong> · {{ rotuloDoRetido(r).oque }}: {{ MOTIVO[r.motivo] }}</span>
                </p>
                <div class="flex flex-wrap gap-2 pl-8">
                  <button type="button" :class="btn" @click="baixar(r)">Baixar para o aparelho</button>
                  <button type="button" :class="btn" class="text-[var(--danger)]" aria-haspopup="dialog" @click="descartando = r">Descartar</button>
                </div>
              </li>
            </ul>
          </section>
          <section v-if="aguardando" class="[display:grid] gap-2" aria-labelledby="campo-aguardando-t">
            <h3 id="campo-aguardando-t" class="m-0 text-[13px] font-bold tracking-wide text-[var(--ink-soft)] uppercase">Aguardando envio · {{ aguardando }}</h3>
            <p class="m-0 flex gap-2">
              <span :class="icone" class="border border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)]" aria-hidden="true">↑</span>
              <span>{{ seloDeEnvio({ ...envio, recusados: 0 }, false).rotulo }}. Tentando de novo sozinho quando houver sinal.</span>
            </p>
            <button
              type="button"
              :class="campo.semRede.value ? btnTravado : btn"
              class="w-fit"
              :aria-disabled="tentando || campo.semRede.value"
              :aria-busy="tentando"
              data-testid="campo-tentar-agora"
              @click="tentarAgora"
            >
              <GestaoCadeado v-if="campo.semRede.value" />
              <span>Tentar agora</span>
              <span v-if="campo.semRede.value" class="text-[13px] font-semibold">· Precisa de sinal</span>
            </button>
          </section>
          <p v-if="!aguardando && !retidos.length" class="m-0">Tudo deste aparelho já subiu.</p>
        </div>
        <template #acoes>
          <button type="button" :class="btn" class="px-5" @click="folha = null">Voltar</button>
        </template>
      </GestaoFolha>

      <GestaoFolha
        :aberta="!!descartando"
        :titulo="tituloDescarte"
        :descricao="descartando?.item.tipo === 'laudo' ? 'Descartar apaga esta cópia do laudo do aparelho, e ela não chegou ao servidor. Baixou antes?' : 'Descartar apaga este arquivo do aparelho, e ele não chegou ao servidor. Baixou antes?'"
        @fechar="descartando = null"
      >
        <template #acoes>
          <button type="button" :class="btn" class="px-5" @click="descartando = null">Voltar</button>
          <button type="button" :class="btn" class="border-[var(--danger)] px-5 text-[var(--danger)]" data-testid="campo-descartar-confirmar" @click="descartar">Descartar mesmo assim</button>
        </template>
      </GestaoFolha>

      <GestaoVisualizadorMidia :midias="visor.midias" :inicial="visor.inicial" :url="urlDaMidia" @fechar="fecharVisor" @renovar="renovar" />
    </template>
  </section>
</template>
