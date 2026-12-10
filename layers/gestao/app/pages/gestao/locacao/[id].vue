<script setup lang="ts">
import { avisosLocacao, hojeISO } from '../../../../domain/avisos-locacao'
import { agoraBrasilData } from '../../../../domain/periodo'
import { encargosDaConfig } from '../../../../domain/configuracoes'
import { ancoraDaCobranca, competenciaDoHash } from '../../../../domain/fila-cobrancas'
import { validarArquivo } from '../../../../domain/documentos'
import { pendenciasEtapaLocacao, requisitosDaEtapaLocacao } from '../../../../domain/locacao-requisitos'
import { ETAPAS_LOCACAO, locacaoFinal, TOTAL_ETAPAS_LOCACAO } from '../../../../domain/locacao-status'
import { MOTIVO_GUARDA_MAX } from '../../../../domain/acoes-locacao'
import type { Requisito } from '../../../../domain/requisitos'
import type { AcessoPortal, PessoaRefPortal } from '../../../../domain/portal-acesso'
import type { ComprovanteCliente, ContratoLocacao, Documento, Pessoa, Vistoria } from '../../../../domain/types'
import type { ArquivoGestao as ArquivoEscolhido } from '../../../services/GestaoRepository'

definePageMeta({ layout: 'gestao', middleware: 'gestao' })

const route = useRoute()
const store = useGestaoStore()
const toast = useToast()
const demo = !!useRuntimeConfig().public.gestaoDemo && !useGestaoHttp()
const { askConfirm } = useConfirm()
const { sessao } = useGestaoSessao()

await store.carregar(false, ['base', 'corretores', 'config', 'locacoes'])
await Promise.all([store.carregarDetalhe('locacao', String(route.params.id)), store.carregarDocumentos('locacao', String(route.params.id))])

// Só enxerga o que `locacoesVisiveis` devolve: corretor pedindo a locação de outro cai
// em «não encontrada», sem revelar que ela existe.
const locacao = computed(() => store.locacoesVisiveis.value.find((l) => l.id === String(route.params.id)) ?? null)
const caps = computed(() => store.caps(null))
const final = computed(() => (locacao.value ? locacaoFinal(locacao.value.status) : false))
const docs = computed(() => store.documentos.value.filter((d) => d.processoId === locacao.value?.id && !d.apagado))
const etapaVista = ref(locacao.value?.etapa ?? 1)

/**
 * Link da fila do Financeiro (`#cb-AAAA-MM`): a lista de cobranças só existe na etapa 7, e sem isto
 * o link caía na etapa atual (quase sempre a 8) sem a cobrança na página. Só vale para quem vê a
 * lista (a mesma condição do `v-if` da etapa 7); sem ela, o hash é ignorado e a página não pula.
 * O scroll espera o render da etapa: o elemento só existe depois do `nextTick`.
 */
async function irParaCobrancaDoHash() {
  const l = locacao.value
  if (!l || !(caps.value?.valores || caps.value?.cobrancasAluguel)) return
  const competencia = competenciaDoHash(route.hash, l.cobrancas)
  if (!competencia) return
  etapaVista.value = 7
  await nextTick()
  document.getElementById(ancoraDaCobranca(competencia))?.scrollIntoView({ block: 'center' })
}
onMounted(irParaCobrancaDoHash)
watch(() => route.hash, irParaCobrancaDoHash)

const podeEditar = computed(() => !final.value && !!caps.value?.editar)
const podeValores = computed(() => !final.value && !!caps.value?.valores)
// Boleto e conferência de comprovante: permissão própria (`cobrancasAluguel`), que o jurídico e financeiro tem sem ver comissão.
const podeCobrar = computed(() => !final.value && !!caps.value?.cobrancasAluguel && !!locacao.value?.contrato)
// Contrato (valor e taxa): `valores`, ou o corretor da locação (`financeiroLivre`) até enviar para análise.
const capsDaLocacao = computed(() => store.caps(locacao.value))
const podeVerContrato = computed(() => !!capsDaLocacao.value?.verFinanceiro)
const podeEditarContrato = computed(() => !final.value && !!capsDaLocacao.value?.editarFinanceiro)
const analisando = ref(false)
const feitas = computed(() => locacao.value?.concluidas.filter(Boolean).length ?? 0)
const avisos = computed(() => (locacao.value ? avisosLocacao(locacao.value, hojeISO(agoraBrasilData())) : []))
const pendencias = computed(() =>
  locacao.value && !final.value ? pendenciasEtapaLocacao(locacao.value, store.documentos.value, etapaVista.value) : [],
)
// Etapa 7 é de quem vê valores; as demais, de quem edita cadastros.
const podeNaEtapa = (e: number) => (e === 7 ? podeValores.value : podeEditar.value)
const requisitos = computed(() => requisitosDaEtapaLocacao(etapaVista.value))
const nomeCorretor = (id: string) => store.corretores.value.find((c) => c.id === id)?.nome ?? id

