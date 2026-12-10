<script setup lang="ts">
import type { CobrancaInquilino, LocacaoInquilino } from '~~/shared/models/portal-gestao'
import { falhaDaAcao } from '~~/shared/utils/portal-falha'
import {
  acoesDaCobranca,
  avisoDoBoleto,
  comprovanteAtual,
  diaMesDoPedido,
  ROTULO_SITUACAO_CLIENTE,
  SIMBOLO_SITUACAO_CLIENTE,
} from '~~/shared/utils/portal-financeiro'
import { linkSegundaVia } from '~~/shared/utils/segunda-via'

/**
 * Uma cobrança do inquilino: o cartão completo (em aberto) ou a linha do histórico (`compacta`).
 *
 * O que ela oferece vem de `acoesDaCobranca` (testada): nada em locação encerrada nem em cobrança paga. O
 * envio do comprovante sobe para a página (`comprovante`), que tem um modal só para todas as cobranças.
 */
const props = defineProps<{ cobranca: CobrancaInquilino; locacao: LocacaoInquilino; hoje: string; compacta?: boolean; naBarra?: boolean }>()
const emit = defineEmits<{ comprovante: [cobranca: CobrancaInquilino] }>()

const tenant = useTenant()
const { nome } = usePortalNome()

/**
 * Sem rede ou com a sessão expirada, o que chama o servidor fica bloqueado com `aria-disabled` e não `disabled`:
 * o botão continua no foco e o motivo, em `aria-describedby`, é lido. O navegador ainda entrega o clique e o
 * Enter, então cada handler confere `bloqueio` antes de agir. Copiar a linha digitável fica de fora: o número
 * já está na tela e não usa rede.
 */
const bloqueio = usePortalBloqueio('cobranca')

const c = computed(() => props.cobranca)
// Por cobrança: vários cartões na mesma página não podem repetir o id do motivo.
const idMotivo = computed(() => `cob-motivo-${c.value.id}`)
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
 * O erro do boleto mora ao lado do botão. Na barra do celular o botão foi teleportado para o pé da tela, e um
 * `role="alert"` no cartão ficaria fora da vista de quem acabou de tocar: o leitor de tela anuncia, mas quem
 * enxerga só vê o «Abrindo…» voltar a «Baixar boleto» sem explicação. Os outros erros (copiar, ver comprovante)
 * nascem no cartão e ficam nele.
 */
const erroDoBoleto = ref(false)
// Computado e não gravado no clique: se a cobrança deixa a barra (outra passou a ser a do pé), o erro volta ao cartão.
const erroNaBarra = computed(() => erroDoBoleto.value && !!props.naBarra)

/**
 * `location.assign` e não `window.open`: depois do `await` o iOS recusa a janela nova sem avisar (ver
 * `portal-mobile.test.ts`), e a URL assinada já vem marcada como anexo, então o navegador baixa sem sair daqui.
 */
async function baixar(tipo: 'boleto' | 'comprovante') {
  if (bloqueio.value) return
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
    erroDoBoleto.value = tipo === 'boleto'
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
    erroDoBoleto.value = false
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
  if (bloqueio.value) return
  falhaSegundaVia.value = ''
  portalFetch<{ pedidoEm: string }>(`${base.value}/segunda-via`, { method: 'POST', query: PAPEL, body: { cobrancaId: c.value.id } })
    .then((r) => {
      pedidoLocal.value = r.pedidoEm
    })
    .catch((e) => {
      falhaSegundaVia.value = falhaDaAcao(e, 'segundaVia').mensagem
    })
}

/**
 * O `<a>` bloqueado continua link com `href` (não some do foco), mas o clique não pode abrir o WhatsApp sem
 * rede: `preventDefault` segura a navegação. Desbloqueado, segue o caminho de sempre, sem `await` (ver acima).
 */
function cliqueSegundaVia(e: Event) {
  if (bloqueio.value) {
    e.preventDefault()
    return
  }
  registrarSegundaVia()
}

