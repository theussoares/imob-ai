<script setup lang="ts">
import { rotuloQuando } from '../../../../../domain/fuso'
import type { CorrecaoItem, LaudoVistoria } from '../../../../../domain/types'
import { laudoVigente } from '../../../../../domain/vistoria-laudo'
import { linhaDoItem, linhasDosAdendos, numeracao } from '../../../../../domain/vistoria-modelo'
import {
  contestacaoDoCiclo,
  ehVistoriaDaGestao,
  inquilinoAbriu,
  rotuloEvento,
  ROTULO_TIPO_VISTORIA,
  type AcaoNaTela,
  type MidiaDaVistoria,
  type VistoriaDaSessao,
  type Vistoriador,
} from '../../../../../domain/vistoria-respostas'
import {
  acoesDoPainel,
  desfechoDoEmail,
  textoPrazoSemData,
  idsQueMudaram,
  itemPassa,
  itensDoResumoDoAdendo,
  midiasDoItem,
  outrasMidias,
  progressoEmItens,
  respostasDaContestada,
  resumoParaPublicar,
  textoItensContestados,
  textoPrazoCorrendo,
  TEXTO_ADENDO,
  TEXTO_CONTESTADA_LISTA,
  TEXTO_PUBLICAR,
  TEXTO_SEM_ACAO,
  verboDoCampo,
  type FiltroRevisao,
  type MidiaNaTela,
} from '../../../../../domain/vistoria-tela'

// Revisão (gestão) ou preenchimento (vistoriador) de uma vistoria. Os botões vêm prontos na resposta
// (`podeEditar`, `acoes`), calculados pelo servidor com a mesma máquina de estados da ação: a tela não
// adivinha pelo perfil. Nenhuma fatia do store é pedida aqui, pelo mesmo motivo da lista.
definePageMeta({ layout: 'gestao', middleware: 'gestao' })

const route = useRoute()
const store = useGestaoStore()
const toast = useToast()
const id = computed(() => String(route.params.id))

const vistoria = ref<VistoriaDaSessao | null>(null)
const laudo = ref<LaudoVistoria>({ ambientes: [] })
const sujo = ref(false)
const erro = ref('')
const ocupado = ref(false)
const midias = ref<MidiaDaVistoria[]>([])
const vistoriadores = ref<Vistoriador[]>([])
const novoVistoriador = ref('')
const motivo = ref('')
const erroMotivo = ref('')

/**
 * Uma folha aberta por vez, e o pai manda nela (`GestaoFolha` só pede `fechar`). Publicar e Devolver saíram do
 * `confirm()` do navegador: ele não mostra o resumo do que vai travado nem aceita o motivo, e no app instalado
 * aparece com o endereço do site no título.
 */
type Folha = 'publicar' | 'devolver' | 'filtrar' | 'trocar' | 'contestacao' | 'adendo' | 'substituir'
const folha = ref<Folha | null>(null)

const gestao = computed(() => (vistoria.value && ehVistoriaDaGestao(vistoria.value) ? vistoria.value : null))
// Só a resposta do vistoriador traz o motivo solto; a gestão o lê no histórico, junto de quem devolveu.
const motivoDevolucao = computed(() => (vistoria.value && !ehVistoriaDaGestao(vistoria.value) ? vistoria.value.motivoDevolucao : undefined))
useHead({ title: () => (vistoria.value ? `Vistoria de ${ROTULO_TIPO_VISTORIA[vistoria.value.tipo].toLowerCase()} · Gestão` : 'Vistoria · Gestão') })

function aplicar(v: VistoriaDaSessao) {
  vistoria.value = v
  laudo.value = v.laudo
  sujo.value = false
}

async function carregar() {
  erro.value = ''
  if (!(await store.vistoriasLigadas())) return void (erro.value = 'O módulo de vistorias não está ativo para esta imobiliária.')
  const r = await store.vistorias.obter(id.value)
  if (!r.ok) return void (erro.value = r.erro)
  aplicar(r.vistoria)
  const m = await store.vistorias.midias(id.value)
  if (m.ok) midias.value = m.midias
}
onMounted(carregar)

/**
 * Reatribuir e a nova vinculada (que nasce na contestada, junto do adendo) pedem a lista de vistoriadores. Vigia as
 * ações em vez de pedir só no `carregar`: registrar a contestação recebida por outro meio leva a publicada a
 * contestada sem recarregar a página, e «Substituir» abria com «Nenhum vistoriador cadastrado».
 */
const precisaVistoriadores = computed(() => !!vistoria.value?.acoes.some((a) => a === 'reatribuir' || a === 'publicarAdendo'))
async function pedirVistoriadores() {
  if (!precisaVistoriadores.value || vistoriadores.value.length) return
  const vs = await store.vistorias.vistoriadores()
  if (vs.ok) vistoriadores.value = vs.vistoriadores
}
watch(precisaVistoriadores, pedirVistoriadores)
/** Pedido que falhou (sinal caiu ao abrir a página) tenta de novo ao abrir «Substituir», em vez de a folha dizer que não há vistoriador. */
watch(folha, (f) => void (f === 'substituir' && pedirVistoriadores()))

/**
 * 409 de versão: outra pessoa (ou o aparelho do vistoriador) gravou. Recarrega para a próxima tentativa valer.
 * Fecha a folha antes: o toast nasce atrás do fundo do `<dialog>` modal, e o erro ficaria invisível.
 */
async function tratarFalha(r: { erro: string; conflito?: boolean }) {
  folha.value = null
  toast.error(r.erro)
  if (r.conflito) await carregar()
}

async function salvarLaudo() {
  if (!vistoria.value || ocupado.value) return
  ocupado.value = true
  try {
    const r = await store.vistorias.gravarLaudo(vistoria.value.id, laudo.value, vistoria.value.versao)
    if (!r.ok) return void (await tratarFalha(r))
    aplicar(r.vistoria)
    toast.success('Laudo salvo.')
  } finally {
    ocupado.value = false
  }
}

const SUCESSO: Record<AcaoNaTela, string> = {
  enviarRevisao: 'Vistoria enviada para revisão.',
  devolver: 'Vistoria devolvida ao vistoriador.',
  publicar: 'Vistoria publicada.',
  publicarAdendo: 'Adendo publicado. O inquilino recebe novo e-mail e tem novo prazo de 5 dias.',
  reenviarEmail: 'E-mail reenviado. O prazo começou a correr.',
  reatribuir: 'Vistoria reatribuída.',
  registrarContestacao: 'Contestação registrada. Responda com um adendo ou com uma nova vistoria vinculada.',
}
/** As ações cujo desfecho depende do e-mail ao inquilino: o resultado dele fica na tela (`GestaoDesfechoEmail`). */
const ACOES_COM_EMAIL: readonly AcaoNaTela[] = ['publicar', 'publicarAdendo', 'reenviarEmail']

const desfechoEl = ref<HTMLElement | null>(null)
const geracaoExterna = ref(0)

