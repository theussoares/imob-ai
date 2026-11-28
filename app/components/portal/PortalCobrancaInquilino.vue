<script setup lang="ts">
import type { CobrancaInquilino, LocacaoInquilino } from '~~/shared/models/portal-gestao'
import { falhaDaAcao } from '~~/shared/utils/portal-falha'
import { acoesDaCobranca, comprovanteAtual, diaMesDoPedido, ROTULO_SITUACAO_CLIENTE } from '~~/shared/utils/portal-financeiro'
import { linkSegundaVia } from '~~/shared/utils/segunda-via'

/**
 * Uma cobrança do inquilino: o cartão completo (em aberto) ou a linha do histórico (`compacta`).
 *
 * O que ela oferece vem de `acoesDaCobranca` (testada): nada em locação encerrada nem em cobrança paga. O
 * envio do comprovante sobe para a página (`comprovante`), que tem um modal só para todas as cobranças.
 */
const props = defineProps<{ cobranca: CobrancaInquilino; locacao: LocacaoInquilino; hoje: string; compacta?: boolean }>()
const emit = defineEmits<{ comprovante: [cobranca: CobrancaInquilino] }>()

const tenant = useTenant()
const { nome } = usePortalNome()

const c = computed(() => props.cobranca)
const acoes = computed(() => acoesDaCobranca(c.value, { encerrada: props.locacao.encerrada, hoje: props.hoje }))
const comprovante = computed(() => comprovanteAtual(c.value))
const base = computed(() => `/api/portal/locacoes/${encodeURIComponent(props.locacao.id)}`)
/**
 * Boleto, comprovante e segunda via são só do inquilino, e o servidor fixa esse papel no código: o `?papel=`
 * não decide nada lá. Vai mesmo assim para que toda chamada de locação do portal tenha a mesma forma de
 * `[id].get.ts` e de `documentos/[docId].post.ts`; um endpoint futuro que passe a ler o papel não recebe
 * pedido sem ele de uma tela esquecida.
 */
const PAPEL = { papel: 'inquilino' } as const

// ---- Downloads (boleto e comprovante enviado) ----

const baixando = ref<'boleto' | 'comprovante' | null>(null)
const erroAcao = ref('')

/**
 * `location.assign` e não `window.open`: depois do `await` o iOS recusa a janela nova sem avisar (ver
 * `portal-mobile.test.ts`), e a URL assinada já vem marcada como anexo, então o navegador baixa sem sair daqui.
 */
async function baixar(tipo: 'boleto' | 'comprovante') {
  if (baixando.value) return
  erroAcao.value = ''
  baixando.value = tipo
  try {
    const { url } =
      tipo === 'boleto'
        ? await portalFetch<{ url: string }>(`${base.value}/boleto`, { method: 'POST', query: PAPEL, body: { cobrancaId: c.value.id } })
        : await portalFetch<{ url: string }>(`${base.value}/comprovante/baixar`, {
            method: 'POST',
            query: PAPEL,
            body: { cobrancaId: c.value.id, comprovanteId: comprovante.value?.id },
          })
    window.location.assign(url)
  } catch (e) {
    erroAcao.value = falhaDaAcao(e, 'baixar').mensagem
  } finally {
    baixando.value = null
  }
}

// ---- Linha digitável ----

const copiada = ref(false)
let timerCopia: ReturnType<typeof setTimeout> | undefined
async function copiarLinha() {
  const linha = c.value.boleto?.linhaDigitavel
  if (!linha) return
  try {
    await navigator.clipboard.writeText(linha)
    copiada.value = true
    clearTimeout(timerCopia)
    timerCopia = setTimeout(() => (copiada.value = false), 2500)
  } catch {
    // Sem permissão de área de transferência (navegador antigo, http): a linha continua na tela, selecionável.
    erroAcao.value = 'Não foi possível copiar. Selecione o número e copie manualmente.'
  }
}
onBeforeUnmount(() => clearTimeout(timerCopia))

// ---- Segunda via ----

const pedidoLocal = ref<string | null>(null)
const pedidoEm = computed(() => pedidoLocal.value ?? c.value.segundaViaPedidaEm)
const falhaSegundaVia = ref('')
const pedidoSemWhats = ref(false)