/**
 * Executa uma ação da locação pelo NOME (o servidor despacha pela mesma chave) e avisa o
 * resultado. 409 («alterada por outra pessoa») e 422 (frase do domínio) chegam como `erro`.
 */
async function executar(acao: string, dados: unknown, sucesso?: string): Promise<boolean> {
  const r = await store.executar('locacao', id(), acao, dados)
  if (!r.ok) {
    toast.error(r.erro)
    return false
  }
  if (sucesso) toast.success(sucesso)
  return true
}

const id = () => locacao.value!.id

// --- Área do Cliente por pessoa ---------------------------------------------------------------
// Só no cliente (`onMounted`): em http o token vive em memória do navegador, e uma chamada no SSR
// iria sem ele, tomaria 401 e derrubaria a sessão.
const portalOk = ref(false)
const acessos = ref<AcessoPortal[]>([])
const ocupadoPortal = ref(false)
/** Liberou, mas o e-mail não saiu: não é erro (o acesso vale), então fica na tela até o operador ler. */
const avisoPortal = ref('')

async function carregarAcessos() {
  if (!locacao.value || !caps.value?.convidar) return
  if (!(await store.portalLigado())) return
  const r = await store.acessosPortal(id())
  if (!r.ok) return void toast.error(r.erro)
  acessos.value = r.acessos
  portalOk.value = true
}
onMounted(carregarAcessos)

// Selo «problema relatado»: só a contagem dos não vistos, que leva à fila em Vistorias. Quem não gere vistorias
// (sem `caps.vistorias`) nem pergunta, porque o servidor responderia 403; com o módulo desligado, também não.
const problemasNaoVistos = ref(0)
onMounted(async () => {
  if (!locacao.value || !caps.value?.vistorias || !(await store.vistoriasLigadas())) return
  const r = await store.vistorias.ocorrencias({ locacaoId: id(), naoVistas: true })
  if (r.ok) problemasNaoVistos.value = r.ocorrencias.length
})

const acessoDe = (ref: PessoaRefPortal) => (portalOk.value ? acessos.value.find((a) => a.pessoaRef === ref && !(a.vinculoId && a.motivoBloqueio)) : undefined)
const orfaos = computed(() => (portalOk.value ? acessos.value.filter((a) => a.vinculoId && a.motivoBloqueio) : []))

async function comPortal(fazer: () => Promise<{ ok: true; acessos: AcessoPortal[]; emailEnviado?: boolean; motivoFalha?: string | null } | { ok: false; erro: string }>, sucesso: string) {
  ocupadoPortal.value = true
  avisoPortal.value = ''
  const r = await fazer()
  ocupadoPortal.value = false
  if (!r.ok) return void toast.error(r.erro)
  acessos.value = r.acessos
  if (r.emailEnviado === false) avisoPortal.value = r.motivoFalha ?? 'O acesso foi liberado, mas o e-mail não foi enviado.'
  else toast.success(sucesso)
}

const liberarAcesso = (ref: PessoaRefPortal) => comPortal(() => store.liberarAcessoPortal(id(), ref), 'Acesso liberado. O cliente recebeu um e-mail.')

async function revogarAcesso(a: AcessoPortal) {
  const quem = a.nome || a.email || 'esta pessoa'
  const ok = await askConfirm({
    title: `Revogar o acesso de ${quem}?`,
    description: 'Ela deixa de ver esta locação na Área do Cliente. O cadastro na locação não muda, e o acesso pode ser liberado de novo.',
    confirmLabel: 'Revogar acesso',
    cancelLabel: 'Voltar',
    danger: true,
  })
  if (ok && a.vinculoId) await comPortal(() => store.revogarAcessoPortal(id(), a.vinculoId!), 'Acesso revogado.')
}

