<script setup lang="ts">
import { instanteDoRelogio, rotuloQuando } from '../../../../../domain/fuso'
import type { CorrecaoItem, LaudoVistoria } from '../../../../../domain/types'
import { laudoVigente } from '../../../../../domain/vistoria-laudo'
import { linhaDoItem, linhasDosAdendos, numeracao } from '../../../../../domain/vistoria-modelo'
import {
  contestacaoDoCiclo,
  ehVistoriaDaGestao,
  inquilinoAbriu,
  rotuloEvento,
  ROTULO_TIPO_VISTORIA,
  temAcaoNaCaixa,
  type AcaoNaTela,
  type MidiaDaVistoria,
  type VistoriaDaSessao,
  type Vistoriador,
} from '../../../../../domain/vistoria-respostas'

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
const devolvendo = ref(false)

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
  // Reatribuir e a nova vinculada (que nasce na contestada, junto do adendo) pedem a lista de vistoriadores.
  if (r.vistoria.acoes.includes('reatribuir') || r.vistoria.acoes.includes('publicarAdendo')) {
    const vs = await store.vistorias.vistoriadores()
    if (vs.ok) vistoriadores.value = vs.vistoriadores
  }
}
onMounted(carregar)

/** 409 de versão: outra pessoa (ou o aparelho do vistoriador) gravou. Recarrega para a próxima tentativa valer. */
async function tratarFalha(r: { erro: string; conflito?: boolean }) {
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
  publicarAdendo: 'Adendo publicado. O inquilino recebe o laudo corrigido para nova ciência.',
  reenviarEmail: 'E-mail reenviado. O prazo começou a correr.',
  reatribuir: 'Vistoria reatribuída.',
  registrarContestacao: 'Contestação registrada. Responda com um adendo ou com uma nova vistoria vinculada.',
}

async function agir(acao: AcaoNaTela, dados?: Record<string, unknown>) {
  if (!vistoria.value || ocupado.value) return
  // Ação com laudo por salvar perderia a edição: o servidor só vê o laudo gravado.
  if (sujo.value) return void toast.error('Salve o laudo antes de continuar.')
  if (acao === 'publicar' && !confirm('Publicar envia o laudo ao inquilino e abre o prazo de ciência. Depois disso, só adendo muda o laudo. Publicar?')) return
  if (acao === 'publicarAdendo' && !confirm('O adendo fica no laudo para sempre e o inquilino recebe o laudo corrigido com um novo prazo de ciência. Publicar o adendo?')) return
  ocupado.value = true
  try {
    const r = await store.vistorias.agir(vistoria.value.id, acao, vistoria.value.versao, dados)
    if (!r.ok) return void (await tratarFalha(r))
    aplicar(r.vistoria)
    devolvendo.value = false
    motivo.value = ''
    if (acao === 'registrarContestacao') limparExterna()
    toast.success(SUCESSO[acao])
    // Publicar pode ter falhado só no e-mail: a vistoria vale, mas o prazo não abriu. A gestão precisa saber.
    if ((acao === 'publicar' || acao === 'publicarAdendo') && ehVistoriaDaGestao(r.vistoria) && !r.vistoria.prazoAte) toast.error('O e-mail ao inquilino não saiu. Veja o histórico e reenvie.')
  } finally {
    ocupado.value = false
  }
}

function devolver() {
  if (!motivo.value.trim()) return void toast.error('Diga o que precisa ser refeito.')
  void agir('devolver', { motivo: motivo.value.trim() })
}

/**
 * Contestação que chegou fora da Área do Cliente (carta no balcão, e-mail à imobiliária). Sem este lançamento ela
 * não existia para o sistema: o decurso aprovava o laudo por cima de uma contestação feita no prazo. A data é a
 * de RECEBIMENTO, e é por ela que o servidor decide se ainda estava no prazo; o anexo é escolhido entre os
 * documentos já enviados da locação (a carta digitalizada sobe pela tela de documentos, como qualquer outro).
 */
