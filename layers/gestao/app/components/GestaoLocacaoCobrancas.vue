<script setup lang="ts">
import { brl } from '../../domain/acoes-processo'
import { devidoDaCobranca, ENCARGOS_PADRAO, ROTULO_SITUACAO_COBRANCA, type ContextoRecebimento, type DadosRecebimentoForm, type EncargosConfig, type SituacaoCobranca } from '../../domain/cobranca'
import { hojeISO } from '../../domain/avisos-locacao'
import { agoraBrasilData } from '../../domain/periodo'
import { visaoDaCobranca } from '../../domain/visao-cobranca'
import { comprovantesPendentes, selosDaCobranca, type SeloCobranca } from '../../domain/selos-cobranca'
import type { Cobranca, ComprovanteCliente } from '../../domain/types'

const props = defineProps<{
  cobrancas: Cobranca[]
  podeEditar: boolean
  /** multa e juros em vigor (configurações) */
  encargos?: EncargosConfig
  /** Registra e devolve a frase de erro (ou `null`): o modal fica aberto com o erro até dar certo. */
  registrar: (acao: 'pagar' | 'repassar', cobrancaId: string, d: DadosRecebimentoForm, arquivo: File | null) => Promise<string | null>
  /** Anexa o comprovante depois de registrado sem ele. */
  anexar?: (cobrancaId: string, d: { alvo: 'pagamento' | 'repasse'; pagamentoId?: string }, arquivo: File) => Promise<void> | void
  /**
   * Boleto e conferência do comprovante do cliente (`cobrancasAluguel`, que não vê comissão nem repasse).
   * Separado de `podeEditar`: são permissões distintas na matriz, e o servidor repete a checagem de cada uma.
   */
  podeCobrar?: boolean
  /** `valores`: sem ele a lista é recortada (sem repasse nem comprovante do pagamento), igual ao servidor. */
  veValores?: boolean
  anexarBoleto?: (cobrancaId: string, arquivo: File, linhaDigitavel: string) => Promise<string | null>
  aceitarComprovante?: (cobrancaId: string, comprovanteId: string, d: DadosRecebimentoForm) => Promise<string | null>
  recusarComprovante?: (cobrancaId: string, comprovanteId: string, motivo: string) => Promise<string | null>
  verComprovante?: (cc: ComprovanteCliente) => void
}>()
const emit = defineEmits<{ gerar: [competencia: string] }>()

const lista = computed(() => props.cobrancas.map((c) => visaoDaCobranca(c, props.veValores ?? false)))
const competencia = ref(hojeISO(agoraBrasilData()).slice(0, 7))
// O dia no fuso do painel, a mesma base do Financeiro: é isso que faz as duas telas concordarem.
const hoje = computed(() => hojeISO(agoraBrasilData()))
const cfg = computed(() => props.encargos ?? ENCARGOS_PADRAO)
const dev = (c: Cobranca) => devidoDaCobranca(c, hoje.value, cfg.value)

const dia = (iso: string) => iso.split('-').reverse().join('/')
const TOM: Record<SituacaoCobranca, string> = {
  paga: 'bg-[#d1fae5] text-[#064e3b]',
  parcial: 'bg-[#dbeafe] text-[#1e3a8a]',
  atrasada: 'bg-[#fee2e2] text-[#7f1d1d]',
  aberta: 'bg-[#fef3c7] text-[#78350f]',
}
// Parcial já vencida segue sinalizada como atraso no texto (a etiqueta é «Parcial»).
const emAtraso = (c: Cobranca) => !c.pago && dev(c).vencida

const modal = ref<{ abrir: (c: ContextoRecebimento) => void } | null>(null)
const modalBoleto = ref<{ abrir: (c: { titulo: string; substituindo: boolean }) => void } | null>(null)
const modalRecusa = ref<{ abrir: (c: { titulo: string }) => void } | null>(null)
const alvo = ref<{ acao: 'pagar' | 'repassar' | 'aceitar'; id: string; comprovanteId?: string } | null>(null)
const inicial = ref<{ valor: number; data: string; comprovante: string } | undefined>()
const confirmar = (d: DadosRecebimentoForm, arquivo: File | null) => {
  const a = alvo.value!
  return a.acao === 'aceitar' ? props.aceitarComprovante!(a.id, a.comprovanteId!, d) : props.registrar(a.acao, a.id, d, arquivo)
}