async function agir(acao: AcaoNaTela, dados?: Record<string, unknown>) {
  if (!vistoria.value || ocupado.value) return
  // Ação com laudo por salvar perderia a edição: o servidor só vê o laudo gravado.
  if (sujo.value) return void toast.error('Salve o laudo antes de continuar.')
  ocupado.value = true
  try {
    const r = await store.vistorias.agir(vistoria.value.id, acao, vistoria.value.versao, dados)
    if (!r.ok) return void (await tratarFalha(r))
    aplicar(r.vistoria)
    folha.value = null
    motivo.value = ''
    if (acao === 'registrarContestacao') geracaoExterna.value++
    if (acao === 'publicarAdendo') {
      adendoPendente.value = []
      respondendo.value = false
    }
    if (!ACOES_COM_EMAIL.includes(acao)) return void toast.success(SUCESSO[acao])
    // O e-mail que não saiu não ganha toast de sucesso nem de erro: o desfecho fica na tela, com o motivo e o
    // Reenviar. O foco vai para ele porque quem publicou pela barra de baixo está longe do topo, onde ele nasce.
    if (ehVistoriaDaGestao(r.vistoria) && r.vistoria.prazoAte) toast.success(SUCESSO[acao])
    await nextTick()
    desfechoEl.value?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    desfechoEl.value?.focus({ preventScroll: true })
  } finally {
    ocupado.value = false
  }
}

function devolver() {
  erroMotivo.value = ''
  if (!motivo.value.trim()) return void (erroMotivo.value = 'Diga o que precisa ser refeito.')
  void agir('devolver', { motivo: motivo.value.trim() })
}
function abrirDevolver() {
  erroMotivo.value = ''
  folha.value = 'devolver'
}

/**
 * Registrar contestação por outro meio aparece sempre que a ação vale, sozinha ou não (`acoesDoPainel`): a caixa
 * antiga a escondia quando era a única ação, justamente com o prazo correndo e na aprovada por decurso.
 */
const itensDoLaudo = computed(() => vigente.value.ambientes.flatMap((a) => a.itens.map((i) => ({ id: i.id, rotulo: `${numeros.value.get(i.id)} ${i.nome}` }))))
const docsDaLocacao = computed(() =>
  gestao.value ? store.documentos.value.filter((d) => d.processoId === gestao.value!.locacaoId && !d.apagado && d.estado !== 'pendente') : [],
)
async function abrirContestacaoExterna() {
  folha.value = 'contestacao'
  if (gestao.value) await store.carregarDocumentos('locacao', gestao.value.locacaoId)
}

const podeReatribuir = computed(() => !!vistoria.value?.acoes.includes('reatribuir') && vistoriadores.value.length > 0)
function abrirTroca() {
  novoVistoriador.value = ''
  folha.value = 'trocar'
}
function reatribuir() {
  if (!novoVistoriador.value || novoVistoriador.value === gestao.value?.vistoriadorId) return
  void agir('reatribuir', { vistoriadorId: novoVistoriador.value })
}

/**
 * «Publicar adendo» não publica: guarda as correções e abre a folha com o resumo, que é a confirmação (no lugar do
 * `confirm()`). O editor continua montado atrás da folha e também ao sair da tela de resposta (`v-show`, não `v-if`):
 * «Voltar ao adendo» e «‹ Voltar à contestação» não perdem o que foi escrito. Só some quando a vistoria deixa de ser
 * contestada ou a resposta deixa de valer (vinculada criada).
 */
const adendoPendente = ref<CorrecaoItem[]>([])
const resumoDoAdendo = computed(() => itensDoResumoDoAdendo(laudo.value, adendoPendente.value))
function pedirConfirmacaoDoAdendo(correcoes: CorrecaoItem[]) {
  adendoPendente.value = correcoes
  folha.value = 'adendo'
}
const publicarAdendo = () => agir('publicarAdendo', { correcoes: adendoPendente.value })

/**
 * A resposta com adendo ocupa a tela inteira (editor por item), e a contestação fica a um «Voltar» de distância:
 * o editor embaixo da contestação, como era, empurrava as duas respostas para o fim de uma página de 20 itens.
 */
const respondendo = ref(false)
const editorDoAdendo = ref<{ focar(): void } | null>(null)
async function responderComAdendo() {
  respondendo.value = true
  await nextTick()
  editorDoAdendo.value?.focar()
}
function voltarDaResposta() {
  respondendo.value = false
}

/**
 * Com adendo, a tela mostra o laudo corrigido: é o que vale e o que o inquilino lê. O original continua no
 * banco e no PDF (seção «Adendos» com o antes e o porquê); a tela não o edita mais, então mostrar o vigente
 * não arrisca gravar o corrigido por cima do original.
 */
const vigente = computed(() => laudoVigente(laudo.value, gestao.value?.adendos ?? []))
const laudoNaTela = computed<LaudoVistoria>(() => (gestao.value?.adendos.length ? vigente.value : laudo.value))
const adendos = computed(() => (gestao.value ? linhasDosAdendos(laudo.value, gestao.value.adendos) : []))

const comDocumento = computed(() => (contestacao.value?.porOutroMeio?.documentoId ? ', com o documento nos arquivos da locação' : ''))

/** Contestação do ciclo atual, item a item, com o que o laudo diz ao lado: a gestão decide o adendo olhando os dois. */
const contestacao = computed(() => {
  const c = gestao.value && vistoria.value?.estado === 'contestada' ? contestacaoDoCiclo(gestao.value.eventos) : null
  if (!c) return null
  const itens = new Map(vigente.value.ambientes.flatMap((a) => a.itens).map((i) => [i.id, i]))
  const porId = new Map(midias.value.map((m) => [m.id, m]))
  return {
    enviadaEm: c.enviadaEm,
    porOutroMeio: c.porOutroMeio,
    itens: c.itens.map((ci) => {
      const item = itens.get(ci.itemId)
      const rotulo = item ? `${numeros.value.get(item.id)} ${item.nome}` : 'Item que não está mais no laudo'
      const fotosDoInquilino = ci.midiaIds.map((id) => porId.get(id)).filter((m): m is MidiaDaVistoria => !!m)
      return {
        itemId: ci.itemId,
        rotulo,
        // A linha do PDF sem o «Porta :» do começo, que o rótulo acima já diz.
        noLaudo: item ? linhaDoItem(item).slice(item.nome.length + 3) : '',
        telaDoItem: midiasDoItem(midias.value, ci.itemId, rotulo),
        texto: ci.texto,
        fotosDoInquilino,
        telaDoInquilino: fotosDoInquilino.map((m, k): MidiaNaTela => ({ id: m.id, tipo: m.tipo, mime: m.mime, legenda: `Foto do inquilino · ${rotulo} · ${k + 1} de ${fotosDoInquilino.length}` })),
      }
    }),
  }
})
/** Com a vinculada em campo, as duas respostas não andam juntas: o servidor recusa o adendo, e a tela nem o oferece. */
const respostas = computed(() => respostasDaContestada(vistoria.value?.acoes ?? [], gestao.value?.vinculadaId))
const respondeComAdendo = computed(() => respostas.value.responde)
const emContestada = computed(() => vistoria.value?.estado === 'contestada')
/** O que o inquilino disse de cada item: o editor mostra ao lado do campo, e a gestão responde com o argumento à vista. */
const contestadoPorItem = computed(() => Object.fromEntries((contestacao.value?.itens ?? []).map((i) => [i.itemId, i.texto])))

const vistoriadorDaVinculada = ref('')
watch(gestao, (g) => void (vistoriadorDaVinculada.value ||= g?.vistoriadorId ?? ''), { immediate: true })

