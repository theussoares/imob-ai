<script setup lang="ts">
import { validarPagamento } from '~~/layers/gestao/domain/cobranca'
import type { CobrancaInquilino, LocacaoInquilino } from '~~/shared/models/portal-gestao'
import { ROTULO_SAIDA, saidaDaFalha, type SaidaFalha } from '~~/shared/utils/portal-falha'
import { hojeNoFuso, preencherComprovante } from '~~/shared/utils/portal-financeiro'
import { tamanhoArquivo } from '~~/shared/utils/portal-visao'
import { subirParaUrlAssinada } from '~~/shared/utils/upload-assinado'

/**
 * «Enviar comprovante» do inquilino, numa folha (`GestaoFolha`): arquivo, valor e data, em três idas ao
 * servidor (pedir a URL de upload, subir os bytes direto ao Storage, confirmar com valor e data), com os dois
 * passos visíveis enquanto acontecem. Substitui o modal centrado, em que o teclado do celular cobria os botões.
 *
 * Qualquer falha depois do arquivo escolhido recomeça do passo 1 («Enviar de novo»: novo `iniciar`, nova
 * subida), com o mesmo arquivo já preparado. O servidor apaga linha e objeto quando o comprovante não entra na
 * cobrança (`compensarEnvio`) ou quando os bytes não conferem, e daí em diante um `confirmar` repetido com o
 * mesmo `documentoId` só responde 404. Alternativa descartada (a primeira versão desta tela): guardar o
 * `documentoId` e repetir só o `confirmar`, para poupar o dado móvel. Ela só servia ao 422 de valor ou data, que
 * a tela já barra antes (`validarPagamento`), e nos outros casos deixava a pessoa num laço de «Tentar de novo»
 * que nunca dava certo. O custo de recomeçar é uma das 5 tentativas que o servidor aceita a cada 10 minutos. A
 * exceção é o 422 do início (regra da cobrança, como «já há comprovante em conferência»): reenviar daria a mesma
 * recusa, e a saída oferecida é voltar ao Financeiro (`saidaDaFalha`).
 *
 * Forma de pagamento não é perguntada: quem confere é a imobiliária, e o domínio exige uma forma — vai
 * «Outro», a mesma que o servidor grava para comprovante do cliente.
 */
const props = defineProps<{ locacaoId: string }>()
const emit = defineEmits<{ enviado: [locacao: LocacaoInquilino] }>()

type Preparado = Awaited<ReturnType<typeof prepararArquivoComprovante>>

const aberta = ref(false)
const cobranca = ref<CobrancaInquilino | null>(null)
const valor = ref<number | null>(null)
const data = ref('')
const hoje = ref('')
const escolhido = ref<Preparado | null>(null)
const preparando = ref(false)
const erroArquivo = ref('')
const erroValor = ref('')
const erroData = ref('')
const falha = ref<{ mensagem: string; saida: SaidaFalha } | null>(null)
const enviando = ref(false)
/** 0 fora do envio; 1 enquanto o arquivo sobe; 2 enquanto o servidor registra. */
const passo = ref<0 | 1 | 2>(0)
const pct = ref(0)

const campoCamera = ref<HTMLInputElement | null>(null)
const campoArquivo = ref<HTMLInputElement | null>(null)
const botaoTrocar = ref<HTMLButtonElement | null>(null)
const botaoEnviar = ref<HTMLButtonElement | null>(null)
const formEl = ref<HTMLFormElement | null>(null)

const id = useId()
const ids = {
  form: `cf-form-${id}`,
  ajudaArquivo: `cf-aa-${id}`,
  erroArquivo: `cf-ea-${id}`,
  valor: `cf-v-${id}`,
  ajudaValor: `cf-av-${id}`,
  erroValor: `cf-ev-${id}`,
  data: `cf-d-${id}`,
  ajudaData: `cf-ad-${id}`,
  erroData: `cf-ed-${id}`,
  falha: `cf-f-${id}`,
  aguarde: `cf-ag-${id}`,
}
const juntar = (...xs: (string | false)[]) => xs.filter(Boolean).join(' ') || undefined