function resumoDe(c: Cobranca) {
  const d = dev(c)
  const resumo = [{ rotulo: 'Aluguel', valor: c.valor }]
  if (d.encargos.dias) resumo.push({ rotulo: `Multa (${d.encargos.dias} dias de atraso)`, valor: d.encargos.multa }, { rotulo: 'Juros', valor: d.encargos.juros })
  if (d.pago) resumo.push({ rotulo: 'Já pago', valor: d.pago })
  resumo.push({ rotulo: 'Falta pagar', valor: d.saldo })
  return resumo
}

/** O modal lê `inicial` ao abrir; sem esperar o `nextTick` ele abriria com o valor da abertura anterior. */
async function abrirRecebimento(ctx: ContextoRecebimento, ini?: { valor: number; data: string; comprovante: string }) {
  inicial.value = ini
  await nextTick()
  modal.value?.abrir(ctx)
}

function abrirPagamento(c: Cobranca) {
  alvo.value = { acao: 'pagar', id: c.id }
  void abrirRecebimento({ modo: 'pagamento', titulo: `Cobrança de ${c.competencia}, vence em ${dia(c.vencimento)}.`, sugerido: dev(c).saldo, resumo: resumoDe(c) })
}
function abrirAceite(c: Cobranca, cc: ComprovanteCliente) {
  alvo.value = { acao: 'aceitar', id: c.id, comprovanteId: cc.id }
  void abrirRecebimento(
    { modo: 'pagamento', titulo: `Comprovante enviado por ${cc.enviadoPor} para a cobrança de ${c.competencia}, vence em ${dia(c.vencimento)}. Confira o valor e a data antes de aceitar.`, sugerido: dev(c).saldo, resumo: resumoDe(c) },
    { valor: cc.valor, data: cc.data, comprovante: cc.nome },
  )
}
function abrirRepasse(c: Cobranca) {
  if (!c.repasse) return
  const falta = Math.round((c.repasse.valor - (c.repasse.repassado ?? 0)) * 100) / 100
  alvo.value = { acao: 'repassar', id: c.id }
  void abrirRecebimento({ modo: 'repasse', titulo: `Repasse ao locador de ${c.competencia} (aluguel menos a taxa).`, sugerido: falta, resumo: [{ rotulo: 'A repassar', valor: c.repasse.valor }, { rotulo: 'Falta repassar', valor: falta }] })
}

const cobrancaDoBoleto = ref<string | null>(null)
function abrirBoleto(c: Cobranca) {
  cobrancaDoBoleto.value = c.id
  modalBoleto.value?.abrir({ titulo: `Cobrança de ${c.competencia}, vence em ${dia(c.vencimento)}.`, substituindo: !!c.boleto })
}
const enviarBoleto = (arquivo: File, linha: string) => props.anexarBoleto!(cobrancaDoBoleto.value!, arquivo, linha)

const alvoRecusa = ref<{ cobrancaId: string; comprovanteId: string } | null>(null)
function abrirRecusa(c: Cobranca, cc: ComprovanteCliente) {
  alvoRecusa.value = { cobrancaId: c.id, comprovanteId: cc.id }
  modalRecusa.value?.abrir({ titulo: `Comprovante enviado por ${cc.enviadoPor} para a cobrança de ${c.competencia} (${brl(cc.valor)} em ${dia(cc.data)}).` })
}
const recusar = (motivo: string) => props.recusarComprovante!(alvoRecusa.value!.cobrancaId, alvoRecusa.value!.comprovanteId, motivo)

// Cor só por token do tema: o painel tem claro e escuro, e cor fixa some num deles.
const TOM_SELO: Record<SeloCobranca['tom'], string> = {
  neutro: 'border-[var(--line-2)] bg-[var(--surface)] text-[var(--ink)]',
  atencao: 'border-[var(--line-2)] bg-[var(--brand-ghost)] text-[var(--ink)]',
}

function escolher(e: Event, cobrancaId: string, alvo: { alvo: 'pagamento' | 'repasse'; pagamentoId?: string }) {
  const el = e.target as HTMLInputElement
  const arquivo = el.files?.[0]
  el.value = ''
  if (arquivo) void props.anexar?.(cobrancaId, alvo, arquivo)
}
const botaoAnexo =
  'inline-flex min-h-11 cursor-pointer items-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-label)] font-bold hover:bg-[var(--brand-ghost)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--brand)]'