/** O que a abertura da locação grava: só estes campos (o resto do agregado é do servidor). */
const abertura = (l: { locador: Pessoa; locatario: Pessoa; imovelId: string; imovel: string; corretorId: string }) => ({
  locador: l.locador,
  locatario: l.locatario,
  imovelId: l.imovelId,
  imovel: l.imovel,
  corretorId: l.corretorId,
})

async function concluirEtapa() {
  const feita = etapaVista.value
  if (await executar('concluirEtapaLocacao', { etapa: feita }, `Etapa ${feita} concluída.`)) {
    etapaVista.value = Math.min(feita + 1, TOTAL_ETAPAS_LOCACAO)
  }
}

/** Salvar pode mudar o e-mail ou a lista de fiadores: a lista de acessos é relida para a tela não mostrar a posição antiga. */
async function salvarERecarregarAcessos(acao: string, dados: unknown, sucesso: string) {
  if (await executar(acao, dados, sucesso)) await carregarAcessos()
}

function salvarPessoa(quem: 'locador' | 'locatario', pessoa: Pessoa) {
  const l = locacao.value!
  void salvarERecarregarAcessos('salvarAberturaLocacao', abertura({ ...l, [quem]: pessoa }), 'Cadastro salvo.')
}

function salvarVistoria(quando: 'entrada' | 'saida', v: Vistoria) {
  void executar('salvarVistoria', { quando, vistoria: v }, 'Vistoria salva.')
}

const salvarContrato = (c: ContratoLocacao) => executar('salvarContrato', c, 'Contrato salvo.')

async function analisar(acao: 'enviarAnaliseFinanceira' | 'aprovarAnaliseFinanceira' | 'devolverAnaliseFinanceira', dados: unknown, sucesso: string) {
  analisando.value = true
  await executar(acao, dados, sucesso)
  analisando.value = false
}

/** Pagamento/repasse: devolve a frase de erro (o modal a mostra) ou `null` quando registrou. */
async function registrarRecebimento(acao: 'pagar' | 'repassar', cobrancaId: string, d: { valor: number; data: string; forma: string; comprovante: string | null }, arquivo: File | null): Promise<string | null> {
  // O arquivo sobe antes: se falhar, nada é registrado e o modal mostra o erro (sem pagamento "com comprovante" sem arquivo).
  if (arquivo) {
    const up = await store.subirComprovante('locacao', id(), arquivo)
    if (!up.ok) return up.erro
    d = { ...d, comprovante: up.nome }
  }
  const nome = acao === 'pagar' ? 'registrarPagamento' : 'registrarRepasse'
  const r = await store.executar('locacao', id(), nome, { cobrancaId, ...d })
  if (!r.ok) return r.erro
  toast.success(acao === 'pagar' ? 'Pagamento registrado.' : 'Repasse registrado.')
  return null
}

async function anexarComprovante(cobrancaId: string, d: { alvo: 'pagamento' | 'repasse'; pagamentoId?: string }, arquivo: File) {
  const up = await store.subirComprovante('locacao', id(), arquivo)
  if (!up.ok) return void toast.error(up.erro)
  const r = await store.executar('locacao', id(), 'anexarComprovante', { cobrancaId, ...d, comprovante: up.nome })
  if (r.ok) toast.success('Comprovante anexado.')
  else toast.error(r.erro)
}

/** Cada ação devolve a frase de erro (o modal a mostra e fica aberto) ou `null` quando deu certo. */
async function anexarBoleto(cobrancaId: string, arquivo: File, linhaDigitavel: string): Promise<string | null> {
  const r = await store.anexarBoleto(id(), cobrancaId, arquivo, linhaDigitavel)
  if (!r.ok) return r.erro
  toast.success('Boleto anexado.')
  return null
}

async function aceitarComprovante(cobrancaId: string, comprovanteId: string, d: { valor: number; data: string; forma: string }): Promise<string | null> {
  const r = await store.aceitarComprovanteCliente(id(), cobrancaId, { comprovanteId, valor: d.valor, data: d.data, forma: d.forma })
  if (!r.ok) return r.erro
  toast.success('Comprovante aceito e pagamento registrado.')
  return null
}