const descricao = computed(() =>
  cobranca.value
    ? `Aluguel de ${mesPorExtenso(cobranca.value.competencia)}. A imobiliária confere e dá baixa; até lá a cobrança fica «em conferência».`
    : undefined,
)
const descArquivo = computed(() =>
  juntar(ids.ajudaArquivo, !!erroArquivo.value && ids.erroArquivo, falha.value?.saida === 'escolher' && ids.falha),
)
/** Fala só a mudança de passo: o percentual num `role="status"` seria lido a cada pedaço que sobe. */
const anuncio = computed(() => (passo.value === 1 ? 'Enviando o arquivo…' : passo.value === 2 ? 'Arquivo enviado. Registrando…' : ''))

/**
 * Cada escolha de arquivo ganha um número; o resultado de uma preparação mais velha (a foto anterior ainda
 * sendo reduzida quando a pessoa trocou) é descartado em vez de sobrescrever a escolha nova.
 */
let escolha = 0
let preparo: Promise<void> = Promise.resolve()
/**
 * A locação da cobrança aberta. O `watch` abaixo não fecha a folha no meio de um envio, e a pessoa pode trocar de
 * contrato no seletor enquanto o arquivo sobe: sem guardar a locação daqui, a falha ofereceria «Enviar de novo»
 * com o `cobrancaId` de um contrato sob o `locacaoId` de outro, e o sucesso acenderia «Comprovante enviado» no
 * contrato que não recebeu nada.
 */
let locacaoDaFolha = ''

function abrir(c: CobrancaInquilino) {
  if (enviando.value) return
  locacaoDaFolha = props.locacaoId
  cobranca.value = c
  hoje.value = hojeNoFuso()
  const sugerido = preencherComprovante(c, hoje.value)
  valor.value = sugerido.valor
  data.value = sugerido.data
  escolha++
  escolhido.value = null
  preparando.value = false
  erroArquivo.value = erroValor.value = erroData.value = ''
  falha.value = null
  aberta.value = true
}
defineExpose({ abrir })

function fechar() {
  if (!enviando.value) {
    aberta.value = false
    return
  }
  // Durante o envio a folha fica. Mas o Chrome fecha o `<dialog>` num segundo Esc sem `cancel` cancelável: o
  // elemento já fechou e `aberta` segue verdadeira, então o `watch` do `GestaoFolha` nunca chamaria `showModal`
  // de novo, e a falha (com «Enviar de novo») ficaria num diálogo invisível. Baixar e subir `aberta` no tick
  // seguinte reabre por ele. Alternativa descartada: mudar o `GestaoFolha`, que o painel da gestão divide e
  // onde a recusa de fechar é sempre do pai.
  const d = formEl.value?.closest('dialog')
  if (d && !d.open) {
    aberta.value = false
    void nextTick(() => {
      aberta.value = true
    })
  }
}
// Voltar do navegador troca o `?l=` com a folha aberta: ela não pode ficar mostrando a cobrança de outra locação.
watch(() => props.locacaoId, fechar)

function abrirSeletor(qual: 'camera' | 'arquivo') {
  if (enviando.value) return
  ;(qual === 'camera' ? campoCamera : campoArquivo).value?.click()
}

/** O botão que tinha o foco sumiu com a troca de botões por arquivo escolhido: sem isto o foco cai no `body`. */
function focoPerdido() {
  const a = document.activeElement
  return !a || a === document.body || a.tagName === 'DIALOG'
}