/**
 * A outra resposta à contestação: o laudo é refeito em campo. Nasce como cópia do laudo vigente e a original
 * segue valendo até a nova ser publicada, quando vira «substituída»; por isso a folha fala do que NÃO muda já.
 */
async function criarVinculada(vistoriadorId: string) {
  const g = gestao.value
  if (!g || ocupado.value) return
  ocupado.value = true
  try {
    const r = await store.vistorias.criar({ locacaoId: g.locacaoId, tipo: g.tipo, vistoriadorId, origemId: g.id })
    // Fecha a folha antes do toast: ele nasce atrás do fundo do `<dialog>` modal, e o erro ficaria invisível.
    if (!r.ok) {
      folha.value = null
      return void toast.error(r.erro)
    }
    folha.value = null
    toast.success('Nova vistoria vinculada criada.')
    await navigateTo(`/gestao/vistorias/${r.vistoria.id}`)
  } finally {
    ocupado.value = false
  }
}

const atualizarLaudo = (l: LaudoVistoria) => {
  laudo.value = l
  sujo.value = true
}

// Avisa antes de sair com o laudo por salvar (trocar de página no menu descartaria a edição).
onBeforeRouteLeave(() => (sujo.value ? confirm('O laudo tem alterações não salvas. Sair mesmo assim?') : true))

const abertaEm = computed(() => (gestao.value ? inquilinoAbriu(gestao.value.eventos) : null))
const eventos = computed(() => [...(gestao.value?.eventos ?? [])].reverse())
const numeros = computed(() => numeracao(laudo.value))

// ---------------------------------------------------------------- revisão: decisão, filtros, navegação

/** Quem lê o laudo (revisão, publicada) ganha a barra de baixo; quem preenche usa a caixa de ações e o campo. */
const emLeitura = computed(() => !!vistoria.value && !vistoria.value.podeEditar)
const painel = computed(() => (vistoria.value ? acoesDoPainel(vistoria.value.acoes) : []))
const decide = computed(() => painel.value.includes('publicar') || painel.value.includes('devolver'))
const desfecho = computed(() => (gestao.value ? desfechoDoEmail(gestao.value) : null))
const resumo = computed(() => resumoParaPublicar(laudoNaTela.value, midias.value))
const verboCampo = computed(() => (vistoria.value ? verboDoCampo({ estado: vistoria.value.estado, progresso: progressoEmItens(laudo.value) }) : 'Iniciar no campo'))

/**
 * A frase da barra quando não há decisão a tomar. Com o prazo correndo, a vez é do inquilino: sem botão e sem
 * amarelo, porque Reenviar é bloqueado pela regra e qualquer botão ali pareceria o próximo passo.
 */
const situacao = computed(() => {
  const v = vistoria.value
  if (!v || decide.value) return ''
  if (desfecho.value?.tipo === 'enviado') return textoPrazoCorrendo(desfecho.value.prazoAte)
  if (desfecho.value) return ''
  if (['rascunho', 'devolvida', 'em_revisao'].includes(v.estado)) return 'Nada a fazer aqui agora: a vistoria está com outra pessoa.'
  if (v.estado === 'substituida') return 'Laudo substituído: o que vale é o da nova vistoria vinculada.'
  // Contestada, quem gere: com respostas, o cabeçalho já diz o que fazer; sem nenhuma ação a tela só diz isso,
  // porque o detalhe não traz a trava da locação e inventar o motivo (arquivada, fim do acesso) seria chute.
  if (v.estado === 'contestada' && gestao.value) return respostas.value.semAcao ? TEXTO_SEM_ACAO : ''
  if (v.estado === 'contestada') return 'Laudo contestado pelo inquilino: a resposta é por adendo ou por nova vistoria vinculada.'
  return 'Laudo publicado: só muda por adendo.'
})

const FILTROS: { valor: FiltroRevisao; rotulo: string }[] = [
  { valor: 'ruim', rotulo: 'Ruim' },
  { valor: 'nao_funciona', rotulo: 'Não funciona' },
  { valor: 'observacao', rotulo: 'Com observação' },
  { valor: 'nao_avaliado', rotulo: 'Não avaliado' },
  { valor: 'mudou', rotulo: 'Mudou desde a entrada' },
]
const filtros = ref<ReadonlySet<FiltroRevisao>>(new Set())
const comEntrada = computed(() => vistoria.value?.tipo === 'saida' && !!vistoria.value.entradaVigente)
const mudaram = computed<ReadonlySet<string>>(() => (comEntrada.value ? idsQueMudaram(vistoria.value!.entradaVigente!, laudoNaTela.value) : new Set()))
const todosOsItens = computed(() => laudoNaTela.value.ambientes.flatMap((a) => a.itens))
const passa = (i: LaudoVistoria['ambientes'][number]['itens'][number]) => itemPassa(i, filtros.value, mudaram.value)
const mostrando = computed(() => todosOsItens.value.filter(passa).length)
const opcoesDeFiltro = computed(() =>
  FILTROS.filter((f) => f.valor !== 'mudou' || comEntrada.value).map((f) => ({
    ...f,
    total: todosOsItens.value.filter((i) => itemPassa(i, new Set([f.valor]), mudaram.value)).length,
  })),
)
const rotulosAtivos = computed(() => FILTROS.filter((f) => filtros.value.has(f.valor)).map((f) => f.rotulo).join(', '))
function alternarFiltro(f: FiltroRevisao, ligado: boolean) {
  const s = new Set(filtros.value)
  if (ligado) s.add(f)
  else s.delete(f)
  filtros.value = s
}
// A folha aplica na hora (a contagem «Mostrando N de M» responde a cada toque) e «Voltar» desfaz: quem abriu só
// para conferir não pode sair com o laudo filtrado sem ter pedido.
let filtrosAntes: ReadonlySet<FiltroRevisao> = new Set()
function abrirFiltro() {
  filtrosAntes = filtros.value
  folha.value = 'filtrar'
}
function voltarDoFiltro() {
  filtros.value = filtrosAntes
  folha.value = null
}

const laudoEl = ref<HTMLElement | null>(null)
/** «Ver» na folha de Publicar: fecha, filtra pela exceção e leva ao começo do laudo, onde ela aparece. */
async function verDoPublicar(f: FiltroRevisao) {
  folha.value = null
  filtros.value = new Set([f])
  await nextTick()
  laudoEl.value?.scrollIntoView({ block: 'start', behavior: 'smooth' })
}

const editor = ref<{ abrirAmbiente(id: string): void } | null>(null)
const ambientesParaIr = computed(() => laudoNaTela.value.ambientes.filter((a) => !filtros.value.size || a.itens.some(passa)))
function irPara(e: Event) {
  const sel = e.target as HTMLSelectElement
  if (sel.value) editor.value?.abrirAmbiente(sel.value)
  sel.value = ''
}

const mais = ref<HTMLDetailsElement | null>(null)
const fecharMais = () => mais.value?.removeAttribute('open')

// ---------------------------------------------------------------- mídia

/** Mídias por item, já na forma do visualizador; a legenda leva a numeração «3.4 Chuveiro». */
const midiasPorItem = computed(() => {
  const r: Record<string, MidiaNaTela[]> = {}
  for (const i of todosOsItens.value) {
    const lista = midiasDoItem(midias.value, i.id, `${numeros.value.get(i.id) ?? ''} ${i.nome}`.trim())
    if (lista.length) r[i.id] = lista
  }
  return r
})

