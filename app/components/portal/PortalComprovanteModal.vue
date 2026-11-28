<script setup lang="ts">
import { validarPagamento } from '~~/layers/gestao/domain/cobranca'
import type { CobrancaInquilino, LocacaoInquilino } from '~~/shared/models/portal-gestao'
import { falhaDaAcao } from '~~/shared/utils/portal-falha'
import { conferirArquivoComprovante, hojeNoFuso, mimeDoArquivo, preencherComprovante } from '~~/shared/utils/portal-financeiro'
import { subirParaUrlAssinada } from '~~/shared/utils/upload-assinado'

/**
 * «Enviar comprovante» do inquilino: arquivo, valor e data, em três idas ao servidor (pedir a URL de upload,
 * subir os bytes direto ao Storage, confirmar com valor e data).
 *
 * Qualquer falha do `confirmar` recomeça do passo 1 (novo `iniciar`, nova subida), com o mesmo arquivo já
 * escolhido. O servidor apaga linha e objeto quando o comprovante não entra na cobrança (`compensarEnvio`) ou
 * quando os bytes não conferem, e daí em diante um `confirmar` repetido com o mesmo `documentoId` só responde
 * 404. Alternativa descartada (a primeira versão desta tela): guardar o `documentoId` e repetir só o
 * `confirmar`, para poupar o dado móvel. Ela só servia ao 422 de valor ou data, que a tela já barra antes
 * (`validarPagamento`), e nos outros casos deixava a pessoa num laço de «Tentar de novo» que nunca dava
 * certo. O custo de recomeçar é uma das 5 tentativas que o servidor aceita a cada 10 minutos.
 *
 * Forma de pagamento não é perguntada: quem confere é a imobiliária, e o domínio exige uma forma — vai
 * «Outro», a mesma que o servidor grava para comprovante do cliente.
 */
const props = defineProps<{ locacaoId: string }>()
const emit = defineEmits<{ enviado: [locacao: LocacaoInquilino] }>()

const dialog = ref<HTMLDialogElement | null>(null)
const campoArquivo = ref<HTMLInputElement | null>(null)
const cobranca = ref<CobrancaInquilino | null>(null)
const arquivo = ref<File | null>(null)
const valor = ref<number | null>(null)
const data = ref('')
const hoje = ref('')
const erro = ref('')
const enviando = ref(false)
/** A última tentativa chegou ao servidor e não fechou: o botão passa a dizer que vai mandar tudo de novo. */
const reenviar = ref(false)

function abrir(c: CobrancaInquilino) {
  cobranca.value = c
  hoje.value = hojeNoFuso()
  const sugerido = preencherComprovante(c, hoje.value)
  valor.value = sugerido.valor
  data.value = sugerido.data
  arquivo.value = null
  if (campoArquivo.value) campoArquivo.value.value = ''
  erro.value = ''
  reenviar.value = false
  dialog.value?.showModal()
}
defineExpose({ abrir })

function fechar() {
  if (enviando.value) return
  if (dialog.value?.open) dialog.value.close()
}

function escolher(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0] ?? null
  arquivo.value = f
  reenviar.value = false
  erro.value = f ? conferirArquivoComprovante({ nome: f.name, tamanho: f.size }) ?? '' : ''
}

const urlBase = computed(() => `/api/portal/locacoes/${encodeURIComponent(props.locacaoId)}/comprovante`)
// O servidor fixa o papel de inquilino; o `?papel=` vai pela mesma razão de `PortalCobrancaInquilino`.
const PAPEL = { papel: 'inquilino' } as const