function escolheu(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  if (!f) return
  const minha = ++escolha
  preparando.value = true
  erroArquivo.value = ''
  preparo = prepararArquivoComprovante(f, (x) => resizeForUpload(x, 1920, 'image/jpeg')).then(
    async (p) => {
      if (minha !== escolha) return
      escolhido.value = p
      falha.value = null
      await nextTick()
      if (focoPerdido()) botaoTrocar.value?.focus()
    },
    (err: unknown) => {
      if (minha !== escolha) return
      // Sem arquivo escolhido, para «Enviar» não mandar em silêncio o anterior que a pessoa quis trocar.
      escolhido.value = null
      falha.value = saidaDaFalha(err, 'arquivo')
    },
  )
  void preparo.finally(() => {
    // Só depois de lido: zerar o campo permite escolher de novo o mesmo arquivo depois de uma falha.
    input.value = ''
    if (minha === escolha) preparando.value = false
  })
}

function seguirSaida() {
  const s = falha.value?.saida
  if (s === 'escolher') abrirSeletor('arquivo')
  else if (s === 'voltar') fechar()
  else if (s === 'reenviar') {
    // O botão da saída some quando o envio recomeça; o foco vai para o «Enviando…», que diz o que está acontecendo.
    botaoEnviar.value?.focus()
    void enviar()
  }
}

// O servidor fixa o papel de inquilino; o `?papel=` vai pela mesma razão de `PortalCobrancaInquilino`.
const PAPEL = { papel: 'inquilino' } as const

async function enviar() {
  const c = cobranca.value
  // `aria-disabled` em vez de `disabled`: o botão continua no foco e lido como indisponível, e o toque não faz nada.
  if (!c || enviando.value) return
  falha.value = null
  const pagamento = { valor: Number(valor.value), data: data.value, forma: 'Outro' as const }
  // Uma validação por campo, para cada erro ficar ligado ao campo dele; a regra continua a do domínio.
  erroValor.value = validarPagamento({ ...pagamento, data: hoje.value }, hoje.value) ?? ''
  erroData.value = validarPagamento({ ...pagamento, valor: 1 }, hoje.value) ?? ''
  erroArquivo.value = !escolhido.value && !preparando.value ? 'Escolha o arquivo do comprovante.' : ''
  if (erroArquivo.value || erroValor.value || erroData.value) return

  const base = `/api/portal/locacoes/${encodeURIComponent(locacaoDaFolha)}/comprovante`
  enviando.value = true
  passo.value = 1
  pct.value = 0
  try {
    // A foto ainda sendo reduzida entra no passo 1; se a redução falhar, a falha dela já está na tela.
    await preparo
    const a = escolhido.value
    if (!a) return
    let inicio: { documentoId: string; uploadUrl: string }
    try {
      inicio = await portalFetch(base, { method: 'POST', query: PAPEL, body: { cobrancaId: c.id, nome: a.nome, tamanho: a.arquivo.size, mime: a.mime } })
    } catch (e) {
      falha.value = saidaDaFalha(e, 'enviar')
      return
    }
    try {
      await subirParaUrlAssinada(inicio.uploadUrl, a.arquivo, a.mime, (p) => (pct.value = p))
    } catch (e) {
      // O pendente que ficou no servidor é descartado pelo próximo início de envio do mesmo autor.
      falha.value = saidaDaFalha(e, 'subir')
      return
    }
    passo.value = 2
    let locacao: LocacaoInquilino
    try {
      locacao = await portalFetch<LocacaoInquilino>(`${base}/confirmar`, {
        method: 'POST',
        query: PAPEL,
        body: { cobrancaId: c.id, documentoId: inicio.documentoId, valor: pagamento.valor, data: pagamento.data },
      })
    } catch (e) {
      falha.value = saidaDaFalha(e, 'confirmar')
      return
    }
    aberta.value = false
    if (locacaoDaFolha === props.locacaoId) emit('enviado', locacao)
  } finally {
    enviando.value = false
    passo.value = 0
    if (locacaoDaFolha !== props.locacaoId) aberta.value = false
  }
}
</script>