const urls = useUrlsDeMidia(async (midiaId) => {
  const r = await store.vistorias.urlMidia(id.value, midiaId)
  return r.ok ? r.url : null
})

/**
 * URL assinada vale 60 s e a saída tem dezenas de fotos: pedir todas ao abrir gastaria o 4G de quem revisa e
 * deixaria vencer as do fim antes de alguém rolar até lá. Pede por ambiente, quando ele chega perto da tela.
 * Só fotos: o vídeo mostra ▶ e pede a URL quando o visualizador abre.
 */
const fotosDoAmbiente = computed(
  () => new Map(laudoNaTela.value.ambientes.map((a) => [a.id, a.itens.flatMap((i) => (midiasPorItem.value[i.id] ?? []).filter((m) => m.tipo === 'foto').map((m) => m.id))])),
)
// Ambiente recolhido (modo edição, `<details>` fechado) não está «aberto»: chegar perto da tela não basta. Ele
// pede as fotos no `toggle`, quando alguém o abre.
const ambienteAberto = (el: Element) => !(el instanceof HTMLDetailsElement) || el.open
function pedirDoAmbiente(el: Element) {
  const ids = fotosDoAmbiente.value.get(el.id.replace('laudo-ambiente-', ''))
  if (ids?.length) void urls.pedir(ids)
}
function aoAlternarAmbiente(e: Event) {
  const el = e.target
  if (el instanceof HTMLDetailsElement && el.open && el.dataset.testid === 'laudo-ambiente') pedirDoAmbiente(el)
}
let observador: IntersectionObserver | null = null
function observarAmbientes() {
  observador?.disconnect()
  if (typeof IntersectionObserver === 'undefined') return
  observador = new IntersectionObserver(
    (entradas) => {
      for (const e of entradas) if (e.isIntersecting && ambienteAberto(e.target)) pedirDoAmbiente(e.target)
    },
    { rootMargin: '300px 0px' },
  )
  for (const el of laudoEl.value?.querySelectorAll('[data-testid="laudo-ambiente"]') ?? []) observador.observe(el)
}
watch([fotosDoAmbiente, filtros, () => vistoria.value?.podeEditar], () => void nextTick(observarAmbientes), { flush: 'post' })
// `toggle` não borbulha: o ouvinte na captura do contêiner pega o de qualquer ambiente, inclusive dos que nascem depois.
watch(laudoEl, (el, antes) => {
  antes?.removeEventListener('toggle', aoAlternarAmbiente, true)
  el?.addEventListener('toggle', aoAlternarAmbiente, true)
})
onBeforeUnmount(() => {
  observador?.disconnect()
  laudoEl.value?.removeEventListener('toggle', aoAlternarAmbiente, true)
})

// As miniaturas da contestação ficam no alto da tela: pede as URLs das que aparecem (as primeiras de cada lado),
// e não de todas, pelo mesmo motivo do pedido por ambiente: a URL vale 60 s e o 4G é de quem revisa.
// Chaveado no conjunto de ids: `contestacao` recalcula a cada mudança de `midias`, e pedir de novo URLs que já vieram
// só gastaria dados.
const idsParaMiniaturas = computed(() =>
  (contestacao.value?.itens ?? []).flatMap((i) => [...i.telaDoItem.slice(0, 5), ...i.telaDoInquilino.slice(0, 5)]).filter((m) => m.tipo === 'foto').map((m) => m.id),
)
watch(
  () => idsParaMiniaturas.value.join('|'),
  () => {
    if (idsParaMiniaturas.value.length) void urls.pedir(idsParaMiniaturas.value)
  },
  { immediate: true },
)

const naContestacao = computed(() => new Set(contestacao.value?.itens.flatMap((i) => i.fotosDoInquilino.map((m) => m.id)) ?? []))
const outras = computed(() => outrasMidias(midias.value, new Set(todosOsItens.value.map((i) => i.id)), naContestacao.value))

const visor = ref<{ midias: MidiaNaTela[]; inicial: number | null }>({ midias: [], inicial: null })
function abrirVisor(lista: MidiaNaTela[], indice: number) {
  visor.value = { midias: lista, inicial: indice }
  void urls.pedir(lista.map((m) => m.id))
}
const fecharVisor = () => (visor.value = { ...visor.value, inicial: null })

// A barra fixa cobre o fim do laudo; o espaçador tem a altura dela, que muda com a frase e os botões do estado.
const barra = ref<HTMLElement | null>(null)
const alturaBarra = ref(0)
let medidor: ResizeObserver | null = null
watch(barra, (el) => {
  medidor?.disconnect()
  if (!el || typeof ResizeObserver === 'undefined') return
  medidor = new ResizeObserver(() => (alturaBarra.value = el.offsetHeight))
  medidor.observe(el)
})
onBeforeUnmount(() => medidor?.disconnect())

/** Contestada sem nada a dizer nem a fazer: a barra não nasce vazia. */
const barraTem = computed(() => !emContestada.value || !!situacao.value || respostas.value.responde || painel.value.includes('registrarContestacao'))
const recolherLaudo = computed(() => emContestada.value && !!contestacao.value)

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

const btn =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] no-underline hover:bg-[var(--surface)] disabled:cursor-wait disabled:opacity-60'
const btnPrimario =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-[var(--gestao-amarelo)] px-4 font-bold text-[#17171a] no-underline hover:opacity-90 disabled:cursor-wait disabled:opacity-60'
const btnSubstituir =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--danger-line)] bg-[var(--paper)] px-4 font-bold text-[var(--danger)] hover:bg-[var(--danger-ghost)] disabled:cursor-wait disabled:opacity-60'
const link = 'inline-flex min-h-11 cursor-pointer items-center px-1 font-semibold text-[var(--ink)] underline underline-offset-3'
const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-controle)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ink)]'
const dt = 'text-[13px] font-bold text-[var(--ink-soft)]'
const opcao =
  'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--line-controle)] px-3.5 font-semibold has-[:checked]:border-[var(--ink)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2'
</script>