const botao =
  'inline-flex min-h-11 cursor-pointer items-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 font-bold hover:bg-[var(--brand-ghost)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]'
</script>

<template>
  <section class="[display:grid] gap-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="cobrancas-titulo">
    <h2 id="cobrancas-titulo" class="m-0 text-[length:var(--fs-body)] font-bold">{{ veValores ? 'Cobranças e repasses' : 'Cobranças' }}</h2>
    <form v-if="podeEditar" class="flex flex-wrap items-end gap-2" @submit.prevent="emit('gerar', competencia)">
      <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
        Competência
        <input v-model="competencia" type="month" class="min-h-11 rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3" data-testid="cobranca-competencia" />
      </label>
      <button type="submit" class="min-h-11 cursor-pointer rounded-[10px] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90" data-testid="gerar-cobranca">Gerar cobrança</button>
    </form>
    <p v-if="!lista.length" class="m-0 text-[var(--ink-soft)]">Nenhuma cobrança gerada.</p>
    <ul v-else class="m-0 flex list-none flex-col gap-2 p-0" data-testid="cobrancas">
      <li v-for="c in lista" :key="c.id" :id="`cb-${c.competencia}`" class="scroll-mt-24 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-3 py-2" :class="emAtraso(c) ? 'border-[#b91c1c]' : 'border-[var(--line)]'" :data-testid="`cobranca-${c.competencia}`" :data-situacao="dev(c).situacao">
        <div class="min-w-0 flex-1">
          <strong class="block">{{ c.competencia }} · {{ brl(c.valor) }}</strong>
          <small class="whitespace-nowrap text-[var(--ink-soft)]">Vence em {{ dia(c.vencimento) }}</small>
          <small v-if="dev(c).encargos.dias && !c.pago" class="block font-semibold text-[var(--danger)]" data-testid="encargos">
            {{ dev(c).encargos.dias }} {{ dev(c).encargos.dias === 1 ? 'dia' : 'dias' }} de atraso · original {{ brl(c.valor) }} + multa {{ brl(dev(c).encargos.multa) }} + juros {{ brl(dev(c).encargos.juros) }} = <strong>{{ brl(dev(c).encargos.atualizado) }}</strong>
          </small>
          <small v-if="dev(c).pago && !c.pago" class="block text-[var(--ink-soft)]" data-testid="parcial">Pago {{ brl(dev(c).pago) }} · falta {{ brl(dev(c).saldo) }}</small>
          <small v-if="c.pagamentos?.length" class="block text-[var(--ink-soft)]">
            Recebido: <span v-for="(p, i) in c.pagamentos" :key="p.id">{{ i ? '; ' : '' }}{{ brl(p.valor) }} em {{ dia(p.data) }} ({{ p.forma }})<template v-if="p.comprovante"> · comprovante: {{ p.comprovante }}</template></span>
          </small>
          <div v-for="p in c.pagamentos?.filter((x) => !x.comprovante)" :key="`sc-${p.id}`" class="mt-1 flex flex-wrap items-center gap-2" data-testid="sem-comprovante">
            <span class="rounded-lg bg-[#fef3c7] px-2.5 py-1 text-[length:var(--fs-caption)] font-bold text-[#78350f]">Sem comprovante: pagamento de {{ brl(p.valor) }} em {{ dia(p.data) }}</span>
            <label v-if="podeEditar && anexar" :class="botaoAnexo">
              Anexar comprovante<span class="sr-only"> do pagamento de {{ c.competencia }}</span>
              <input type="file" class="sr-only" data-testid="anexar-pagamento" @change="escolher($event, c.id, { alvo: 'pagamento', pagamentoId: p.id })" />
            </label>
          </div>
          <div v-if="c.repasse?.data && !c.repasse.comprovante" class="mt-1 flex flex-wrap items-center gap-2" data-testid="sem-comprovante-repasse">
            <span class="rounded-lg bg-[#fef3c7] px-2.5 py-1 text-[length:var(--fs-caption)] font-bold text-[#78350f]">Sem comprovante: repasse</span>
            <label v-if="podeEditar && anexar" :class="botaoAnexo">
              Anexar comprovante<span class="sr-only"> do repasse de {{ c.competencia }}</span>
              <input type="file" class="sr-only" data-testid="anexar-repasse" @change="escolher($event, c.id, { alvo: 'repasse' })" />
            </label>
          </div>
          <div v-if="selosDaCobranca(c).length" class="mt-1 flex flex-wrap gap-1.5" data-testid="selos-cobranca">
            <span v-for="selo in selosDaCobranca(c)" :key="selo.chave" class="rounded-full border px-2.5 py-0.5 text-[length:var(--fs-caption)] font-bold" :class="TOM_SELO[selo.tom]" :data-selo="selo.chave">{{ selo.rotulo }}</span>
          </div>
          <small v-if="c.boleto" class="mt-1 block text-[var(--ink-soft)]" data-testid="boleto-nome">Boleto: {{ c.boleto.nome }} · anexado por {{ c.boleto.anexadoPor }} em {{ c.boleto.anexadoEm }}</small>
          <div v-for="cc in comprovantesPendentes(c)" :key="cc.id" class="mt-2 [display:grid] gap-2 rounded-[10px] border border-[var(--line-2)] bg-[var(--surface)] p-2.5" data-testid="comprovante-pendente">
            <span class="text-[length:var(--fs-label)]">
              <strong>{{ cc.nome }}</strong> · o cliente informou {{ brl(cc.valor) }} em {{ dia(cc.data) }}<template v-if="cc.enviadoPor"> · enviado por {{ cc.enviadoPor }} em {{ cc.enviadoEm }}</template>
            </span>
            <div class="flex flex-wrap gap-2">
              <button v-if="verComprovante" type="button" :class="botao" data-testid="ver-comprovante-cliente" @click="verComprovante(cc)">Ver<span class="sr-only"> comprovante {{ cc.nome }}</span></button>
              <!-- Aceitar baixa a cobrança, e cobrança paga não aceita outra baixa; recusar segue valendo para o cliente saber. -->
              <button v-if="podeCobrar && !c.pago" type="button" :class="botao" data-testid="aceitar-comprovante" @click="abrirAceite(c, cc)">Aceitar<span class="sr-only"> comprovante {{ cc.nome }}</span></button>
              <button v-if="podeCobrar" type="button" :class="botao" data-testid="recusar-comprovante" @click="abrirRecusa(c, cc)">Recusar<span class="sr-only"> comprovante {{ cc.nome }}</span></button>
            </div>
          </div>
        </div>
        <span class="rounded-full px-2.5 py-0.5 text-[length:var(--fs-caption)] font-bold" :class="TOM[dev(c).situacao]" data-testid="situacao-cobranca">
          {{ ROTULO_SITUACAO_COBRANCA[dev(c).situacao] }}
        </span>
        <span v-if="c.repasse" class="rounded-full px-2.5 py-0.5 text-[length:var(--fs-caption)] font-bold" :class="c.repasse.feito ? 'bg-[#d1fae5] text-[#064e3b]' : 'bg-[#fef3c7] text-[#78350f]'">
          Repasse {{ brl(c.repasse.valor) }} · {{ c.repasse.feito ? 'feito' : c.repasse.repassado ? `parcial (${brl(c.repasse.repassado)})` : 'pendente' }}
        </span>
        <button v-if="podeCobrar && !c.pago && anexarBoleto" type="button" :class="botao" data-testid="anexar-boleto" @click="abrirBoleto(c)">
          {{ c.boleto ? 'Substituir boleto' : 'Anexar boleto' }}<span class="sr-only"> de {{ c.competencia }}</span>
        </button>
        <button v-if="podeEditar && !c.pago" type="button" :class="botao" data-testid="pagar" @click="abrirPagamento(c)">
          Registrar pagamento<span class="sr-only"> de {{ c.competencia }}</span>
        </button>
        <button v-if="podeEditar && c.pago && c.repasse && !c.repasse.feito" type="button" :class="botao" data-testid="repassar" @click="abrirRepasse(c)">
          Registrar repasse<span class="sr-only"> de {{ c.competencia }}</span>
        </button>
      </li>
    </ul>
    <GestaoRecebimentoModal ref="modal" :enviar="confirmar" :inicial="inicial" />
    <GestaoBoletoModal ref="modalBoleto" :enviar="enviarBoleto" />
    <GestaoRecusaComprovanteModal ref="modalRecusa" :recusar="recusar" />
  </section>
</template>
