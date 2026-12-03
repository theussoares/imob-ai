<script setup lang="ts">
import { OCORRENCIA_FOTOS_MAX, type OcorrenciaPortal } from '~~/shared/models/portal-vistoria'
import { dataDaVistoria } from '~~/shared/utils/portal-vistoria'
import { subirParaUrlAssinada } from '~~/shared/utils/upload-assinado'

/**
 * «Registrar problema»: o inquilino avisa a imobiliária de um dano durante a locação (a goteira), com texto e
 * fotos. Fica na tela de vistorias porque é o registro que a saída vai comparar: o relato aparece para a gestão
 * ao lado da comparação entrada × saída.
 *
 * A seção some quando a lista responde erro: o servidor dá 404 a quem não é inquilino e com o módulo desligado,
 * e o cliente não lê a flag (como `usePortalVistorias`). Assim o proprietário nunca vê o botão.
 *
 * O texto vai primeiro e as fotos depois, uma a uma, pelo id que o servidor devolve. Alternativa descartada:
 * reservar as fotos antes do texto, como na contestação. Lá o alvo (o item) já existe; aqui o alvo É o relato, e
 * uma foto sem relato ficaria órfã no bucket. O custo: se a rede cair no meio, o relato chega com menos fotos,
 * e a tela diz quantas não subiram.
 */
const props = defineProps<{ locacaoId: string }>()

const lista = ref<OcorrenciaPortal[] | null>(null)
const abrindo = ref(false)
const texto = ref('')
const fotos = ref<File[]>([])
const enviando = ref(false)
const erro = ref('')
const aviso = ref('')

const base = computed(() => `/api/portal/locacoes/${encodeURIComponent(props.locacaoId)}/ocorrencias`)

async function carregar() {
  try {
    lista.value = await portalFetch<OcorrenciaPortal[]>(base.value)
  } catch {
    lista.value = null
  }
}
watch(() => props.locacaoId, carregar, { immediate: true })

function escolheu(ev: Event) {
  const input = ev.target as HTMLInputElement
  fotos.value = [...fotos.value, ...(input.files ?? [])].slice(0, OCORRENCIA_FOTOS_MAX)
  input.value = ''
}
const tirar = (i: number) => fotos.value.splice(i, 1)

function cancelar() {
  abrindo.value = false
  texto.value = ''
  fotos.value = []
  erro.value = ''
}

async function enviarFoto(ocorrenciaId: string, f: File) {
  const img = await resizeForUpload(f, 1920, 'image/jpeg')
  const id = crypto.randomUUID()
  const url = `${base.value}/${encodeURIComponent(ocorrenciaId)}/midias`
  const inicio = await portalFetch<{ jaConfirmada: boolean; uploadUrl?: string }>(url, {
    method: 'POST',
    body: { id, tipo: 'foto', mime: img.contentType, tamanho: img.blob.size, capturadaEm: f.lastModified ? new Date(f.lastModified).toISOString() : null },
  })
  if (inicio.jaConfirmada || !inicio.uploadUrl) return
  await subirParaUrlAssinada(inicio.uploadUrl, img.blob, img.contentType)
  await portalFetch(`${url}/${encodeURIComponent(id)}/confirmar`, { method: 'POST' })
}

async function enviar() {
  erro.value = ''
  aviso.value = ''
  if (!texto.value.trim()) return void (erro.value = 'Descreva o problema.')
  enviando.value = true
  try {
    const o = await portalFetch<OcorrenciaPortal>(base.value, { method: 'POST', body: { texto: texto.value } })
    let falhas = 0
    for (const f of fotos.value) {
      try {
        await enviarFoto(o.id, f)
      } catch {
        falhas++
      }
    }
    aviso.value = falhas
      ? `Problema enviado à imobiliária, mas ${falhas === 1 ? '1 foto não subiu' : `${falhas} fotos não subiram`}. Registre de novo só as fotos, num relato novo, se precisar.`
      : 'Problema enviado. A imobiliária foi avisada.'
    cancelar()
    await carregar()
  } catch (e) {
    const s = (e as { statusCode?: number; status?: number })?.statusCode ?? (e as { status?: number })?.status
    const msg = (e as { data?: { statusMessage?: string } })?.data?.statusMessage
    erro.value = s === 409 || s === 422 || s === 429 ? (msg ?? 'Não foi possível enviar.') : 'Não foi possível enviar. Verifique sua conexão e tente de novo.'
  } finally {
    enviando.value = false
  }
}
</script>