<template>
  <GestaoFolha :aberta="aberta" titulo="Enviar comprovante" :descricao="descricao" @fechar="fechar">
    <form v-if="cobranca" ref="formEl" :id="ids.form" class="cf" novalidate @submit.prevent="enviar">
      <fieldset class="cf-arquivo" :aria-describedby="descArquivo">
        <legend class="cf-rotulo">Arquivo</legend>
        <p :id="ids.ajudaArquivo" class="cf-ajuda">PDF, JPG, PNG ou WEBP, até 15 MB</p>
        <div v-if="escolhido" class="cf-escolhido">
          <span class="cf-nome">{{ escolhido.nome }}</span>
          <span class="cf-tam">{{ tamanhoArquivo(escolhido.arquivo.size) }}</span>
          <button ref="botaoTrocar" type="button" class="cf-trocar" :aria-disabled="enviando ? 'true' : undefined" @click="abrirSeletor('arquivo')">Trocar</button>
        </div>
        <div v-else class="cf-botoes">
          <button type="button" class="cf-sec" @click="abrirSeletor('camera')">Tirar foto</button>
          <button type="button" class="cf-sec" @click="abrirSeletor('arquivo')">Escolher arquivo</button>
        </div>
        <p v-if="preparando && !enviando" class="cf-ajuda">Preparando o arquivo…</p>
        <!-- Fora da ordem de foco e do leitor de tela: quem os aciona são os botões acima. -->
        <input ref="campoCamera" type="file" accept="image/*" capture="environment" class="cf-escondido" tabindex="-1" aria-hidden="true" @change="escolheu" />
        <input
          ref="campoArquivo"
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          class="cf-escondido"
          tabindex="-1"
          aria-hidden="true"
          @change="escolheu"
        />
        <p v-if="erroArquivo" :id="ids.erroArquivo" role="alert" class="cf-erro">{{ erroArquivo }}</p>
      </fieldset>

      <div class="cf-linha">
        <div class="cf-campo">
          <label :for="ids.valor" class="cf-rotulo">Valor pago (R$)</label>
          <input
            :id="ids.valor"
            v-model.number="valor"
            type="number"
            min="0"
            step="0.01"
            inputmode="decimal"
            :readonly="enviando"
            class="cf-inp"
            :aria-invalid="erroValor ? 'true' : undefined"
            :aria-describedby="juntar(ids.ajudaValor, !!erroValor && ids.erroValor)"
          />
          <p :id="ids.ajudaValor" class="cf-ajuda">Já vem com o valor de hoje, multa e juros incluídos. Mude se pagou outro valor.</p>
          <p v-if="erroValor" :id="ids.erroValor" role="alert" class="cf-erro">{{ erroValor }}</p>
        </div>
        <div class="cf-campo">
          <label :for="ids.data" class="cf-rotulo">Data do pagamento</label>
          <input
            :id="ids.data"
            v-model="data"
            type="date"
            :max="hoje"
            :readonly="enviando"
            class="cf-inp"
            :aria-invalid="erroData ? 'true' : undefined"
            :aria-describedby="juntar(ids.ajudaData, !!erroData && ids.erroData)"
          />
          <p :id="ids.ajudaData" class="cf-ajuda">Até hoje, {{ dataBR(hoje) }}. Data futura não vale.</p>
          <p v-if="erroData" :id="ids.erroData" role="alert" class="cf-erro">{{ erroData }}</p>
        </div>
      </div>

      <div v-if="passo" class="cf-passos">
        <ol aria-label="Envio do comprovante" class="cf-ol">
          <li class="cf-passo" :aria-current="passo === 1 ? 'step' : undefined">
            <template v-if="passo === 1">
              <span>Enviando o arquivo… {{ pct }}%</span>
              <progress class="cf-barra" max="100" :value="pct" aria-label="Enviando o arquivo" />
            </template>
            <span v-else><span aria-hidden="true">✓ </span>Arquivo enviado</span>
          </li>
          <li class="cf-passo" :class="{ 'cf-passo-espera': passo === 1 }" :aria-current="passo === 2 ? 'step' : undefined">Registrando…</li>
        </ol>
        <p :id="ids.aguarde" class="cf-ajuda">Aguarde o envio terminar para tocar de novo.</p>
      </div>
      <p class="cf-sr" role="status">{{ anuncio }}</p>

      <div v-if="falha" class="cf-falha">
        <p :id="ids.falha" role="alert" class="cf-erro">{{ falha.mensagem }}</p>
        <button type="button" class="cf-sec" @click="seguirSaida">{{ ROTULO_SAIDA[falha.saida] }}</button>
      </div>
    </form>

    <template #acoes>
      <button
        type="button"
        class="cf-sec cf-cancelar"
        :aria-disabled="enviando ? 'true' : undefined"
        :aria-describedby="enviando ? ids.aguarde : undefined"
        @click="fechar"
      >
        Cancelar
      </button>
      <button
        ref="botaoEnviar"
        type="submit"
        :form="ids.form"
        class="cf-pri"
        :aria-disabled="enviando ? 'true' : undefined"
        :aria-describedby="enviando ? ids.aguarde : undefined"
      >
        {{ enviando ? 'Enviando…' : 'Enviar' }}
      </button>
    </template>
  </GestaoFolha>