const MEIOS = [
  { valor: 'presencial', rotulo: 'Entregue em mãos' },
  { valor: 'escrito', rotulo: 'Carta ou documento escrito' },
  { valor: 'email', rotulo: 'E-mail à imobiliária' },
  { valor: 'outro', rotulo: 'Outro meio' },
]
const lancando = ref(false)
const externa = ref({ recebidaEm: '', meio: '', documentoId: '', itens: [{ itemId: '', texto: '' }] })
function limparExterna() {
  lancando.value = false
  externa.value = { recebidaEm: '', meio: '', documentoId: '', itens: [{ itemId: '', texto: '' }] }
}
const itensDoLaudo = computed(() => vigente.value.ambientes.flatMap((a) => a.itens.map((i) => ({ id: i.id, rotulo: `${numeros.value.get(i.id)} ${i.nome}` }))))
const docsDaLocacao = computed(() =>
  gestao.value ? store.documentos.value.filter((d) => d.processoId === gestao.value!.locacaoId && !d.apagado && d.estado !== 'pendente') : [],
)
// O botão some quando a ação deixa de valer (o inquilino contestou pelo portal enquanto o formulário estava
// aberto, e o 409 recarregou a tela): o formulário preenchido some junto, em vez de enviar para ouvir «não vale».
const formExternaAberto = computed(() => lancando.value && !!vistoria.value?.acoes.includes('registrarContestacao'))
async function abrirLancamento() {
  lancando.value = !lancando.value
  if (lancando.value && gestao.value) await store.carregarDocumentos('locacao', gestao.value.locacaoId)
}
function registrarContestacaoExterna() {
  const e = externa.value
  const recebidaEm = instanteDoRelogio(e.recebidaEm)
  if (!recebidaEm) return void toast.error('Informe quando a contestação foi recebida.')
  if (!e.meio) return void toast.error('Informe como a contestação chegou.')
  const itens = e.itens.filter((i) => i.itemId || i.texto.trim())
  if (!itens.length || itens.some((i) => !i.itemId || !i.texto.trim())) return void toast.error('Escolha o item e descreva o que foi contestado em cada linha.')
  if (new Set(itens.map((i) => i.itemId)).size !== itens.length) return void toast.error('Cada item aparece uma vez só na contestação.')
  // O horário que vai para o histórico, já no fuso do painel: quem digita de outro fuso confere antes de gravar.
  if (!confirm(`Recebida em ${rotuloQuando(recebidaEm.toISOString())} (horário de Campo Grande). A vistoria passa a contestada e a contestação fica no histórico com o seu nome. Registrar?`)) return
  void agir('registrarContestacao', {
    recebidaEm: recebidaEm.toISOString(),
    meio: e.meio,
    itens: itens.map((i) => ({ itemId: i.itemId, texto: i.texto.trim() })),
    ...(e.documentoId ? { documentoId: e.documentoId } : {}),
  })
}

const podeReatribuir = computed(() => !!vistoria.value?.acoes.includes('reatribuir') && vistoriadores.value.length > 0)
function reatribuir() {
  if (!novoVistoriador.value || novoVistoriador.value === gestao.value?.vistoriadorId) return
  void agir('reatribuir', { vistoriadorId: novoVistoriador.value })
}

const publicarAdendo = (correcoes: CorrecaoItem[]) => agir('publicarAdendo', { correcoes })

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
      return {
        itemId: ci.itemId,
        rotulo: item ? `${numeros.value.get(item.id)} ${item.nome}` : 'Item que não está mais no laudo',
        // A linha do PDF sem o «Porta :» do começo, que o rótulo acima já diz.
        noLaudo: item ? linhaDoItem(item).slice(item.nome.length + 3) : '',
        fotosDoItem: midias.value.filter((m) => m.alvoTipo === 'item' && m.alvoId === ci.itemId && m.confirmada),
        texto: ci.texto,
        fotosDoInquilino: ci.midiaIds.map((id) => porId.get(id)).filter((m): m is MidiaDaVistoria => !!m),
      }
    }),
  }
})
const podeAdendo = computed(() => !!vistoria.value?.acoes.includes('publicarAdendo'))
/** Com a vinculada em campo, as duas respostas não andam juntas: o servidor recusa o adendo, e a tela nem o oferece. */
const respondeComAdendo = computed(() => podeAdendo.value && !gestao.value?.vinculadaId)

const vistoriadorDaVinculada = ref('')
watch(gestao, (g) => void (vistoriadorDaVinculada.value ||= g?.vistoriadorId ?? ''), { immediate: true })