<template>
  <section v-if="lista" class="po" aria-labelledby="po-titulo" data-testid="portal-ocorrencias">
    <div class="po-topo">
      <div>
        <h2 id="po-titulo">Problemas no imóvel</h2>
        <p>Apareceu um problema durante a locação, como uma goteira? Avise a imobiliária por aqui, com fotos.</p>
      </div>
      <button v-if="!abrindo" type="button" class="po-btn" data-testid="ocorrencia-abrir" @click="abrindo = true">Registrar problema</button>
    </div>

    <p v-if="aviso" class="po-aviso" role="status">{{ aviso }}</p>

    <form v-if="abrindo" class="po-form" @submit.prevent="enviar">
      <label for="po-texto">O que aconteceu e onde</label>
      <textarea id="po-texto" v-model="texto" maxlength="4000" rows="4" data-testid="ocorrencia-texto" />
      <ul v-if="fotos.length" class="po-anexos">
        <li v-for="(f, i) in fotos" :key="`${f.name}-${i}`">
          {{ f.name }}
          <button type="button" class="po-link" :disabled="enviando" @click="tirar(i)">Remover</button>
        </li>
      </ul>
      <div class="po-acoes">
        <label v-if="fotos.length < OCORRENCIA_FOTOS_MAX" class="po-btn po-btn-sec">
          Anexar foto
          <input type="file" accept="image/*" multiple class="po-escondido" @change="escolheu" />
        </label>
        <button type="submit" class="po-btn" :disabled="enviando" data-testid="ocorrencia-enviar">{{ enviando ? 'Enviando…' : 'Enviar à imobiliária' }}</button>
        <button type="button" class="po-link" :disabled="enviando" @click="cancelar">Cancelar</button>
      </div>
      <small>Até {{ OCORRENCIA_FOTOS_MAX }} fotos. Só a imobiliária vê o relato: o proprietário não.</small>
      <p v-if="erro" class="po-erro" role="alert">{{ erro }}</p>
    </form>

    <ul v-if="lista.length" class="po-lista">
      <li v-for="o in lista" :key="o.id">
        <b>{{ dataDaVistoria(o.criadaEm) }}</b>
        <span class="po-texto">{{ o.texto }}</span>
        <small>
          {{ o.fotos ? (o.fotos === 1 ? '1 foto' : `${o.fotos} fotos`) : 'Sem fotos' }} ·
          {{ o.vistaEm ? `Visto pela imobiliária em ${dataDaVistoria(o.vistaEm)}` : 'Ainda não visto pela imobiliária' }}
        </small>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.po {
  display: grid;
  gap: 12px;
  margin-top: 20px;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.po-topo {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.po h2 {
  margin: 0;
  font-size: var(--fs-ui);
}
.po p,
.po small {
  margin: 0;
  color: var(--ink-soft);
}
.po small {
  font-size: var(--fs-caption);
}
.po-form {
  display: grid;
  gap: 8px;
}
.po-form label:first-child {
  font-weight: 700;
}
textarea {
  width: 100%;
  padding: 10px;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-ui);
}
textarea:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.po-acoes {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.po-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid var(--brand);
  border-radius: 10px;
  background: var(--brand);
  color: var(--paper);
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  cursor: pointer;
}
.po-btn-sec {
  border-color: var(--line-2);
  background: var(--paper);
  color: var(--ink);
}
.po-btn:disabled {
  cursor: wait;
  opacity: 0.6;
}
.po-link {
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.po-escondido {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.po-anexos,
.po-lista {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.po-anexos li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  overflow-wrap: anywhere;
}
.po-lista li {
  display: grid;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
}
.po-texto {
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.po-aviso {
  font-weight: 700;
}
.po-erro {
  color: var(--danger) !important;
  font-weight: 700;
}
</style>