async function recusarComprovante(cobrancaId: string, comprovanteId: string, motivo: string): Promise<string | null> {
  const r = await store.recusarComprovanteCliente(id(), cobrancaId, { comprovanteId, motivo })
  if (!r.ok) return r.erro
  toast.success('Comprovante recusado. O cliente verá o motivo.')
  return null
}

/** `mock`: sem Storage, só avisa. `http`: URL assinada de 60 s, pedida na hora (o servidor audita). */
async function verComprovante(cc: ComprovanteCliente) {
  if (!store.http) return void toast.success('Demonstração: arquivo de exemplo')
  const doc = docs.value.find((d) => d.id === cc.documentoId)
  if (!doc) return void toast.error('Arquivo não encontrado. Recarregue a página.')
  const r = await store.baixarDocumento(doc)
  if (!r.ok) return void toast.error(r.erro)
  if (r.url) window.open(r.url, '_blank', 'noopener')
}

async function enviarArquivo(r: Requisito, arq: ArquivoEscolhido) {
  const erro = validarArquivo(arq.name, arq.size)
  if (erro) return void toast.error(erro)
  const res = await store.enviarDocumento('locacao', id(), arq, { categoria: r.categoria, requisito: r.chave })
  if (res.ok) toast.success('Documento enviado.')
  else toast.error(res.erro)
}

async function trocarArquivo(d: Documento, arq: ArquivoEscolhido) {
  const erro = validarArquivo(arq.name, arq.size)
  if (erro) return void toast.error(erro)
  const res = await store.novaVersaoDocumento(d, arq)
  if (res.ok) toast.success('Arquivo trocado.')
  else toast.error(res.erro)
}

async function conferirArquivo(d: Documento) {
  const res = await store.conferirDocumento(d)
  if (res.ok) toast.success('Documento conferido.')
  else toast.error(res.erro)
}

async function confirmar(titulo: string, descricao: string, rotulo: string, acao: string, sucesso: string) {
  if (await askConfirm({ title: titulo, description: descricao, confirmLabel: rotulo, cancelLabel: 'Voltar' })) return executar(acao, {}, sucesso)
  return false
}

const renovar = () => confirmar('Renovar por 12 meses?', 'O fim do contrato avança 12 meses.', 'Renovar', 'renovarLocacao', 'Contrato renovado.')
const encerrar = () => confirmar('Encerrar a locação?', 'Ela passa a aceitar só consulta.', 'Encerrar locação', 'encerrarLocacao', 'Locação encerrada.')

/**
 * Suspensão da guarda (L11): mantém a prova de uma locação em disputa além dos 5 anos do expurgo. Fica fora das
 * etapas porque vale em qualquer status, e sobretudo na encerrada, que é quando o prazo corre. Só para quem tem a
 * permissão jurídica, a mesma que o servidor exige.
 */
const suspendendo = ref(false)
const motivoGuarda = ref('')
const podeGuarda = computed(() => !!caps.value?.juridico && !!locacao.value && !locacao.value.expurgadaEm && !locacao.value.expurgoDocumentos)
const mostraGuarda = computed(() => !!locacao.value?.guardaSuspensa || podeGuarda.value)
const formGuardaAberto = computed(() => suspendendo.value && !locacao.value?.guardaSuspensa)
const guardaDesde = computed(() => locacao.value?.guardaSuspensa?.desde.split('-').reverse().join('/') ?? '')
async function suspenderGuarda() {
  if (await executar('suspenderGuarda', { motivo: motivoGuarda.value }, 'Apagamento suspenso. A prova desta locação fica guardada até você retomar o prazo.')) {
    suspendendo.value = false
    motivoGuarda.value = ''
  }
}
const retomarGuarda = () =>
  confirmar(
    'Retomar o prazo de guarda?',
    'O prazo de 5 anos volta a contar do encerramento, sem descontar o tempo suspenso. Se já tiver passado, a próxima rotina apaga os dados desta locação.',
    'Retomar prazo',
    'retomarGuarda',
    'Prazo de guarda retomado.',
  )