/**
 * A outra resposta à contestação: o laudo é refeito em campo. Nasce como cópia do laudo vigente e a original
 * segue valendo até a nova ser publicada, quando vira «substituída»; por isso o confirm fala do que NÃO muda já.
 */
async function criarVinculada() {
  const g = gestao.value
  if (!g || ocupado.value) return
  if (!vistoriadorDaVinculada.value) return void toast.error('Escolha o vistoriador da nova vistoria.')
  if (!confirm('A nova vistoria começa do laudo atual e vai a campo. Esta continua valendo até a nova ser publicada, e enquanto isso não recebe adendo. Criar?')) return
  ocupado.value = true
  try {
    const r = await store.vistorias.criar({ locacaoId: g.locacaoId, tipo: g.tipo, vistoriadorId: vistoriadorDaVinculada.value, origemId: g.id })
    if (!r.ok) return void toast.error(r.erro)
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

/** Mídias por item, para o editor mostrar a contagem; a lista abaixo leva a numeração «1.1». */
const contagem = computed(() => {
  const c: Record<string, number> = {}
  for (const m of midias.value) if (m.confirmada) c[m.alvoId] = (c[m.alvoId] ?? 0) + 1
  return c
})
const numeros = computed(() => numeracao(laudo.value))
const nomeDoAlvo = (alvoId: string) => {
  for (const a of laudo.value.ambientes) for (const i of a.itens) if (i.id === alvoId) return `${numeros.value.get(i.id)} - ${i.nome.toUpperCase()}`
  return 'Outro'
}
async function abrirMidia(m: MidiaDaVistoria) {
  if (!vistoria.value) return
  const r = await store.vistorias.urlMidia(vistoria.value.id, m.id)
  if (!r.ok) return void toast.error(r.erro)
  if (!r.url) return void toast.success('No demo os arquivos não são guardados: não há o que abrir.')
  window.open(r.url, '_blank', 'noopener')
}

const btn =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] no-underline hover:bg-[var(--brand-ghost)] disabled:cursor-wait disabled:opacity-60'
const btnPrimario =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-wait disabled:opacity-60'
const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const dt = 'text-[length:var(--fs-caption)] font-bold text-[var(--ink-soft)]'
</script>

<template>
  <section class="[display:grid] gap-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <NuxtLink to="/gestao/vistorias" class="w-fit font-semibold text-[var(--brand)]">← Vistorias</NuxtLink>
      <div v-if="vistoria" class="flex flex-wrap gap-4">
        <!-- Quem preenche usa o campo (fila no aparelho, abre sem rede); aqui só se lê o que já subiu. Pelo
             `podeEditar`, e não pelo perfil: o servidor só o dá a quem está atribuído, e quem gere pode atribuir a
             vistoria a si mesmo. Pelo perfil, esse gestor ficava com a vistoria e sem caminho para preenchê-la. -->
        <NuxtLink v-if="vistoria.podeEditar" :to="`/gestao/vistorias/${vistoria.id}/campo`" class="font-semibold text-[var(--brand)]" data-testid="vistoria-campo">Abrir no campo</NuxtLink>
        <NuxtLink :to="`/gestao/vistorias/${vistoria.id}/laudo`" class="font-semibold text-[var(--brand)]" data-testid="vistoria-laudo-impressao">Laudo para impressão</NuxtLink>
      </div>
    </div>

    <p v-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]" data-testid="vistoria-erro">{{ erro }}</p>
    <div v-else-if="!vistoria" class="[display:grid] gap-2" aria-busy="true"><GestaoSkeletonCard v-for="n in 2" :key="n" /></div>

    <template v-else>
      <header class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Vistoria de {{ ROTULO_TIPO_VISTORIA[vistoria.tipo].toLowerCase() }}</h1>
          <p class="mt-1 text-[var(--ink-soft)]">
            {{ vistoria.imovel.endereco }} ·
            <NuxtLink v-if="gestao" :to="`/gestao/locacao/${vistoria.locacaoId}`" class="font-semibold text-[var(--brand)]">{{ vistoria.locacaoId }}</NuxtLink>
            <span v-else>{{ vistoria.locacaoId }}</span>
          </p>
        </div>
        <GestaoVistoriaEstado :estado="vistoria.estado" />
      </header>

      <p v-if="motivoDevolucao" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 text-[var(--danger)]" data-testid="vistoria-motivo-devolucao">
        <strong>Devolvida pela revisão:</strong> {{ motivoDevolucao }}
      </p>

      <div v-if="gestao" class="[display:grid] gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" data-testid="vistoria-resumo">
        <dl class="m-0 [display:grid] gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><dt :class="dt">Vistoriador</dt><dd class="m-0">{{ gestao.vistoriadorNome ?? '—' }}</dd></div>
          <div><dt :class="dt">Publicada em</dt><dd class="m-0">{{ gestao.publicadaEm ? rotuloQuando(gestao.publicadaEm) : '—' }}</dd></div>
          <div>
            <dt :class="dt">Prazo do inquilino</dt>
            <dd class="m-0" data-testid="vistoria-prazo">
              {{ gestao.prazoAte ? `até ${rotuloQuando(gestao.prazoAte)}` : gestao.publicadaEm ? 'Não começou: o e-mail não saiu' : '—' }}
            </dd>
          </div>
          <div>
            <dt :class="dt">O inquilino abriu?</dt>
            <dd class="m-0" data-testid="vistoria-abriu">{{ abertaEm ? `Sim, em ${rotuloQuando(abertaEm)}` : gestao.publicadaEm ? 'Ainda não' : '—' }}</dd>
          </div>
        </dl>
        <!-- A troca mora no cartão de quem ela troca, numa linha de rodapé. Na barra de ações ocupava uma faixa
             inteira com a metade esquerda vazia sempre que era a única ação (vistoria em campo), e parecia o passo
             seguinte da revisão, quando é a exceção. Dentro da célula do nome o select não cabia: com quatro
             colunas, sobravam uns 150 px e ele aparecia como «Rea». -->
        <form v-if="podeReatribuir" class="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3" data-testid="vistoria-reatribuir-form" @submit.prevent="reatribuir">
          <label for="vistoria-reatribuir" class="text-[length:var(--fs-label)] font-semibold text-[var(--ink-soft)]">Trocar o vistoriador</label>
          <select id="vistoria-reatribuir" v-model="novoVistoriador" class="min-h-9 max-w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-label)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]" data-testid="vistoria-reatribuir-select">
            <option value="">Escolha…</option>
            <option v-for="v in vistoriadores" :key="v.id" :value="v.id" :disabled="v.id === gestao?.vistoriadorId">{{ v.nome }}</option>
          </select>
          <button type="submit" :class="btn" class="min-h-9 px-3 text-[length:var(--fs-label)]" :disabled="ocupado || !novoVistoriador" data-testid="vistoria-reatribuir">Reatribuir</button>
        </form>
      </div>

      <div v-if="temAcaoNaCaixa(vistoria)" class="flex flex-wrap items-center gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-3" data-testid="vistoria-acoes">
        <button v-if="vistoria.podeEditar" type="button" :class="btnPrimario" :disabled="ocupado || !sujo" data-testid="vistoria-salvar" @click="salvarLaudo">
          {{ sujo ? 'Salvar laudo' : 'Laudo salvo' }}
        </button>
        <button v-if="vistoria.acoes.includes('enviarRevisao')" type="button" :class="btn" :disabled="ocupado" data-testid="vistoria-enviar" @click="agir('enviarRevisao')">Enviar para revisão</button>
        <button v-if="vistoria.acoes.includes('devolver')" type="button" :class="btn" :disabled="ocupado" data-testid="vistoria-devolver" @click="devolvendo = !devolvendo">Devolver ao vistoriador</button>
        <button v-if="vistoria.acoes.includes('publicar')" type="button" :class="btnPrimario" :disabled="ocupado" data-testid="vistoria-publicar" @click="agir('publicar')">Publicar</button>
        <button v-if="vistoria.acoes.includes('reenviarEmail')" type="button" :class="btn" :disabled="ocupado" data-testid="vistoria-reenviar" @click="agir('reenviarEmail')">Reenviar e-mail ao inquilino</button>
        <button v-if="vistoria.acoes.includes('registrarContestacao')" type="button" :class="btn" :disabled="ocupado" :aria-expanded="lancando" data-testid="vistoria-contestacao-externa" @click="abrirLancamento">
          Registrar contestação recebida por outro meio
        </button>
        <form v-if="formExternaAberto" class="[display:grid] w-full gap-3 border-t border-[var(--line)] pt-3" data-testid="vistoria-contestacao-externa-form" @submit.prevent="registrarContestacaoExterna">
          <p class="m-0 text-[length:var(--fs-label)] text-[var(--ink-soft)]">
            Para a contestação que o inquilino entregou na imobiliária ou mandou por e-mail. Vale a data de recebimento: se ela estiver dentro do prazo, a contestação vale mesmo lançada depois.
          </p>
          <div class="[display:grid] gap-3 sm:grid-cols-2">
            <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
              Recebida em (horário de Campo Grande)
              <input v-model="externa.recebidaEm" type="datetime-local" required :class="campo" data-testid="vistoria-externa-recebida" />
            </label>
            <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
              Como chegou
              <select v-model="externa.meio" required :class="campo" data-testid="vistoria-externa-meio">
                <option value="">Escolha…</option>
                <option v-for="m in MEIOS" :key="m.valor" :value="m.valor">{{ m.rotulo }}</option>
              </select>
            </label>
          </div>
          <fieldset class="m-0 [display:grid] gap-2 border-0 p-0">
            <legend class="mb-1 p-0 text-[length:var(--fs-label)] font-semibold">Itens contestados</legend>
            <div v-for="(it, n) in externa.itens" :key="n" class="[display:grid] gap-2 rounded-[10px] border border-[var(--line)] p-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]" data-testid="vistoria-externa-item">
              <select v-model="it.itemId" :class="campo" :aria-label="`Item ${n + 1}`">
                <option value="">Item do laudo…</option>
                <option v-for="i in itensDoLaudo" :key="i.id" :value="i.id">{{ i.rotulo }}</option>
              </select>
              <textarea v-model="it.texto" rows="2" maxlength="2000" :class="campo" class="py-2" :aria-label="`O que o inquilino contestou no item ${n + 1}`" placeholder="O que o inquilino contestou" />
              <button v-if="externa.itens.length > 1" type="button" :class="btn" class="min-h-9 px-3" @click="externa.itens.splice(n, 1)">Tirar</button>
            </div>
            <button type="button" :class="btn" class="w-fit" @click="externa.itens.push({ itemId: '', texto: '' })">Adicionar item</button>
          </fieldset>
          <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
            Documento da contestação (opcional)
            <select v-model="externa.documentoId" :class="campo" data-testid="vistoria-externa-documento">
              <option value="">Sem documento</option>
              <option v-for="d in docsDaLocacao" :key="d.id" :value="d.id">{{ d.nome }}</option>
            </select>
            <span class="text-[length:var(--fs-caption)] font-normal text-[var(--ink-soft)]">Envie a carta ou o e-mail digitalizado nos documentos da locação e escolha aqui.</span>
          </label>
          <div class="flex justify-end gap-2">
            <button type="button" :class="btn" @click="limparExterna">Cancelar</button>
            <button type="submit" :class="btnPrimario" :disabled="ocupado" data-testid="vistoria-externa-confirmar">Registrar contestação</button>
          </div>
        </form>
        <form v-if="devolvendo" class="[display:grid] w-full gap-2" @submit.prevent="devolver">
          <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
            O que precisa ser refeito
            <textarea v-model="motivo" rows="2" maxlength="1000" :class="campo" class="py-2" data-testid="vistoria-motivo" />
            <span class="text-[length:var(--fs-caption)] font-normal text-[var(--ink-soft)]">O vistoriador lê este texto.</span>
          </label>
          <div class="flex justify-end gap-2">
            <button type="button" :class="btn" @click="devolvendo = false">Cancelar</button>
            <button type="submit" :class="btn" :disabled="ocupado" data-testid="vistoria-devolver-confirmar">Devolver</button>
          </div>
        </form>
      </div>
      <p v-else class="m-0 text-[var(--ink-soft)]" data-testid="vistoria-somente-leitura">
        {{
          ['rascunho', 'devolvida', 'em_revisao'].includes(vistoria.estado)
            ? 'Nada a fazer aqui agora: a vistoria está com outra pessoa.'
            : vistoria.estado === 'substituida'
              ? 'Laudo substituído: o que vale é o da nova vistoria vinculada.'
              : vistoria.estado === 'contestada'
                ? 'Laudo contestado pelo inquilino: a resposta é por adendo ou por nova vistoria vinculada.'
                : 'Laudo publicado: só muda por adendo.'
        }}
      </p>

 <section v-if="contestacao" class="[display:grid] gap-3 rounded-[14px] border border-[var(--danger-line)] bg-[var(--paper)] p-4" aria-labelledby="vistoria-contestacao-titulo" data-testid="vistoria-contestacao">
        <div>
          <h2 id="vistoria-contestacao-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Contestação do inquilino</h2>
          <p class="m-0 text-[var(--ink-soft)]">
            <template v-if="contestacao.porOutroMeio">Recebida {{ contestacao.porOutroMeio.meio }} em {{ rotuloQuando(contestacao.enviadaEm) }} e registrada por {{ contestacao.porOutroMeio.registradaPor }}{{ comDocumento }}.</template>
            <template v-else>Enviada em {{ rotuloQuando(contestacao.enviadaEm) }}.</template>
            Responda com um adendo ou, se o laudo precisa ser refeito, com uma nova vistoria vinculada.
          </p>
        </div>
        <p v-if="!contestacao.itens.length" class="m-0 text-[var(--ink-soft)]">A contestação chegou sem os itens. Veja o histórico.</p>
        <article v-for="ci in contestacao.itens" :key="ci.itemId" class="[display:grid] gap-3 rounded-[10px] border border-[var(--line)] p-3 md:grid-cols-2" data-testid="vistoria-contestacao-item">
          <h3 class="m-0 font-bold md:col-span-2">{{ ci.rotulo }}</h3>
          <div class="[display:grid] content-start gap-1">
            <p class="m-0 text-[length:var(--fs-caption)] font-bold text-[var(--ink-soft)]">No laudo</p>
            <p class="m-0">{{ ci.noLaudo || '—' }}</p>
            <button v-for="m in ci.fotosDoItem" :key="m.id" type="button" class="w-fit cursor-pointer font-semibold text-[var(--brand)] underline" @click="abrirMidia(m)">
              {{ m.tipo === 'video' ? 'Vídeo' : 'Foto' }} da vistoria{{ m.capturadaEm ? ` · ${rotuloQuando(m.capturadaEm)}` : '' }}
            </button>
          </div>
          <div class="[display:grid] content-start gap-1">
            <p class="m-0 text-[length:var(--fs-caption)] font-bold text-[var(--ink-soft)]">O inquilino diz</p>
            <p class="m-0 whitespace-pre-line">{{ ci.texto }}</p>
            <button v-for="m in ci.fotosDoInquilino" :key="m.id" type="button" class="w-fit cursor-pointer font-semibold text-[var(--brand)] underline" @click="abrirMidia(m)">
              Foto do inquilino{{ m.capturadaEm ? ` · ${rotuloQuando(m.capturadaEm)}` : '' }}
            </button>
          </div>
        </article>
      </section>

      <p v-if="gestao?.origemId" class="m-0 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2" data-testid="vistoria-e-vinculada">
        Esta vistoria refaz uma vistoria contestada pelo inquilino. Publicada, ela substitui a original.
        <NuxtLink :to="`/gestao/vistorias/${gestao.origemId}`" class="font-semibold text-[var(--brand)]">Abrir a original</NuxtLink>
      </p>
      <p v-if="gestao?.vinculadaId" class="m-0 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2" data-testid="vistoria-tem-vinculada">
        {{ vistoria.estado === 'substituida' ? 'Substituída pela nova vistoria vinculada.' : 'Há uma nova vistoria vinculada em andamento: esta continua valendo até ela ser publicada.' }}
        <NuxtLink :to="`/gestao/vistorias/${gestao.vinculadaId}`" class="font-semibold text-[var(--brand)]">Abrir a nova vistoria</NuxtLink>
      </p>

      <form
        v-if="respondeComAdendo && gestao"
        class="flex flex-wrap items-end gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4"
        aria-labelledby="vinculada-titulo"
        data-testid="vistoria-vinculada"
        @submit.prevent="criarVinculada"
      >
        <div class="w-full">
          <h2 id="vinculada-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Nova vistoria vinculada</h2>
          <p class="m-0 text-[var(--ink-soft)]">Quando o laudo precisa ser refeito em campo, e não só corrigido item a item. Começa do laudo atual, sem as fotos.</p>
        </div>
        <label class="[display:grid] min-w-56 flex-1 gap-1 text-[length:var(--fs-label)] font-semibold">
          Vistoriador
          <select v-model="vistoriadorDaVinculada" :class="campo" data-testid="vinculada-vistoriador">
            <option value="">Escolha…</option>
            <option v-for="v in vistoriadores" :key="v.id" :value="v.id">{{ v.nome }}</option>
          </select>
        </label>
        <button type="submit" :class="btn" :disabled="ocupado" data-testid="vinculada-criar">Criar nova vistoria</button>
      </form>

      <GestaoAdendoEditor
        v-if="respondeComAdendo && gestao"
        :original="laudo"
        :vigente="vigente"
        :sugeridos="contestacao?.itens.map((i) => i.itemId) ?? []"
        :ocupado="ocupado"
        @publicar="publicarAdendo"
      />

      <section v-if="adendos.length" class="[display:grid] gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="vistoria-adendos-titulo" data-testid="vistoria-adendos">
        <h2 id="vistoria-adendos-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Adendos publicados</h2>
        <p class="m-0 text-[var(--ink-soft)]">O laudo abaixo já está corrigido. O original fica guardado e sai no PDF.</p>
        <div v-for="a in adendos" :key="a.numero" class="[display:grid] gap-1">
          <h3 class="m-0 font-bold">Adendo {{ a.numero }} · {{ rotuloQuando(a.publicadoEm) }}</h3>
          <ul class="m-0 [display:grid] gap-1 pl-5">
            <li v-for="(i, n) in a.itens" :key="n"><strong>{{ i.item }}:</strong> {{ i.mudancas }}. <em>Por quê:</em> {{ i.justificativa }}</li>
          </ul>
        </div>
      </section>

      <GestaoComparacaoVistoria v-if="vistoria.tipo === 'saida' && vistoria.entradaVigente" :entrada="vistoria.entradaVigente" :saida="laudoNaTela" :entrada-id="gestao?.entradaId" :ocorrencias="gestao?.ocorrencias" />

      <GestaoLaudoEditor :model-value="laudoNaTela" :editavel="vistoria.podeEditar" :entrada="vistoria.entradaVigente" :contagem-midias="contagem" @update:model-value="atualizarLaudo" />

      <section class="[display:grid] gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="vistoria-midias-titulo">
        <h2 id="vistoria-midias-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Fotos e vídeos</h2>
        <p v-if="!midias.length" class="m-0 text-[var(--ink-soft)]" data-testid="vistoria-sem-midias">Nenhuma foto ou vídeo ainda. O vistoriador envia pelo celular, no campo.</p>
        <ul v-else class="m-0 [display:grid] list-none gap-1 p-0" data-testid="vistoria-midias">
          <li v-for="m in midias" :key="m.id" class="flex flex-wrap items-center gap-2">
            <button type="button" class="cursor-pointer font-semibold text-[var(--brand)] underline" @click="abrirMidia(m)">{{ nomeDoAlvo(m.alvoId) }}</button>
            <span class="text-[length:var(--fs-caption)] text-[var(--ink-soft)]">
              {{ m.tipo === 'video' ? 'Vídeo' : 'Foto' }} · {{ m.capturadaEm ? rotuloQuando(m.capturadaEm) : 'sem hora do aparelho' }}{{ m.confirmada ? '' : ' · enviando' }}
            </span>
          </li>
        </ul>
      </section>

      <section v-if="gestao" class="[display:grid] gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="vistoria-hist-titulo">
        <h2 id="vistoria-hist-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Histórico</h2>
        <ol class="m-0 [display:grid] list-none gap-2 p-0" data-testid="vistoria-eventos">
          <li v-for="e in eventos" :key="e.id" class="[display:grid] gap-0.5 border-l-[3px] border-[var(--line-2)] pl-3">
            <span>{{ rotuloEvento(e) }}</span>
            <span class="text-[length:var(--fs-caption)] text-[var(--ink-soft)]">{{ rotuloQuando(e.criadoEm) }} · {{ e.ator.nome }}</span>
          </li>
        </ol>
      </section>
    </template>
  </section>
</template>