const linkWhats = computed(() =>
  linkSegundaVia(tenant.value?.whatsapp ?? null, {
    nome: nome.value ?? '',
    imovel: props.locacao.imovel.endereco,
    codigo: props.locacao.id,
    competencia: c.value.competencia,
    vencimento: c.value.vencimento,
    // `saldo` e não `atualizado`: num pagamento parcial, o que falta pagar é o que a pessoa pede no boleto novo.
    valorAtualizado: c.value.saldo,
  }),
)
const emailImobiliaria = computed(() => tenant.value?.email?.trim() || null)

/**
 * Registra o pedido no histórico da locação SEM `await` no clique: o link do WhatsApp é um `<a>` que o
 * navegador abre no mesmo gesto, e esperar a resposta antes faria o iOS bloquear a janela. O registro vai em
 * paralelo; se falhar, a pessoa já está no WhatsApp com a mensagem pronta, e a tela oferece registrar de novo.
 * Alternativa descartada: registrar primeiro e abrir depois, que no iPhone não abriria nada.
 */
function registrarSegundaVia() {
  falhaSegundaVia.value = ''
  portalFetch<{ pedidoEm: string }>(`${base.value}/segunda-via`, { method: 'POST', query: PAPEL, body: { cobrancaId: c.value.id } })
    .then((r) => {
      pedidoLocal.value = r.pedidoEm
    })
    .catch((e) => {
      falhaSegundaVia.value = falhaDaAcao(e, 'segundaVia').mensagem
    })
}

function pedirSemWhats() {
  pedidoSemWhats.value = true
  registrarSegundaVia()
}

const classeSituacao = computed(() => `sit sit-${c.value.situacao}`)
</script>

<template>
  <article :class="['cob', { 'cob-compacta': compacta }]">
    <header class="cob-topo">
      <div class="cob-mes">
        <b>{{ mesPorExtenso(c.competencia) }}</b>
        <small>Vencimento {{ dataBR(c.vencimento) }}</small>
      </div>
      <span :class="classeSituacao">{{ ROTULO_SITUACAO_CLIENTE[c.situacao] }}</span>
    </header>

    <dl class="cob-valores">
      <div>
        <dt>Aluguel</dt>
        <dd>{{ dinheiroBR(c.valor) }}</dd>
      </div>
      <div v-if="c.situacao !== 'paga'">
        <dt>A pagar hoje</dt>
        <dd class="cob-saldo">{{ dinheiroBR(c.saldo) }}</dd>
      </div>
    </dl>
    <p v-if="c.situacao !== 'paga' && c.saldo !== c.valor" class="cob-nota">
      {{ c.saldo > c.valor ? 'Com multa e juros calculados até hoje.' : 'Já descontado o que foi pago.' }}
    </p>

    <!-- Estado do comprovante enviado: o recusado diz por quê, para a pessoa não mandar o mesmo arquivo de novo. -->
    <div v-if="comprovante && !locacao.encerrada" :class="['cob-comp', `cob-comp-${comprovante.estado}`]">
      <p v-if="comprovante.estado === 'pendente'"><AppIcon name="clock" /> Comprovante enviado, em conferência pela imobiliária.</p>
      <p v-else-if="comprovante.estado === 'recusado'">
        <AppIcon name="alert" /> Comprovante recusado<template v-if="comprovante.motivo">: {{ comprovante.motivo }}</template>
      </p>
      <p v-else><AppIcon name="check" /> Comprovante aceito.</p>
      <button type="button" class="cob-link" :disabled="baixando !== null" @click="baixar('comprovante')">
        {{ baixando === 'comprovante' ? 'Abrindo…' : 'Ver arquivo enviado' }}
      </button>
    </div>

    <template v-if="!compacta && acoes.boleto && c.boleto?.linhaDigitavel">
      <div class="cob-linha">
        <span class="cob-linha-rot">Linha digitável</span>
        <code>{{ c.boleto.linhaDigitavel }}</code>
        <button type="button" class="cob-sec" @click="copiarLinha">
          <AppIcon :name="copiada ? 'check' : 'copy'" /> {{ copiada ? 'Copiada' : 'Copiar' }}
        </button>
      </div>
    </template>

    <div v-if="acoes.boleto || acoes.enviarComprovante || acoes.segundaVia" class="cob-acoes">
      <button v-if="acoes.boleto" type="button" class="cob-pri" :disabled="baixando !== null" @click="baixar('boleto')">
        <AppIcon name="download" /> {{ baixando === 'boleto' ? 'Abrindo…' : 'Baixar boleto' }}
      </button>
      <button v-if="acoes.enviarComprovante" type="button" class="cob-sec" @click="emit('comprovante', c)">
        <AppIcon name="notes" /> {{ comprovante?.estado === 'recusado' ? 'Enviar outro comprovante' : 'Enviar comprovante' }}
      </button>
      <template v-if="acoes.segundaVia">
        <a v-if="linkWhats" :href="linkWhats" target="_blank" rel="noopener noreferrer" class="cob-sec" @click="registrarSegundaVia">
          <AppIcon name="wa" /> Pedir segunda via
        </a>
        <button v-else type="button" class="cob-sec" @click="pedirSemWhats"><AppIcon name="mail" /> Pedir segunda via</button>
      </template>
    </div>

    <p v-if="acoes.segundaVia && pedidoEm" class="cob-nota">Segunda via pedida em {{ diaMesDoPedido(pedidoEm) }}.</p>
    <p v-if="acoes.segundaVia && !linkWhats && pedidoSemWhats" class="cob-nota">
      <template v-if="emailImobiliaria">
        Para receber o boleto novo, escreva para
        <a :href="`mailto:${emailImobiliaria}`">{{ emailImobiliaria }}</a>.
      </template>
      <template v-else>A imobiliária não cadastrou WhatsApp nem e-mail. Procure o atendimento que ela já usa com você.</template>
    </p>
    <p v-if="falhaSegundaVia" class="cob-aviso" role="alert">
      O pedido não ficou registrado: {{ falhaSegundaVia }}
      <button type="button" class="cob-link" @click="registrarSegundaVia">Tentar de novo</button>
    </p>
    <p v-if="erroAcao" class="cob-aviso" role="alert">{{ erroAcao }}</p>
  </article>