async function arquivar() {
  const ok = await confirmar('Arquivar esta locação?', 'Ela sai da lista e vai para «Arquivados». Pode ser restaurada.', 'Arquivar', 'arquivarLocacao', 'Locação arquivada.')
  if (ok) await navigateTo('/gestao/locacao')
}

const btn =
  'min-h-11 cursor-pointer rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3.5 font-bold hover:bg-[var(--brand-ghost)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-[var(--paper)]'
</script>

<template>
  <div v-if="!locacao" class="mx-auto w-full max-w-xl rounded-xl border border-[var(--line)] bg-[var(--paper)] p-6" data-testid="nao-encontrado">
    <h1 class="m-0 mb-2 text-[length:var(--fs-title)] font-bold">Locação não encontrada</h1>
    <p class="m-0 mb-4 text-[var(--ink-soft)]">Essa locação não existe ou você não tem acesso a ela.</p>
    <NuxtLink to="/gestao/locacao" class="inline-flex min-h-11 items-center font-bold text-[var(--brand)] underline">← Voltar para a lista</NuxtLink>
  </div>

  <div v-else class="flex flex-col gap-4">
    <header class="flex flex-col gap-3">
      <NuxtLink to="/gestao/locacao" class="inline-flex min-h-11 w-fit items-center font-bold text-[var(--brand)] no-underline hover:underline">← Voltar para a lista</NuxtLink>
      <div class="min-w-0">
        <div class="mb-1 flex flex-wrap items-center gap-2">
          <span class="rounded-full border border-[var(--line-2)] bg-[var(--paper)] px-2.5 py-0.5 text-[length:var(--fs-caption)] font-bold">{{ locacao.id }}</span>
          <GestaoStatusChip :status="locacao.status" />
          <GestaoAnaliseSelo v-if="locacao.analiseFin && locacao.analiseFin.status !== 'rascunho'" :status="locacao.analiseFin.status" />
          <NuxtLink
            v-if="problemasNaoVistos"
            to="/gestao/vistorias#problemas"
            class="rounded-full border border-[var(--gestao-amarelo)] bg-[var(--paper)] px-2.5 py-0.5 text-[length:var(--fs-caption)] font-bold text-[var(--ink)]"
            data-testid="selo-problema-relatado"
            >{{ problemasNaoVistos === 1 ? '1 problema relatado' : `${problemasNaoVistos} problemas relatados` }}</NuxtLink
          >
        </div>
        <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">{{ locacao.imovel }}</h1>
        <p class="m-0 text-[var(--ink-soft)]">{{ locacao.locador.nome }} · {{ locacao.locatario.nome }} · {{ nomeCorretor(locacao.corretorId) }}</p>
      </div>
      <p class="m-0 text-[length:var(--fs-label)] text-[var(--ink-soft)]" data-testid="status-automatico">Status da locação: <strong class="text-[var(--ink)]">{{ locacao.status }}</strong> (definido pela etapa).</p>
      <p v-if="final" class="m-0 rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 py-2 font-semibold" role="status" data-testid="aviso-final">
        Locação encerrada: somente consulta. Nada mais pode ser alterado.
      </p>
    </header>

    <section
      v-if="mostraGuarda"
      class="flex flex-col gap-2 rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 py-2"
      aria-label="Prazo de guarda dos dados"
      data-testid="guarda"
    >
      <p v-if="locacao.guardaSuspensa" class="m-0" role="status" data-testid="guarda-suspensa">
        <strong>Apagamento suspenso</strong> desde {{ guardaDesde }}, por {{ locacao.guardaSuspensa.por }}:
        {{ locacao.guardaSuspensa.motivo }}
      </p>
      <p v-else class="m-0 text-[length:var(--fs-label)] text-[var(--ink-soft)]">
        Os dados desta locação são apagados 5 anos depois do encerramento. Se houver processo ou notificação em que a vistoria ou os documentos sejam prova, suspenda o apagamento.
      </p>
      <div v-if="podeGuarda" class="flex flex-wrap gap-2">
        <button v-if="locacao.guardaSuspensa" type="button" :class="btn" data-testid="guarda-retomar" @click="retomarGuarda">Retomar prazo de guarda</button>
        <button v-else-if="!suspendendo" type="button" :class="btn" data-testid="guarda-suspender" @click="suspendendo = true">Suspender apagamento</button>
      </div>
      <form v-if="formGuardaAberto" class="flex flex-col gap-2" data-testid="guarda-form" @submit.prevent="suspenderGuarda">
        <label class="flex flex-col gap-1 text-[length:var(--fs-label)] font-semibold">
          Motivo
          <textarea
            v-model="motivoGuarda"
            rows="2"
            :maxlength="MOTIVO_GUARDA_MAX"
            required
            class="rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] p-2 font-normal"
            placeholder="Ex.: ação de cobrança de reparos, processo nº …"
            data-testid="guarda-motivo"
          />
          <span class="font-normal text-[var(--ink-soft)]">Tipo e número do processo ou da notificação. Sem nome de pessoa: o motivo fica no histórico da locação.</span>
        </label>
        <div class="flex gap-2">
          <button type="button" :class="btn" @click="suspendendo = false">Cancelar</button>
          <button type="submit" :class="btn" data-testid="guarda-confirmar">Suspender apagamento</button>
        </div>
      </form>
    </section>

    <GestaoAvisosLocacao :avisos="avisos" />

    <!-- Mesmo bloco da venda (rótulo, texto e barra). O seletor de status NÃO existe aqui de propósito:
         o status da locação acompanha a etapa (`statusPorEtapa`); escolher à mão desligaria a regra. -->
    <div>
      <div class="mb-1 flex justify-between text-[length:var(--fs-label)] font-bold">
        <span>Progresso</span>
        <span data-testid="progresso-texto">{{ feitas }} de {{ TOTAL_ETAPAS_LOCACAO }} etapas concluídas</span>
      </div>
      <div
        class="h-2.5 overflow-hidden rounded-full bg-[var(--line)]"
        role="progressbar"
        aria-label="Progresso da locação"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="Math.round((feitas / TOTAL_ETAPAS_LOCACAO) * 100)"
      >
        <div class="h-full bg-[var(--brand)]" :style="{ width: `${Math.round((feitas / TOTAL_ETAPAS_LOCACAO) * 100)}%` }" />
      </div>
    </div>
    <NuxtLink
      :to="`/gestao/documentos?processo=${locacao.id}&de=processo`"
      class="inline-flex min-h-11 w-fit items-center px-2 font-bold text-[var(--brand)] underline"
      data-testid="link-documentos"
    >
      Documentos da locação →
    </NuxtLink>

    <GestaoStepper :nomes="ETAPAS_LOCACAO" :vista="etapaVista" :atual="locacao.etapa" :concluidas="locacao.concluidas" :dispensadas="locacao.dispensadas" @ir="etapaVista = $event" />

    <div class="[display:grid] gap-4 lg:grid-cols-[1fr_320px] lg:items-start">
      <div class="flex min-w-0 flex-col gap-3">
        <h2 class="m-0 text-[length:var(--fs-title-sm)] font-bold">Etapa {{ etapaVista }}: {{ ETAPAS_LOCACAO[etapaVista - 1] }}</h2>

        <GestaoLocacaoAbertura v-if="etapaVista === 1" :key="locacao.updated" :locacao="locacao" :pode-editar="podeEditar" :corretor-travado="sessao?.perfil === 'corretor'" @salvar="(d) => executar('salvarAberturaLocacao', abertura(d), 'Abertura salva.')" />
        <GestaoLocacaoPessoa v-else-if="etapaVista === 2" :key="locacao.updated" titulo="Cadastro do locatário" :pessoa="locacao.locatario" :pode-editar="podeEditar" @salvar="salvarPessoa('locatario', $event)">
          <template v-if="acessoDe('locatario')" #acesso><GestaoAcessoPortal :acesso="acessoDe('locatario')!" :ocupado="ocupadoPortal" @liberar="liberarAcesso('locatario')" @revogar="revogarAcesso(acessoDe('locatario')!)" /></template>
        </GestaoLocacaoPessoa>
        <GestaoLocacaoPessoa v-else-if="etapaVista === 3" :key="locacao.updated" titulo="Cadastro do locador" :pessoa="locacao.locador" :pode-editar="podeEditar" @salvar="salvarPessoa('locador', $event)">
          <template v-if="acessoDe('locador')" #acesso><GestaoAcessoPortal :acesso="acessoDe('locador')!" :ocupado="ocupadoPortal" @liberar="liberarAcesso('locador')" @revogar="revogarAcesso(acessoDe('locador')!)" /></template>
        </GestaoLocacaoPessoa>
        <GestaoLocacaoGarantia v-else-if="etapaVista === 5" :key="locacao.updated" :locacao="locacao" :pode-editar="podeEditar" @salvar="(d) => salvarERecarregarAcessos('salvarGarantia', d, 'Garantia salva.')">
          <template #acesso-fiador="{ indice }">
            <GestaoAcessoPortal v-if="acessoDe(`fiador:${indice}` as PessoaRefPortal)" :acesso="acessoDe(`fiador:${indice}` as PessoaRefPortal)!" :ocupado="ocupadoPortal" @liberar="liberarAcesso(`fiador:${indice}` as PessoaRefPortal)" @revogar="revogarAcesso(acessoDe(`fiador:${indice}` as PessoaRefPortal)!)" />
          </template>
        </GestaoLocacaoGarantia>
        <GestaoLocacaoVistoria v-else-if="etapaVista === 6" :key="locacao.updated" titulo="Vistoria de entrada" :vistoria="locacao.vistoriaEntrada" :locacao-id="locacao.id" tipo="entrada" :pode-editar="podeEditar" :demo="demo" @salvar="salvarVistoria('entrada', $event)" />

        <template v-else-if="etapaVista === 7">
          <p v-if="!podeVerContrato && !caps?.cobrancasAluguel" class="m-0 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4 text-[var(--ink-soft)]" data-testid="etapa-sem-valores">
            Esta etapa é do jurídico e financeiro. Ela está {{ locacao.concluidas[6] ? 'concluída' : 'pendente' }}.
          </p>
          <template v-else>
            <!-- Análise e contrato trazem valor e taxa: quem só cobra o aluguel (`cobrancasAluguel`) não os recebe do servidor. -->
            <GestaoAnaliseFinanceira
              v-if="podeVerContrato && locacao.analiseFin"
              :analise="locacao.analiseFin"
              :pode-enviar="podeEditarContrato"
              :pode-analisar="podeValores"
              :ocupado="analisando"
              @enviar="analisar('enviarAnaliseFinanceira', {}, 'Contrato enviado para análise.')"
              @aprovar="analisar('aprovarAnaliseFinanceira', {}, 'Financeiro aprovado.')"
              @devolver="(motivo) => analisar('devolverAnaliseFinanceira', { motivo }, 'Financeiro devolvido ao corretor.')"
            />
            <GestaoLocacaoContrato v-if="podeVerContrato" :key="locacao.updated" :contrato="locacao.contrato" :pode-editar="podeEditarContrato" @salvar="salvarContrato" />
            <GestaoLocacaoCobrancas
              v-if="caps?.valores || caps?.cobrancasAluguel"
              :cobrancas="locacao.cobrancas"
              :ve-valores="!!caps?.valores"
              :pode-editar="podeValores && !!locacao.contrato"
              :encargos="encargosDaConfig(store.config.value)"
              :registrar="registrarRecebimento"
              :anexar="anexarComprovante"
              :pode-cobrar="podeCobrar"
              :anexar-boleto="anexarBoleto"
              :aceitar-comprovante="aceitarComprovante"
              :recusar-comprovante="recusarComprovante"
              :ver-comprovante="verComprovante"
              @gerar="(c) => executar('gerarCobranca', { competencia: c }, 'Cobrança gerada.')"
            />
          </template>
        </template>

        <template v-else-if="etapaVista === 8">
          <div class="flex flex-wrap gap-2" data-testid="acompanhamento">
            <button v-if="podeEditar || podeValores" type="button" :class="btn" :disabled="locacao.status !== 'Ativa'" data-testid="renovar" @click="renovar">Renovar por 12 meses</button>
            <button v-if="podeEditar || podeValores" type="button" :class="btn" :disabled="locacao.status !== 'Ativa'" data-testid="encerrar" @click="encerrar">Encerrar locação</button>
            <button v-if="final && caps?.arquivar" type="button" :class="btn" data-testid="arquivar" @click="arquivar">Arquivar locação</button>
          </div>
          <p v-if="locacao.contrato && caps?.valores" class="m-0 text-[var(--ink-soft)]" data-testid="fim-contrato">Contrato termina em {{ locacao.contrato.fim }}.</p>
          <GestaoLocacaoVistoria
            v-if="locacao.concluidas[6] || locacao.vistoriaSaida"
            :key="locacao.updated"
            titulo="Vistoria de saída"
            :vistoria="locacao.vistoriaSaida"
            :locacao-id="locacao.id"
            tipo="saida"
            :pode-editar="podeEditar"
            :demo="demo"
            @salvar="salvarVistoria('saida', $event)"
          />
          <p v-else class="m-0 text-[var(--ink-soft)]">A vistoria de saída fica disponível depois do contrato.</p>
        </template>

        <section v-if="avisoPortal || orfaos.length" class="[display:grid] gap-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="portal-titulo" data-testid="portal-avisos">
          <h2 id="portal-titulo" class="m-0 text-[length:var(--fs-body)] font-bold">Área do Cliente</h2>
          <p v-if="avisoPortal" class="m-0 font-semibold" role="status" data-testid="portal-aviso">⚠ {{ avisoPortal }}</p>
          <GestaoAcessoPortal v-for="a in orfaos" :key="a.vinculoId!" :acesso="a" :ocupado="ocupadoPortal" @revogar="revogarAcesso(a)" />
        </section>

        <GestaoRequisitos
          v-if="requisitos.length"
          :requisitos="requisitos"
          :documentos="docs"
          :processo-id="locacao.id"
          :pode-enviar="podeEditar && !!caps?.enviarDocs"
          :pode-conferir="!final && !!caps?.conferir"
          :demo="demo"
          @enviar="enviarArquivo"
          @trocar="trocarArquivo"
          @conferir="conferirArquivo"
        />

        

        <div class="flex flex-wrap items-center gap-2">
          <button type="button" :class="btn" :disabled="etapaVista <= 1" @click="etapaVista--">← Etapa anterior</button>
          <button
            v-if="etapaVista === locacao.etapa && etapaVista < TOTAL_ETAPAS_LOCACAO && !final && podeNaEtapa(etapaVista)"
            type="button"
            class="min-h-11 cursor-pointer rounded-[10px] border border-[var(--brand)] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="pendencias.length > 0"
            :aria-describedby="pendencias.length ? 'pendencias-etapa' : undefined"
            data-testid="concluir-etapa"
            @click="concluirEtapa"
          >
            Concluir etapa {{ etapaVista }}
          </button>
          <button type="button" :class="btn" :disabled="etapaVista >= TOTAL_ETAPAS_LOCACAO" @click="etapaVista++">Próxima etapa →</button>
        </div>
          <!-- Motivo do botão desabilitado, colado nele: antes ficava acima, fora da vista em tela pequena. -->
          <div v-if="pendencias.length && etapaVista === locacao.etapa && etapaVista < TOTAL_ETAPAS_LOCACAO " id="pendencias-etapa" class="rounded-[10px] bg-[#fef3c7] px-3 py-2 text-[#78350f]" role="note" data-testid="pendencias-etapa">
          <strong class="block">Para concluir a etapa {{ etapaVista }}:</strong>
          <ul class="m-0 list-disc pl-5"><li v-for="m in pendencias" :key="m">{{ m }}</li></ul>
        </div>
        <p v-if="!final && etapaVista === locacao.etapa && etapaVista < TOTAL_ETAPAS_LOCACAO && !podeNaEtapa(etapaVista)" class="m-0 text-[var(--ink-soft)]">
          Seu perfil não conclui a etapa {{ etapaVista }} ({{ ETAPAS_LOCACAO[etapaVista - 1] }}).
        </p>
      </div>

      <aside class="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="hist-titulo">
        <h2 id="hist-titulo" class="m-0 mb-2 text-[length:var(--fs-body)] font-bold">Histórico</h2>
        <ol class="m-0 flex list-none flex-col gap-2 p-0" data-testid="historico">
          <li v-for="(h, i) in locacao.hist" :key="i" class="border-b border-[var(--line)] pb-2 last:border-b-0">
            <span class="block font-semibold">{{ h.acao }}</span>
            <span class="text-[length:var(--fs-label)] text-[var(--ink-soft)]">{{ h.quem }} · {{ h.quando }}</span>
          </li>
        </ol>
      </aside>
    </div>
  </div>
</template>