async function enviar() {
  const c = cobranca.value
  if (!c || enviando.value) return
  erro.value = ''
  const f = arquivo.value
  if (!f) {
    erro.value = 'Escolha o arquivo do comprovante.'
    return
  }
  const doArquivo = conferirArquivoComprovante({ nome: f.name, tamanho: f.size })
  if (doArquivo) {
    erro.value = doArquivo
    return
  }
  const pagamento = { valor: Number(valor.value), data: data.value, forma: 'Outro' as const }
  const doPagamento = validarPagamento(pagamento, hoje.value)
  if (doPagamento) {
    erro.value = doPagamento
    return
  }

  enviando.value = true
  try {
    const mime = mimeDoArquivo(f.name, f.type)
    let inicio: { documentoId: string; uploadUrl: string }
    try {
      inicio = await portalFetch(urlBase.value, { method: 'POST', query: PAPEL, body: { cobrancaId: c.id, nome: f.name, tamanho: f.size, mime } })
    } catch (e) {
      erro.value = falhaDaAcao(e, 'enviar').mensagem
      return
    }
    try {
      await subirParaUrlAssinada(inicio.uploadUrl, f, mime)
    } catch {
      // O pendente que ficou no servidor é descartado pelo próximo início de envio do mesmo autor.
      erro.value = 'Não foi possível enviar o arquivo. Verifique sua conexão e tente de novo.'
      reenviar.value = true
      return
    }
    try {
      const locacao = await portalFetch<LocacaoInquilino>(`${urlBase.value}/confirmar`, {
        method: 'POST',
        query: PAPEL,
        body: { cobrancaId: c.id, documentoId: inicio.documentoId, valor: pagamento.valor, data: pagamento.data },
      })
      emit('enviado', locacao)
      enviando.value = false
      fechar()
    } catch (e) {
      // O arquivo continua escolhido; o próximo «Enviar» recomeça pelo passo 1 (ver o topo).
      erro.value = falhaDaAcao(e, 'confirmar').mensagem
      reenviar.value = true
    }
  } finally {
    enviando.value = false
  }
}
</script>

<template>
  <dialog ref="dialog" class="cm" aria-labelledby="cm-titulo" @click.self="fechar" @cancel.prevent="fechar">
    <form v-if="cobranca" class="cm-corpo" novalidate @submit.prevent="enviar">
      <h2 id="cm-titulo">Enviar comprovante</h2>
      <p class="cm-sub">
        Aluguel de {{ mesPorExtenso(cobranca.competencia) }}. A imobiliária confere e dá baixa; até lá a cobrança fica «em conferência».
      </p>

      <label class="cm-campo">
        <span>Arquivo (PDF, JPG, PNG ou WEBP, até 15 MB)</span>
        <input ref="campoArquivo" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" class="cm-arq" @change="escolher" />
      </label>
      <div class="cm-linha">
        <label class="cm-campo">
          <span>Valor pago (R$)</span>
          <input v-model.number="valor" type="number" min="0" step="0.01" inputmode="decimal" class="cm-inp" />
        </label>
        <label class="cm-campo">
          <span>Data do pagamento</span>
          <input v-model="data" type="date" :max="hoje" class="cm-inp" />
        </label>
      </div>

      <!-- Espaço do erro reservado: com a mensagem aparecendo o modal crescia e o botão fugia do dedo. -->
      <div class="cm-erro-area" aria-live="assertive">
        <p v-if="erro" role="alert" class="cm-erro">{{ erro }}</p>
      </div>

      <div class="cm-acoes">
        <button type="button" class="cm-sec" :disabled="enviando" @click="fechar">Cancelar</button>
        <button type="submit" class="cm-pri" :disabled="enviando" :aria-busy="enviando">
          {{ enviando ? 'Enviando…' : reenviar ? 'Enviar de novo' : 'Enviar' }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.cm {
  width: min(480px, calc(100vw - 32px));
  margin: auto;
  padding: 0;
  border: 0;
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 20px 50px rgb(0 0 0 / 0.25);
}
.cm::backdrop {
  background: rgb(0 0 0 / 0.45);
}
.cm-corpo {
  display: grid;
  gap: 14px;
  padding: 20px;
}
.cm h2 {
  margin: 0;
  font-size: var(--fs-title);
  font-weight: 800;
}
.cm-sub {
  margin: 0;
  font-size: var(--fs-ui);
  line-height: 1.5;
  color: var(--ink-soft);
}
.cm-linha {
  display: grid;
  gap: 14px;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
}
.cm-campo {
  display: grid;
  gap: 6px;
  font-size: var(--fs-label);
  font-weight: 700;
}
.cm-inp,
.cm-arq {
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: 16px;
  font-weight: 400;
}
.cm-inp:focus-visible,
.cm-arq:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 1px;
}
.cm-erro-area {
  min-height: 3rem;
}
.cm-erro {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--danger-line);
  border-radius: 8px;
  background: var(--danger-ghost);
  color: var(--danger);
  font-size: var(--fs-label);
  font-weight: 700;
}
.cm-acoes {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.cm-pri,
.cm-sec {
  min-height: 44px;
  padding: 0 18px;
  border-radius: 10px;
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  cursor: pointer;
}
.cm-pri {
  border: 0;
  background: var(--gestao-amarelo);
  color: #17171a;
}
.cm-sec {
  border: 1px solid var(--line-2);
  background: var(--paper);
  color: var(--ink);
}
.cm-pri:disabled,
.cm-sec:disabled {
  cursor: wait;
  opacity: 0.6;
}
.cm-pri:focus-visible,
.cm-sec:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
</style>