<template>
  <section class="[display:grid] gap-4">
    <div class="flex items-center justify-between gap-2">
      <NuxtLink to="/gestao/vistorias" class="inline-flex min-h-11 w-fit items-center font-semibold text-[var(--ink)]">‹ Vistorias</NuxtLink>
      <!-- No desktop, em leitura, o painel «Sua decisão» já leva o laudo para impressão e o histórico; quem preenche
           (gestor atribuído a si mesmo) não tem painel, e sem o menu ficaria sem os dois. -->
      <details v-if="vistoria" ref="mais" class="relative" :class="{ 'lg:hidden': emLeitura }" data-testid="vistoria-mais">
        <summary class="[display:grid] size-11 cursor-pointer list-none place-items-center rounded-[10px] border border-[var(--line-controle)] bg-[var(--paper)] text-[20px] font-bold [&::-webkit-details-marker]:hidden" aria-label="Mais opções">
          <span aria-hidden="true">⋯</span>
        </summary>
        <div class="absolute right-0 z-20 mt-1 [display:grid] min-w-56 gap-1 rounded-[12px] border border-[var(--line)] bg-[var(--paper)] p-2 shadow-lg">
          <a v-if="gestao" href="#vistoria-historico" class="flex min-h-11 items-center rounded-lg px-3 font-semibold text-[var(--ink)] no-underline hover:bg-[var(--surface)]" @click="fecharMais">Histórico</a>
          <NuxtLink :to="`/gestao/vistorias/${vistoria.id}/laudo`" class="flex min-h-11 items-center rounded-lg px-3 font-semibold text-[var(--ink)] no-underline hover:bg-[var(--surface)]" data-testid="vistoria-laudo-impressao" @click="fecharMais">
            Laudo para impressão
          </NuxtLink>
        </div>
      </details>
    </div>

    <p v-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]" data-testid="vistoria-erro">{{ erro }}</p>
    <div v-else-if="!vistoria" class="[display:grid] gap-2" aria-busy="true"><GestaoSkeletonCard v-for="n in 2" :key="n" /></div>

    <template v-else>
      <header class="[display:grid] gap-1">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Vistoria de {{ ROTULO_TIPO_VISTORIA[vistoria.tipo].toLowerCase() }}</h1>
          <GestaoVistoriaEstado :estado="vistoria.estado" />
        </div>
        <p class="m-0 text-[var(--ink-soft)]">
          {{ vistoria.imovel.endereco }} ·
          <NuxtLink v-if="gestao" :to="`/gestao/locacao/${vistoria.locacaoId}`" class="font-semibold text-[var(--ink)] underline">{{ vistoria.locacaoId }}</NuxtLink>
          <span v-else>{{ vistoria.locacaoId }}</span>
        </p>
        <p class="m-0 text-[14px] text-[var(--ink-soft)] tabular-nums" data-testid="vistoria-contagem">
          {{ plural(resumo.itens, 'item', 'itens') }} · {{ plural(resumo.fotos, 'foto', 'fotos') }} · {{ plural(resumo.videos, 'vídeo', 'vídeos') }}
        </p>
      </header>

      <p v-if="motivoDevolucao" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 text-[var(--danger)]" data-testid="vistoria-motivo-devolucao">
        <strong>Devolvida pela revisão:</strong> {{ motivoDevolucao }}
      </p>

      <!-- Depois de Publicar ou Reenviar, o foco vem para cá: é o resultado da ação de quem estava na barra de baixo. -->
      <div v-if="desfecho && gestao" ref="desfechoEl" tabindex="-1" class="scroll-mt-4 outline-none">
        <GestaoDesfechoEmail
          :desfecho="desfecho"
          :pode-reenviar="vistoria.acoes.includes('reenviarEmail')"
          :locacao-id="gestao.locacaoId"
          :ocupado="ocupado"
          @reenviar="agir('reenviarEmail')"
        />
      </div>

      <div class="[display:grid] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-5">
        <div class="[display:grid] min-w-0 gap-4">
          <p v-if="gestao" class="m-0 flex flex-wrap items-center gap-x-2" :class="{ 'lg:hidden': emLeitura }" data-testid="vistoria-vistoriador">
            <span><span class="text-[var(--ink-soft)]">Vistoriador:</span> <strong>{{ gestao.vistoriadorNome ?? '—' }}</strong></span>
            <button v-if="podeReatribuir" type="button" :class="link" aria-label="Trocar o vistoriador" aria-haspopup="dialog" data-testid="vistoria-trocar" @click="abrirTroca">Trocar</button>
          </p>

          <dl v-if="gestao?.publicadaEm && !contestacao" class="m-0 [display:grid] gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4 sm:grid-cols-3" data-testid="vistoria-resumo">
            <div><dt :class="dt">Publicada em</dt><dd class="m-0">{{ rotuloQuando(gestao.publicadaEm) }}</dd></div>
            <div>
              <dt :class="dt">Prazo do inquilino</dt>
              <dd class="m-0" data-testid="vistoria-prazo">{{ gestao.prazoAte ? `até ${rotuloQuando(gestao.prazoAte)}` : textoPrazoSemData(desfecho) }}</dd>
            </div>
            <div>
              <dt :class="dt">O inquilino abriu?</dt>
              <dd class="m-0" data-testid="vistoria-abriu">{{ abertaEm ? `Sim, em ${rotuloQuando(abertaEm)}` : 'Ainda não' }}</dd>
            </div>
          </dl>

          <!-- Quem preenche usa o campo (fila no aparelho, abre sem rede); aqui só se lê o que já subiu. Pelo
               `podeEditar`, e não pelo perfil: o servidor só o dá a quem está atribuído, e quem gere pode atribuir a
               vistoria a si mesmo. O amarelo é o verbo do campo, e não «Salvar laudo»: o lugar de preencher é o
               campo, e o salvar daqui é o conserto pontual de quem está no escritório. -->
          <div v-if="vistoria.podeEditar" class="flex flex-wrap items-center gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-3" data-testid="vistoria-acoes">
            <NuxtLink :to="`/gestao/vistorias/${vistoria.id}/campo`" :class="btnPrimario" data-testid="vistoria-campo">{{ verboCampo }}</NuxtLink>
            <button type="button" :class="btn" :disabled="ocupado || !sujo" data-testid="vistoria-salvar" @click="salvarLaudo">
              {{ sujo ? 'Salvar laudo' : 'Laudo salvo' }}
            </button>
            <button v-if="vistoria.acoes.includes('enviarRevisao')" type="button" :class="btn" :disabled="ocupado" data-testid="vistoria-enviar" @click="agir('enviarRevisao')">Enviar para revisão</button>
            <button v-if="vistoria.acoes.includes('publicar')" type="button" :class="btn" :disabled="ocupado" aria-haspopup="dialog" data-testid="vistoria-publicar" @click="folha = 'publicar'">Publicar</button>
          </div>

          <section v-if="contestacao && !respondendo" class="[display:grid] gap-3" aria-labelledby="vistoria-contestacao-titulo" data-testid="vistoria-contestacao">
            <div class="[display:grid] gap-1 rounded-[14px] border border-[var(--danger-line)] bg-[var(--paper)] p-4">
              <h2 id="vistoria-contestacao-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Contestação do inquilino</h2>
              <p class="m-0 font-semibold" data-testid="vistoria-contestada-texto">{{ TEXTO_CONTESTADA_LISTA }}</p>
              <p class="m-0 text-[14px] text-[var(--ink-soft)]">
                <template v-if="contestacao.porOutroMeio">Recebida {{ contestacao.porOutroMeio.meio }} em {{ rotuloQuando(contestacao.enviadaEm) }} e registrada por {{ contestacao.porOutroMeio.registradaPor }}{{ comDocumento }}.</template>
                <template v-else>Enviada em {{ rotuloQuando(contestacao.enviadaEm) }}.</template>
                <template v-if="gestao?.prazoAte"> Prazo de ciência original: até {{ rotuloQuando(gestao.prazoAte) }}.</template>
              </p>
              <p v-if="contestacao.itens.length" class="m-0 text-[14px] font-bold tabular-nums">{{ textoItensContestados(contestacao.itens.length) }}</p>
            </div>
            <p v-if="!contestacao.itens.length" class="m-0 text-[var(--ink-soft)]">A contestação chegou sem os itens. Veja o histórico.</p>
            <article v-for="ci in contestacao.itens" :key="ci.itemId" class="[display:grid] gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-3 md:grid-cols-2" data-testid="vistoria-contestacao-item">
              <h3 class="m-0 font-bold md:col-span-2">{{ ci.rotulo }}</h3>
              <div class="[display:grid] content-start gap-2">
                <p class="m-0 text-[13px] font-bold text-[var(--ink-soft)]">No laudo</p>
                <p class="m-0">{{ ci.noLaudo || '—' }}</p>
                <GestaoMiniaturas :midias="ci.telaDoItem" :url="urls.url" @abrir="(i) => abrirVisor(ci.telaDoItem, i)" @repetir="(id) => void urls.repetir(id)" />
              </div>
              <div class="[display:grid] content-start gap-2">
                <p class="m-0 text-[13px] font-bold text-[var(--ink-soft)]">O inquilino diz</p>
                <p class="m-0 whitespace-pre-line">«{{ ci.texto }}»</p>
                <GestaoMiniaturas :midias="ci.telaDoInquilino" :url="urls.url" @abrir="(i) => abrirVisor(ci.telaDoInquilino, i)" @repetir="(id) => void urls.repetir(id)" />
              </div>
            </article>
          </section>

          <p v-if="gestao?.origemId" class="m-0 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2" data-testid="vistoria-e-vinculada">
            Esta vistoria refaz uma vistoria contestada pelo inquilino. Publicada, ela substitui a original.
            <NuxtLink :to="`/gestao/vistorias/${gestao.origemId}`" class="font-semibold text-[var(--ink)] underline">Abrir a original</NuxtLink>
          </p>
          <p v-if="gestao?.vinculadaId" class="m-0 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2" data-testid="vistoria-tem-vinculada">
            {{ vistoria.estado === 'substituida' ? 'Substituída pela nova vistoria vinculada.' : 'Há uma nova vistoria vinculada em andamento: esta continua valendo até ela ser publicada.' }}
            <NuxtLink :to="`/gestao/vistorias/${gestao.vinculadaId}`" class="font-semibold text-[var(--ink)] underline">Abrir a nova vistoria</NuxtLink>
          </p>

          <div v-if="emContestada && respondeComAdendo && gestao" v-show="respondendo" class="[display:grid] gap-3">
            <button type="button" :class="link" class="w-fit" data-testid="adendo-voltar" @click="voltarDaResposta">‹ Voltar à contestação</button>
            <GestaoAdendoEditor
              ref="editorDoAdendo"
              :original="laudo"
              :vigente="vigente"
              :sugeridos="contestacao?.itens.map((i) => i.itemId) ?? []"
              :contestado="contestadoPorItem"
              :ocupado="ocupado"
              @publicar="pedirConfirmacaoDoAdendo"
            />
          </div>

          <section v-if="adendos.length" class="[display:grid] gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="vistoria-adendos-titulo" data-testid="vistoria-adendos">
            <h2 id="vistoria-adendos-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Adendos publicados</h2>
            <p class="m-0 text-[var(--ink-soft)]">O laudo abaixo já inclui o adendo. O original fica guardado e sai no PDF.</p>
            <div v-for="a in adendos" :key="a.numero" class="[display:grid] gap-1">
              <h3 class="m-0 font-bold">Adendo {{ a.numero }} · {{ rotuloQuando(a.publicadoEm) }}</h3>
              <ul class="m-0 [display:grid] gap-1 pl-5">
                <li v-for="(i, n) in a.itens" :key="n"><strong>{{ i.item }}:</strong> {{ i.mudancas }}. <em>Por quê:</em> {{ i.justificativa }}</li>
              </ul>
            </div>
          </section>

          <!-- Recolhida acima do laudo: o «Na entrada: …» de cada item já responde à pergunta da revisão; a lista
               inteira só serve para o item removido e para o resumo, e aberta empurrava o laudo para baixo. -->
          <details v-if="vistoria.tipo === 'saida' && vistoria.entradaVigente && !respondendo" class="group rounded-[14px] border border-[var(--line)] bg-[var(--paper)]" data-testid="vistoria-comparar">
            <summary class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-bold [&::-webkit-details-marker]:hidden">
              <span class="flex-1">Comparar com a entrada · {{ plural(mudaram.size, 'mudou', 'mudaram') }}</span>
              <span class="transition-transform group-open:rotate-180" aria-hidden="true">▾</span>
            </summary>
            <div class="border-t border-[var(--line)] p-2">
              <GestaoComparacaoVistoria :entrada="vistoria.entradaVigente" :saida="laudoNaTela" :entrada-id="gestao?.entradaId" :ocorrencias="gestao?.ocorrencias" />
            </div>
          </details>

          <div v-if="emLeitura && filtros.size && !emContestada" class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[12px] border border-[var(--line-controle)] bg-[var(--paper)] px-3 py-1" data-testid="vistoria-filtro-ativo">
            <p role="status" class="m-0 flex-1 font-semibold">Mostrando {{ mostrando }} de {{ plural(todosOsItens.length, 'item', 'itens') }} · {{ rotulosAtivos }}</p>
            <button type="button" :class="link" @click="filtros = new Set()">Limpar filtro</button>
          </div>

          <component :is="recolherLaudo ? 'details' : 'div'" v-if="!respondendo" :class="recolherLaudo ? 'group rounded-[14px] border border-[var(--line)] bg-[var(--paper)]' : ''" data-testid="vistoria-laudo-bloco">
            <summary v-if="recolherLaudo" class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-bold [&::-webkit-details-marker]:hidden" data-testid="vistoria-laudo-recolhido">
              <span class="flex-1">Laudo inteiro · {{ plural(todosOsItens.length, 'item', 'itens') }}</span>
              <span class="transition-transform group-open:rotate-180" aria-hidden="true">▾</span>
            </summary>
          <div ref="laudoEl" class="scroll-mt-4" :class="recolherLaudo ? 'border-t border-[var(--line)] p-2' : ''" id="vistoria-laudo">
            <GestaoLaudoEditor
              ref="editor"
              :model-value="laudoNaTela"
              :editavel="vistoria.podeEditar"
              :entrada="vistoria.entradaVigente"
              :midias="midiasPorItem"
              :url="urls.url"
              :filtros="filtros"
              :mudaram="mudaram"
              @update:model-value="atualizarLaudo"
              @abrir-midia="abrirVisor"
              @repetir-midia="(id: string) => void urls.repetir(id)"
            />
          </div>
          </component>
          <p v-if="!midias.length && !respondendo" class="m-0 text-[var(--ink-soft)]" data-testid="vistoria-sem-midias">Nenhuma foto ou vídeo ainda. O vistoriador envia pelo celular, no campo.</p>

          <!-- O que não abre em nenhum item: a prova do inquilino na contestação continua aqui depois do adendo, do
               aceite e do decurso, quando o bloco da contestação já saiu da tela. -->
          <section v-if="emLeitura && outras.length && !respondendo" class="[display:grid] gap-1 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="vistoria-outras-titulo" data-testid="vistoria-outras-midias">
            <h2 id="vistoria-outras-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Outras mídias</h2>
            <ul class="m-0 [display:grid] list-none gap-0 p-0">
              <li v-for="(m, k) in outras" :key="m.id">
                <button type="button" :class="link" class="text-left" aria-haspopup="dialog" @click="abrirVisor(outras, k)">
                  {{ m.tipo === 'video' ? 'Vídeo' : 'Foto' }} · {{ m.legenda }}
                </button>
              </li>
            </ul>
          </section>

          <section v-if="gestao && !respondendo" id="vistoria-historico" class="scroll-mt-4 [display:grid] gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="vistoria-hist-titulo">
            <h2 id="vistoria-hist-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Histórico</h2>
            <ol class="m-0 [display:grid] list-none gap-2 p-0" data-testid="vistoria-eventos">
              <li v-for="e in eventos" :key="e.id" class="[display:grid] gap-0.5 border-l-[3px] border-[var(--line-2)] pl-3">
                <span>{{ rotuloEvento(e) }}</span>
                <span class="text-[13px] text-[var(--ink-soft)]">{{ rotuloQuando(e.criadoEm) }} · {{ e.ator.nome }}</span>
              </li>
            </ol>
          </section>
        </div>

        <!-- Desktop: as mesmas ações da barra de baixo, num painel que acompanha a rolagem ao lado do laudo. -->
        <aside
          v-if="emLeitura"
          class="hidden gap-4 self-start rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4 lg:sticky lg:top-0 lg:[display:grid]"
          aria-labelledby="vistoria-decisao-titulo"
          data-testid="vistoria-painel"
        >
          <h2 id="vistoria-decisao-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Sua decisão</h2>
          <p v-if="situacao" class="m-0 font-semibold" data-testid="vistoria-situacao-painel">{{ situacao }}</p>
          <div v-if="emContestada && respostas.responde && !respondendo" class="[display:grid] gap-2">
            <button type="button" :class="btnPrimario" :disabled="ocupado" data-testid="vistoria-painel-adendo" @click="responderComAdendo">Responder com adendo</button>
            <button type="button" :class="btnSubstituir" :disabled="ocupado" aria-haspopup="dialog" data-testid="vistoria-painel-substituir" @click="folha = 'substituir'">Substituir por nova vistoria</button>
          </div>
          <p v-if="painel.includes('publicar')" class="m-0 text-[14px] text-[var(--ink-soft)]">{{ TEXTO_PUBLICAR }}</p>
          <div v-if="decide" class="[display:grid] gap-2">
            <button v-if="painel.includes('publicar')" type="button" :class="btnPrimario" :disabled="ocupado" aria-haspopup="dialog" data-testid="vistoria-painel-publicar" @click="folha = 'publicar'">Publicar</button>
            <button v-if="painel.includes('devolver')" type="button" :class="btn" :disabled="ocupado" aria-haspopup="dialog" data-testid="vistoria-painel-devolver" @click="abrirDevolver">Devolver ao vistoriador</button>
          </div>
          <button v-if="painel.includes('registrarContestacao')" type="button" :class="link" class="text-left" aria-haspopup="dialog" data-testid="vistoria-painel-contestacao-externa" @click="abrirContestacaoExterna">
            Registrar contestação recebida por outro meio
          </button>

          <fieldset v-if="!emContestada" class="m-0 [display:grid] min-w-0 gap-1 border-t border-[var(--line)] p-0 pt-3">
            <legend class="float-left mb-1 p-0 text-[13px] font-bold tracking-wide text-[var(--ink-soft)] uppercase">Mostrar só</legend>
            <label v-for="f in opcoesDeFiltro" :key="f.valor" class="flex min-h-9 cursor-pointer items-center gap-2.5 font-semibold">
              <input type="checkbox" class="size-5 accent-[var(--ink)]" :checked="filtros.has(f.valor)" @change="alternarFiltro(f.valor, ($event.target as HTMLInputElement).checked)" />
              {{ f.rotulo }}
              <span class="ml-auto tabular-nums" aria-hidden="true">{{ f.total }}</span>
              <span class="sr-only">, {{ f.total }}</span>
            </label>
          </fieldset>
          <label v-if="!emContestada" class="[display:grid] gap-1 text-[14px] font-semibold">
            Ir para
            <select :class="campo" value="" data-testid="vistoria-painel-ir" @change="irPara">
              <option value="">Escolha o ambiente…</option>
              <option v-for="a in ambientesParaIr" :key="a.id" :value="a.id">{{ numeros.get(a.id) }} · {{ a.nome }}</option>
            </select>
          </label>

          <div class="[display:grid] gap-1 border-t border-[var(--line)] pt-3">
            <p v-if="gestao" class="m-0 flex flex-wrap items-center gap-x-2">
              <span><span class="text-[var(--ink-soft)]">Vistoriador:</span> <strong>{{ gestao.vistoriadorNome ?? '—' }}</strong></span>
              <button v-if="podeReatribuir" type="button" :class="link" aria-label="Trocar o vistoriador" aria-haspopup="dialog" @click="abrirTroca">Trocar</button>
            </p>
            <NuxtLink :to="`/gestao/vistorias/${vistoria.id}/laudo`" :class="link" class="w-fit" data-testid="vistoria-laudo-impressao-painel">Laudo para impressão</NuxtLink>
            <a v-if="gestao" href="#vistoria-historico" :class="link" class="w-fit">Ver histórico</a>
          </div>
        </aside>
      </div>

      <!-- Celular: filtrar, navegar e decidir na zona do polegar. Com o laudo de 67 itens, Publicar no topo ficava a
           19.000 px de quem acabou de conferir o último ambiente. -->
      <template v-if="emLeitura && barraTem && !respondendo">
        <div aria-hidden="true" class="lg:hidden" :style="{ height: `${alturaBarra}px` }" />
        <div
          ref="barra"
          role="region"
          aria-label="Filtrar, navegar e decidir"
          class="fixed inset-x-0 bottom-0 z-20 [display:grid] gap-2 border-t border-[var(--line-2)] bg-[var(--paper)] px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:left-58 lg:hidden"
          data-testid="vistoria-barra"
        >
          <p v-if="situacao" class="m-0 text-[15px] font-semibold" data-testid="vistoria-somente-leitura">{{ situacao }}</p>
          <div v-if="!emContestada" class="flex gap-2">
            <button type="button" :class="btn" class="flex-1" aria-haspopup="dialog" data-testid="vistoria-filtrar" @click="abrirFiltro">
              Filtrar{{ filtros.size ? ` · ${filtros.size}` : '' }} <span class="ml-1" aria-hidden="true">▴</span>
            </button>
            <label class="flex-[1.5]">
              <span class="sr-only">Ir para ambiente</span>
              <select :class="campo" class="font-bold" value="" data-testid="vistoria-ir-ambiente" @change="irPara">
                <option value="">Ir para ambiente</option>
                <option v-for="a in ambientesParaIr" :key="a.id" :value="a.id">{{ numeros.get(a.id) }} · {{ a.nome }}</option>
              </select>
            </label>
          </div>
          <div v-if="decide" class="flex gap-2">
            <button v-if="painel.includes('devolver')" type="button" :class="btn" class="flex-1" :disabled="ocupado" aria-haspopup="dialog" data-testid="vistoria-devolver" @click="abrirDevolver">Devolver</button>
            <button v-if="painel.includes('publicar')" type="button" :class="btnPrimario" class="flex-1" :disabled="ocupado" aria-haspopup="dialog" data-testid="vistoria-publicar" @click="folha = 'publicar'">Publicar</button>
          </div>
          <!-- Contestada: o amarelo é o adendo, e Substituir é contornado em vermelho (irreversível, não é o caminho padrão). -->
          <div v-if="emContestada && respostas.responde" class="[display:grid] gap-2">
            <button type="button" :class="btnPrimario" :disabled="ocupado" data-testid="vistoria-adendo" @click="responderComAdendo">Responder com adendo</button>
            <button type="button" :class="btnSubstituir" :disabled="ocupado" aria-haspopup="dialog" data-testid="vistoria-substituir" @click="folha = 'substituir'">Substituir por nova vistoria</button>
          </div>
          <button v-if="painel.includes('registrarContestacao')" type="button" :class="link" class="text-left" aria-haspopup="dialog" data-testid="vistoria-contestacao-externa" @click="abrirContestacaoExterna">
            Registrar contestação recebida por outro meio
          </button>
        </div>
      </template>

      <GestaoPublicarFolha :aberta="folha === 'publicar'" :resumo="resumo" :ocupado="ocupado" @fechar="folha = null" @confirmar="agir('publicar')" @ver="verDoPublicar" />

      <GestaoFolha :aberta="folha === 'adendo'" titulo="Publicar o adendo?" @fechar="folha = null">
        <div class="[display:grid] gap-4 text-[15px]" data-testid="adendo-folha">
          <section class="[display:grid] gap-1" aria-labelledby="adendo-folha-itens">
            <h3 id="adendo-folha-itens" class="m-0 text-[13px] font-bold tracking-wide text-[var(--ink-soft)] uppercase">Itens no adendo · {{ resumoDoAdendo.length }}</h3>
            <ul class="m-0 [display:grid] list-none gap-1 p-0">
              <li v-for="r in resumoDoAdendo" :key="r.item"><strong>{{ r.item }}</strong> · {{ r.mudancas }}</li>
            </ul>
          </section>
          <p class="m-0">{{ TEXTO_ADENDO }}</p>
        </div>
        <template #acoes>
          <button type="button" :class="btn" @click="folha = null">Voltar ao adendo</button>
          <button type="button" :class="btnPrimario" :disabled="ocupado" :aria-busy="ocupado" data-testid="adendo-confirmar" @click="publicarAdendo">Publicar adendo e avisar o inquilino</button>
        </template>
      </GestaoFolha>

      <GestaoSubstituirFolha v-if="respostas.responde" :aberta="folha === 'substituir'" :vistoriadores="vistoriadores" :inicial="vistoriadorDaVinculada" :ocupado="ocupado" @fechar="folha = null" @confirmar="criarVinculada" />

      <GestaoFolha :aberta="folha === 'devolver'" titulo="Devolver ao vistoriador" @fechar="folha = null">
        <form id="vistoria-devolver-form" class="[display:grid] gap-2" novalidate @submit.prevent="devolver">
          <label class="[display:grid] gap-1 font-semibold">
            O que precisa ser refeito
            <textarea
              v-model="motivo"
              rows="4"
              maxlength="1000"
              required
              :class="campo"
              class="py-2"
              aria-describedby="vistoria-motivo-nota"
              :aria-invalid="!!erroMotivo"
              data-testid="vistoria-motivo"
            />
          </label>
          <p id="vistoria-motivo-nota" class="m-0 text-[14px] text-[var(--ink-soft)]">
            {{ gestao?.vistoriadorNome ?? 'O vistoriador' }} vê a vistoria como Devolvida na lista e lê este motivo ao abrir no campo.
          </p>
          <p v-if="erroMotivo" role="alert" class="m-0 font-bold text-[var(--danger)]">{{ erroMotivo }}</p>
        </form>
        <template #acoes>
          <button type="button" :class="btn" @click="folha = null">Voltar</button>
          <button type="submit" form="vistoria-devolver-form" :class="btn" :disabled="ocupado" :aria-busy="ocupado" data-testid="vistoria-devolver-confirmar">Devolver ao vistoriador</button>
        </template>
      </GestaoFolha>

      <GestaoFolha :aberta="folha === 'filtrar'" titulo="Filtrar" @fechar="voltarDoFiltro">
        <div class="[display:grid] gap-3">
          <fieldset class="m-0 [display:grid] min-w-0 gap-1.5 border-0 p-0">
            <legend class="mb-1 p-0 text-[13px] font-bold tracking-wide text-[var(--ink-soft)] uppercase">Mostrar só os itens</legend>
            <label v-for="f in opcoesDeFiltro" :key="f.valor" :class="opcao">
              <input type="checkbox" class="size-5 accent-[var(--ink)]" :checked="filtros.has(f.valor)" :data-testid="`vistoria-filtro-${f.valor}`" @change="alternarFiltro(f.valor, ($event.target as HTMLInputElement).checked)" />
              {{ f.rotulo }}
              <span class="ml-auto tabular-nums" aria-hidden="true">{{ f.total }}</span>
              <span class="sr-only">, {{ f.total }}</span>
            </label>
          </fieldset>
          <p role="status" class="m-0 text-[14px] text-[var(--ink-soft)]">Mostrando {{ mostrando }} de {{ plural(todosOsItens.length, 'item', 'itens') }}</p>
        </div>
        <template #acoes>
          <button type="button" :class="btn" @click="voltarDoFiltro">Voltar</button>
          <button
            type="button"
            class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-[var(--ink)] px-5 font-bold text-[var(--paper)]"
            data-testid="vistoria-filtro-aplicar"
            @click="folha = null"
          >
            {{ filtros.size ? `Mostrar ${plural(mostrando, 'item', 'itens')}` : `Mostrar os ${plural(todosOsItens.length, 'item', 'itens')}` }}
          </button>
        </template>
      </GestaoFolha>

      <GestaoFolha v-if="podeReatribuir" :aberta="folha === 'trocar'" titulo="Trocar o vistoriador" @fechar="folha = null">
        <fieldset class="m-0 [display:grid] min-w-0 gap-1.5 border-0 p-0" data-testid="vistoria-reatribuir-form">
          <legend class="mb-1 p-0 text-[13px] font-bold tracking-wide text-[var(--ink-soft)] uppercase">Quem vai a campo</legend>
          <label v-for="v in vistoriadores" :key="v.id" :class="opcao" class="has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
            <input v-model="novoVistoriador" type="radio" name="vistoria-reatribuir" :value="v.id" class="size-5 accent-[var(--ink)]" :disabled="v.id === gestao?.vistoriadorId" />
            {{ v.nome }}
            <span v-if="v.id === gestao?.vistoriadorId" class="ml-auto text-[13px] text-[var(--ink-soft)]">atual</span>
          </label>
        </fieldset>
        <template #acoes>
          <button type="button" :class="btn" @click="folha = null">Voltar</button>
          <button type="button" :class="btn" :disabled="ocupado || !novoVistoriador" data-testid="vistoria-reatribuir" @click="reatribuir">Trocar vistoriador</button>
        </template>
      </GestaoFolha>

      <!-- A folha some junto com a ação (o inquilino contestou pelo portal com ela aberta, e o 409 recarregou a tela):
           enviar o preenchido só para ouvir «não vale» é pior que fechar. -->
      <GestaoContestacaoExterna
        :key="geracaoExterna"
        :aberta="folha === 'contestacao' && painel.includes('registrarContestacao')"
        :itens="itensDoLaudo"
        :documentos="docsDaLocacao"
        :ocupado="ocupado"
        @fechar="folha = null"
        @registrar="(d) => agir('registrarContestacao', { ...d })"
      />

      <GestaoVisualizadorMidia :midias="visor.midias" :inicial="visor.inicial" :url="urls.url" @fechar="fecharVisor" @renovar="(m) => void urls.renovar(m)" />
    </template>
  </section>
</template>