</template>

<style scoped>
.cob {
  display: grid;
  gap: 12px;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.cob-compacta {
  gap: 8px;
  padding: 14px 16px;
}
.cob-topo {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.cob-mes {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.cob-mes b {
  font-size: var(--fs-body);
  text-transform: capitalize;
}
.cob-mes small {
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.sit {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink-soft);
  font-size: var(--fs-caption);
  font-weight: 700;
  white-space: nowrap;
}
.sit-atrasada {
  background: var(--danger-ghost);
  color: var(--danger);
}
.sit-aberta,
.sit-parcial,
.sit-em-conferencia {
  background: var(--brand-ghost);
  color: var(--ink);
}
.cob-valores {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 28px;
  margin: 0;
}
.cob-valores div {
  display: flex;
  flex-direction: column;
}
.cob-valores dt {
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
.cob-valores dd {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 700;
}
.cob-saldo {
  font-size: var(--fs-title) !important;
}
.cob-nota {
  margin: 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.cob-nota a {
  color: var(--ink);
  font-weight: 700;
  overflow-wrap: anywhere;
}
.cob-comp {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface);
  font-size: var(--fs-label);
}
.cob-comp p {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
}
.cob-comp-recusado {
  background: var(--danger-ghost);
  color: var(--danger);
}
.cob-comp-pendente {
  background: var(--brand-ghost);
}
.cob-linha {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}
.cob-linha-rot {
  width: 100%;
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
.cob-linha code {
  flex: 1 1 200px;
  min-width: 0;
  font-size: var(--fs-label);
  overflow-wrap: anywhere;
  user-select: all;
}
.cob-acoes {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.cob-pri,
.cob-sec {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 10px;
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}
.cob-pri {
  border: 0;
  background: var(--gestao-amarelo);
  color: #17171a;
}
.cob-sec {
  border: 1px solid var(--line-2);
  background: var(--paper);
  color: var(--ink);
}
.cob-sec:hover {
  background: var(--brand-ghost);
}
.cob-pri:disabled,
.cob-sec:disabled,
.cob-link:disabled {
  cursor: wait;
  opacity: 0.6;
}
.cob-link {
  padding: 4px 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  font-weight: 700;
  text-decoration: underline;
  cursor: pointer;
}
.cob-pri:focus-visible,
.cob-sec:focus-visible,
.cob-link:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.cob-aviso {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--danger-line);
  border-radius: 8px;
  background: var(--danger-ghost);
  color: var(--danger);
  font-size: var(--fs-label);
  font-weight: 600;
}
</style>