function pedirComprovante(cobranca: CobrancaInquilino) {
  if (bloqueio.value) return
  emit('comprovante', cobranca)
}

function pedirSemWhats() {
  if (bloqueio.value) return
  pedidoSemWhats.value = true
  registrarSegundaVia()
}

const mes = computed(() => nomeDoMes(c.value.competencia))
const aviso = computed(() => avisoDoBoleto(c.value, { encerrada: props.locacao.encerrada }))
const { selecionada } = usePortalLocacao()
const query = computed(() => (selecionada.value ? { l: selecionada.value.id, p: selecionada.value.papel } : undefined))

const classeSituacao = computed(() => `sit sit-${c.value.situacao}`)
</script>

<template>
  <article :class="['cob', { 'cob-compacta': compacta }]">
    <header class="cob-topo">
      <div class="cob-mes">
        <b>{{ tituloDoMes(c.competencia) }}</b>
        <small>Vencimento {{ dataBR(c.vencimento) }}</small>
      </div>
      <span :class="classeSituacao"><span aria-hidden="true">{{ SIMBOLO_SITUACAO_CLIENTE[c.situacao] }}</span> {{ ROTULO_SITUACAO_CLIENTE[c.situacao] }}</span>
    </header>

    <!-- Histórico: só consulta. O valor fica na linha para o inquilino achar o que pagou sem abrir nada. O comprovante
         enviado continua alcançável: é a prova do pagamento que a pessoa guarda, e a tela anterior o oferecia. -->
    <template v-if="compacta">
      <div class="cob-pago-linha">
        <p class="cob-pago">{{ dinheiroBR(c.valor) }}</p>
        <button
          v-if="comprovante"
          type="button"
          class="cob-link"
          :disabled="baixando !== null"
          :aria-label="`Ver comprovante enviado de ${mes}`"
          :aria-disabled="bloqueio ? 'true' : undefined"
          :aria-describedby="bloqueio ? idMotivo : undefined"
          @click="baixar('comprovante')"
        >
          {{ baixando === 'comprovante' ? 'Abrindo…' : 'Ver comprovante enviado' }}
        </button>
      </div>
      <p v-if="bloqueio && comprovante" :id="idMotivo" class="cob-motivo">{{ bloqueio }}</p>
      <p v-if="erroAcao" class="cob-aviso" role="alert">{{ erroAcao }}</p>
    </template>

    <template v-else>
      <dl class="cob-valores">
        <div>
          <dt>Aluguel</dt>
          <dd>{{ dinheiroBR(c.valor) }}</dd>
        </div>
        <div v-if="c.situacao !== 'paga'">
          <dt>A pagar hoje</dt>
          <dd class="cob-saldo">{{ dinheiroQuebraNoCifrao(c.saldo) }}</dd>
        </div>
      </dl>
      <p v-if="c.situacao !== 'paga' && c.saldo !== c.valor" class="cob-nota">
        {{ c.saldo > c.valor ? 'Com multa e juros calculados até hoje.' : 'Já descontado o que foi pago.' }}
      </p>

      <!-- Estado do comprovante enviado: o recusado diz por quê, para a pessoa não mandar o mesmo arquivo de novo. -->
      <div v-if="comprovante && !locacao.encerrada" :class="['cob-comp', `cob-comp-${comprovante.estado}`]">
        <p v-if="comprovante.estado === 'pendente'"><AppIcon name="clock" /> Comprovante enviado, em conferência pela imobiliária.</p>
        <p v-else-if="comprovante.estado === 'recusado'">
          <span aria-hidden="true">×</span> Comprovante recusado<template v-if="comprovante.motivo">: {{ comprovante.motivo }}</template>
        </p>
        <p v-else><AppIcon name="check" /> Comprovante aceito.</p>
        <button type="button" class="cob-link" :disabled="baixando !== null" :aria-disabled="bloqueio ? 'true' : undefined" :aria-describedby="bloqueio ? idMotivo : undefined" @click="baixar('comprovante')">
          {{ baixando === 'comprovante' ? 'Abrindo…' : 'Ver arquivo enviado' }}
        </button>
        <NuxtLink v-if="c.situacao === 'em-conferencia'" :to="{ path: '/area-cliente/ajuda', query }" class="cob-link">
          Mandou o arquivo errado? Fale com a imobiliária
        </NuxtLink>
      </div>

      <p v-if="aviso" class="cob-nota">{{ aviso }}</p>

      <div v-if="acoes.boleto && c.boleto?.linhaDigitavel" class="cob-linha">
        <span class="cob-linha-rot">Linha digitável</span>
        <code>{{ c.boleto.linhaDigitavel }}</code>
        <button type="button" class="cob-sec" :aria-label="`Copiar a linha digitável de ${mes}`" @click="copiarLinha">
          <AppIcon :name="copiada ? 'check' : 'copy'" /> {{ copiada ? 'Copiada' : 'Copiar' }}
        </button>
        <span class="sr" role="status">{{ copiada ? `Linha digitável de ${mes} copiada` : '' }}</span>
      </div>

      <div v-if="acoes.boleto || acoes.enviarComprovante || acoes.segundaVia" class="cob-acoes">
        <template v-if="acoes.boleto">
          <!-- Em conferência o boleto já foi pago (ou o inquilino diz que foi): vira link, não chamada para pagar. -->
          <button
            v-if="c.situacao === 'em-conferencia'"
            type="button"
            class="cob-link"
            :disabled="baixando !== null"
            :aria-disabled="bloqueio ? 'true' : undefined" :aria-describedby="bloqueio ? idMotivo : undefined"
            @click="baixar('boleto')"
          >
            {{ baixando === 'boleto' ? 'Abrindo…' : `Baixar boleto de ${mes}` }}
          </button>
          <PortalBarraAcao v-else-if="naBarra" v-slot="{ bloqueada }" :rotulo="`Pagar ${mesPorExtenso(c.competencia)}`">
            <!-- Um filho só: a barra dá `flex: 1` a cada filho, e o erro como irmão do botão dividiria a linha com ele. -->
            <div class="cob-barra">
              <!-- Bloqueada, a barra volta para o cartão: o boleto fica ao lado de «Já paguei», no estilo secundário. -->
              <button
                type="button"
                :class="bloqueada ? 'cob-sec' : 'cob-pri'"
                :disabled="baixando !== null"
                :aria-disabled="bloqueio ? 'true' : undefined" :aria-describedby="bloqueio ? idMotivo : undefined"
                @click="baixar('boleto')"
              >
                <AppIcon name="download" /> {{ baixando === 'boleto' ? 'Abrindo…' : `Baixar boleto de ${mes}` }}
              </button>
              <p v-if="erroAcao && erroNaBarra" class="cob-aviso" role="alert">{{ erroAcao }}</p>
            </div>
          </PortalBarraAcao>
          <button v-else type="button" class="cob-sec" :disabled="baixando !== null" :aria-disabled="bloqueio ? 'true' : undefined" :aria-describedby="bloqueio ? idMotivo : undefined" @click="baixar('boleto')">
            <AppIcon name="download" /> {{ baixando === 'boleto' ? 'Abrindo…' : `Baixar boleto de ${mes}` }}
          </button>
        </template>
        <button
          v-if="acoes.enviarComprovante"
          type="button"
          class="cob-sec"
          :aria-label="comprovante?.estado === 'recusado' ? `Enviar outro comprovante de ${mes}` : `Já paguei: enviar comprovante de ${mes}`"
          :aria-disabled="bloqueio ? 'true' : undefined" :aria-describedby="bloqueio ? idMotivo : undefined"
          @click="pedirComprovante(c)"
        >
          <AppIcon name="notes" /> {{ comprovante?.estado === 'recusado' ? 'Enviar outro comprovante' : 'Já paguei: enviar comprovante' }}
        </button>
        <template v-if="acoes.segundaVia">
          <a
            v-if="linkWhats"
            :href="linkWhats"
            target="_blank"
            rel="noopener noreferrer"
            class="cob-link"
            :aria-label="`Boleto vencido? Pedir segunda via de ${mes}`"
            :aria-disabled="bloqueio ? 'true' : undefined" :aria-describedby="bloqueio ? idMotivo : undefined"
            @click="cliqueSegundaVia"
          >
            Boleto vencido? Pedir segunda via
          </a>
          <button
            v-else
            type="button"
            class="cob-link"
            :aria-label="`Boleto vencido? Pedir segunda via de ${mes}`"
            :aria-disabled="bloqueio ? 'true' : undefined" :aria-describedby="bloqueio ? idMotivo : undefined"
            @click="pedirSemWhats"
          >
            Boleto vencido? Pedir segunda via
          </button>
        </template>
      </div>

      <p v-if="bloqueio && (acoes.boleto || acoes.enviarComprovante || acoes.segundaVia || (comprovante && !locacao.encerrada))" :id="idMotivo" class="cob-motivo">{{ bloqueio }}</p>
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
      <p v-if="erroAcao && !erroNaBarra" class="cob-aviso" role="alert">{{ erroAcao }}</p>
    </template>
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
  min-height: 56px;
  padding: 14px 16px;
}
.cob-pago-linha {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px 12px;
}
.cob-pago {
  margin: 0;
  font-weight: 700;
}
.cob-pago-linha .cob-link {
  font-size: var(--fs-label);
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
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
}
.cob-mes small {
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.sit {
  padding: 3px 10px;
  /* Borda transparente na base: os selos com borda e os sem ela ficam da mesma altura, como no proprietário. */
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink-soft);
  font-size: var(--fs-caption);
  font-weight: 700;
}
.sit-atrasada {
  background: var(--danger-ghost);
  color: var(--danger);
}
.sit-aberta,
.sit-parcial,
.sit-em-conferencia {
  border: 1px solid var(--line-2);
  background: var(--surface);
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
  min-width: 0;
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
  /* A 188 px (fonte a 200% num celular de 375) o valor quebra depois do «R$» (`dinheiroQuebraNoCifrao`), nunca no
     meio do número: «2.552,50» em título mede uns 100 px e cabe nos 120 do cartão. */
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
  border: 1px solid var(--line-2);
  background: var(--surface);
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
.cob-barra {
  display: grid;
  gap: 8px;
}
.cob-sec {
  /* Com fonte grande, «Já paguei: enviar comprovante» numa linha só passava da largura do cartão. Quebrar entre
     palavras não basta: a 188 px (fonte a 200% num celular de 375) o cartão tem 120 px de conteúdo, e
     «comprovante» com ícone e respiro mede 141. `anywhere` só parte a palavra nesse extremo; a 375 nada muda. */
  min-width: 0;
  border: 1px solid var(--line-2);
  background: var(--paper);
  color: var(--ink);
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: center;
}
.cob-sec:hover {
  background: var(--surface);
}
.cob-pri:disabled,
.cob-sec:disabled,
.cob-link:disabled {
  cursor: wait;
  opacity: 0.6;
}
/* Bloqueado por falta de rede ou sessão: continua no foco, só perde a cara de clicável. Nunca amarelo. */
.cob-sec[aria-disabled='true'],
.cob-link[aria-disabled='true'] {
  cursor: not-allowed;
  opacity: 0.6;
}
.cob-motivo {
  margin: 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.cob-link {
  /* «Mandou o arquivo errado? Fale com a imobiliária» e «Ver comprovante enviado» no mesmo extremo de 188 px. */
  overflow-wrap: anywhere;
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