</template>

<style scoped>
.cf {
  display: grid;
  gap: 16px;
}
.cf-arquivo {
  display: grid;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.cf-rotulo {
  padding: 0;
  font-size: var(--fs-label);
  font-weight: 700;
}
.cf-ajuda {
  margin: 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.cf-botoes {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.cf-botoes .cf-sec {
  flex: 1 1 0;
}
.cf-escolhido {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
}
.cf-nome {
  flex: 1 1 auto;
  min-width: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.cf-tam {
  color: var(--ink-soft);
  font-size: var(--fs-label);
  white-space: nowrap;
}
.cf-trocar {
  min-height: 44px;
  padding: 0 4px;
  border: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  text-decoration: underline;
  cursor: pointer;
}
.cf-escondido,
.cf-sr {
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
.cf-linha {
  display: grid;
  gap: 16px;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
}
.cf-campo {
  display: grid;
  gap: 6px;
  align-content: start;
}
.cf-inp {
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: 16px;
}
.cf-inp[aria-invalid='true'] {
  border-color: var(--danger);
}
.cf-erro {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--danger-line);
  border-radius: 8px;
  background: var(--danger-ghost);
  color: var(--danger);
  font-size: var(--fs-label);
  font-weight: 700;
}
.cf-passos {
  display: grid;
  gap: 8px;
}
.cf-ol {
  display: grid;
  gap: 8px;
  margin: 0;
  padding-left: 1.4em;
  font-size: var(--fs-ui);
  font-weight: 600;
}
.cf-passo {
  display: grid;
  gap: 6px;
}
.cf-passo-espera {
  color: var(--ink-soft);
  font-weight: 400;
}
.cf-barra {
  width: 100%;
  height: 8px;
  accent-color: var(--ink);
}
.cf-falha {
  display: grid;
  gap: 8px;
  justify-items: start;
}
.cf-pri,
.cf-sec {
  min-height: 44px;
  padding: 0 18px;
  border-radius: 10px;
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  cursor: pointer;
}
.cf-sec {
  border: 1px solid var(--line-2);
  background: var(--paper);
  color: var(--ink);
}
/* O único amarelo da folha: é a ação que a pessoa veio fazer. */
.cf-pri {
  border: 0;
  background: var(--gestao-amarelo);
  color: #17171a;
  flex: 2 1 0;
}
.cf-cancelar {
  flex: 1 1 0;
}
.cf-pri[aria-disabled='true'],
.cf-sec[aria-disabled='true'],
.cf-trocar[aria-disabled='true'] {
  cursor: wait;
  opacity: 0.6;
}
.cf-pri:focus-visible,
.cf-sec:focus-visible,
.cf-trocar:focus-visible,
.cf-inp:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
</style>
