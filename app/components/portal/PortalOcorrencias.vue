<script setup lang="ts">
import { OCORRENCIA_FOTOS_MAX, type OcorrenciaPortal } from '~~/shared/models/portal-vistoria'
import { statusDe, textoDoServidor } from '~~/shared/utils/portal-falha'
import { contadorDeCaracteres, dataDaVistoria, TEXTO_VISTORIA } from '~~/shared/utils/portal-vistoria'
import { subirParaUrlAssinada } from '~~/shared/utils/upload-assinado'

/**
 * «Registrar problema»: o inquilino avisa a imobiliária de um dano durante a locação (a goteira), com texto e
 * fotos. É o registro que a saída vai comparar: o relato aparece para a gestão ao lado da comparação
 * entrada × saída. O formulário mora numa folha aberta pelo botão da barra, e não em linha na lista: no
 * celular o campo em linha ficava atrás da barra fixa e do teclado.
 *
 * Quando a lista responde erro (o servidor dá 404 a quem não é inquilino e com o módulo desligado, e o cliente
 * não lê a flag) o componente emite `falhou` e não desenha nada: quem decide o que mostrar no lugar é a página.
 * Alternativa descartada: a seção sumir em silêncio, como era na lista de vistorias; numa tela própria isso
 * deixaria a página em branco.
 *
 * O texto vai primeiro e as fotos depois, uma a uma, pelo id que o servidor devolve. Alternativa descartada:
 * reservar as fotos antes do texto, como na contestação. Lá o alvo (o item) já existe; aqui o alvo É o relato, e
 * uma foto sem relato ficaria órfã no bucket. O custo: se a rede cair no meio, o relato chega com menos fotos,
 * e a tela diz quantas não subiram.
 */
const props = defineProps<{ locacaoId: string; encerrada: boolean }>()
const emit = defineEmits<{ falhou: [] }>()
const route = useRoute()

interface Anexo {
  chave: number
  arquivo: File
  /** Miniatura só em memória: nada é gravado no navegador. Revogada em toda saída (ver `revogar`). */
  url: string
}

/**
 * Sem rede ou com a sessão expirada, «Registrar problema» e «Enviar» ficam `aria-disabled`, nunca `disabled`: o
 * botão segue no foco e o motivo é lido. O navegador ainda entrega o clique e o Enter, então cada handler confere
 * o bloqueio. A folha tem motivo próprio: o diálogo modal deixa a página inerte, e o texto da página não se vê.
 */
const bloqueio = usePortalBloqueio('problema')
const attrsAbrir = computed(() => (bloqueio.value ? { 'aria-disabled': 'true' as const, 'aria-describedby': 'po-motivo' } : {}))
// A rede pode cair com a folha já aberta; o envio em curso termina, o que não começou fica bloqueado.
const attrsEnviar = computed(() => ({
  'aria-disabled': enviando.value || bloqueio.value ? ('true' as const) : undefined,
  'aria-describedby': bloqueio.value ? 'po-motivo-folha' : undefined,
}))

const lista = ref<OcorrenciaPortal[] | null>(null)
const abrindo = ref(false)
const texto = ref('')
const anexos = ref<Anexo[]>([])
const enviando = ref(false)
const erro = ref('')
const erroLimite = ref(false)
const aviso = ref('')
const avisoSimbolo = ref('')

const raiz = ref<HTMLElement | null>(null)
const botaoAbrir = ref<HTMLButtonElement | null>(null)
let proximaChave = 0

const base = computed(() => `/api/portal/locacoes/${encodeURIComponent(props.locacaoId)}/ocorrencias`)

/** A resposta de uma locação que já saiu de cena não pode pintar a atual: a chave é conferida depois do await. */
async function carregar() {
  const id = props.locacaoId
  try {
    const r = await portalFetch<OcorrenciaPortal[]>(base.value)
    if (id === props.locacaoId) lista.value = r
  } catch {
    // Só a primeira carga que falha derruba a seção. Depois de um envio, a lista já na tela e o aviso
    // «Problema enviado» valem mais do que trocar tudo pela mensagem de «sem acesso».
    if (id === props.locacaoId && lista.value === null) emit('falhou')
  }
}
watch(() => props.locacaoId, carregar, { immediate: true })

function revogar() {
  for (const a of anexos.value) URL.revokeObjectURL(a.url)
  anexos.value = []
}
onBeforeUnmount(revogar)

function escolheu(ev: Event) {
  const input = ev.target as HTMLInputElement
  const vagas = OCORRENCIA_FOTOS_MAX - anexos.value.length
  const novos = [...(input.files ?? [])].slice(0, Math.max(0, vagas))
  anexos.value = [...anexos.value, ...novos.map((arquivo) => ({ chave: proximaChave++, arquivo, url: URL.createObjectURL(arquivo) }))]
  input.value = ''
}

function tirar(chave: number) {
  const a = anexos.value.find((x) => x.chave === chave)
  if (a) URL.revokeObjectURL(a.url)
  anexos.value = anexos.value.filter((x) => x.chave !== chave)
  // O botão «×» que tinha o foco sumiu: sem isto o foco cai no `body` dentro da folha.
  void nextTick(() => (document.getElementById('po-anexar') ?? document.getElementById('po-texto'))?.focus())
}

function limpar() {
  texto.value = ''
  erro.value = ''
  erroLimite.value = false
  revogar()
}

/**
 * Esc e clique no fundo só pedem para fechar. O Chrome fecha o `<dialog>` num segundo Esc sem `cancel`
 * cancelável: o elemento fecha e `abrindo` segue verdadeiro, e o `GestaoFolha` nunca chamaria `showModal` de
 * novo. Quem pede para fechar durante o envio força um ciclo fechar/abrir, para a folha não ficar num diálogo
 * invisível com «Enviando…». Alternativa descartada: mudar o `GestaoFolha`, que o painel da gestão divide.
 */
const reabrindo = ref(false)
function fechar() {
  if (!enviando.value) {
    abrindo.value = false
    return
  }
  const d = raiz.value?.closest('dialog')
  if (d && !d.open) {
    reabrindo.value = true
    void nextTick(() => (reabrindo.value = false))
  }
}

/** Só «Cancelar» descarta o rascunho: um toque acima da folha não pode custar 4000 caracteres e as fotos. */
function cancelar() {
  if (enviando.value) return fechar()
  limpar()
  abrindo.value = false
}

/** Ao fechar, o foco volta ao botão da barra; se ele não existe mais, ao título (nunca ao `body`). */
watch(abrindo, (aberta) => {
  if (aberta) return
  void nextTick(() => {
    const b = botaoAbrir.value
    if (b?.isConnected) b.focus()
    else document.getElementById('portal-titulo')?.focus()
  })
})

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

function abrir() {
  if (bloqueio.value) return
  abrindo.value = true
}

async function enviar() {
  if (enviando.value || bloqueio.value) return
  erro.value = ''
  erroLimite.value = false
  aviso.value = ''
  avisoSimbolo.value = ''
  if (!texto.value.trim()) return void (erro.value = 'Descreva o problema.')
  enviando.value = true
  try {
    const o = await portalFetch<OcorrenciaPortal>(base.value, { method: 'POST', body: { texto: texto.value } })
    let falhas = 0
    for (const a of anexos.value) {
      try {
        await enviarFoto(o.id, a.arquivo)
      } catch {
        falhas++
      }
    }
    avisoSimbolo.value = falhas ? '!' : '✓'
    aviso.value = falhas
      ? `Problema enviado à imobiliária, mas ${falhas === 1 ? '1 foto não subiu' : `${falhas} fotos não subiram`}. Registre de novo só as fotos, num relato novo, se precisar.`
      : 'Problema enviado. A imobiliária foi avisada.'
    limpar()
    abrindo.value = false
    await carregar()
  } catch (e) {
    const s = statusDe(e)
    erroLimite.value = s === 429
    erro.value = s === 409 || s === 422 || s === 429 ? textoDoServidor(e) || 'Não foi possível enviar.' : 'Não foi possível enviar. Verifique sua conexão e tente de novo.'
  } finally {
    enviando.value = false
  }
}
</script>

<template>
  <div class="po" data-testid="portal-ocorrencias">
    <!-- Sempre no DOM, só o texto muda: região viva inserida já com conteúdo é anunciada de forma irregular. -->
    <p class="po-aviso" role="status"><template v-if="aviso"><span aria-hidden="true">{{ avisoSimbolo }}</span> {{ aviso }}</template></p>

    <template v-if="lista">
      <p class="po-caixa">{{ TEXTO_VISTORIA.privacidadeProblema }}</p>

      <section aria-labelledby="po-titulo">
        <h2 id="po-titulo">Seus relatos · {{ lista.length }}</h2>
        <p v-if="!lista.length" class="po-vazio">Nenhum problema registrado.</p>
        <ul v-else class="po-lista">
          <li v-for="o in lista" :key="o.id">
            <b>{{ dataDaVistoria(o.criadaEm) }}</b>
            <span class="po-texto">{{ o.texto }}</span>
            <small v-if="o.vistaEm"><span aria-hidden="true">✓</span> Visto pela imobiliária em {{ dataDaVistoria(o.vistaEm) }}</small>
            <small v-else><span aria-hidden="true">↑</span> Ainda não visto pela imobiliária</small>
            <small v-if="o.fotos">{{ o.fotos === 1 ? '1 foto' : `${o.fotos} fotos` }}</small>
          </li>
        </ul>
      </section>

      <p v-if="bloqueio && !encerrada" id="po-motivo" class="po-motivo">{{ bloqueio }}</p>
      <PortalBarraAcao v-if="!encerrada" rotulo="Problemas no imóvel">
        <button ref="botaoAbrir" type="button" class="po-escuro" data-testid="ocorrencia-abrir" v-bind="attrsAbrir" @click="abrir">Registrar problema</button>
      </PortalBarraAcao>

      <GestaoFolha :aberta="abrindo && !reabrindo" titulo="Registrar problema" @fechar="fechar">
        <div ref="raiz" class="po-form">
          <p v-if="bloqueio" id="po-motivo-folha" class="po-motivo">{{ bloqueio }}</p>
          <p v-if="erro" class="po-erro" role="alert">
            <span aria-hidden="true">!</span> {{ erro }}
            <NuxtLink v-if="erroLimite" :to="{ path: '/area-cliente/ajuda', query: route.query }" class="po-link">Falar com a imobiliária</NuxtLink>
          </p>
          <label for="po-texto">O que aconteceu e onde</label>
          <textarea id="po-texto" v-model="texto" maxlength="4000" rows="5" aria-describedby="po-contador" data-testid="ocorrencia-texto" />
          <p id="po-contador" class="po-meta">{{ contadorDeCaracteres(texto.length, 4000) }}</p>

          <ul v-if="anexos.length" class="po-anexos">
            <li v-for="(a, n) in anexos" :key="a.chave" class="po-anexo">
              <span class="po-foto"><img :src="a.url" alt="" /></span>
              <span class="po-meta">Foto {{ n + 1 }}</span>
              <button type="button" class="po-x" :aria-label="`Remover foto ${n + 1}`" :aria-disabled="enviando ? 'true' : undefined" @click="!enviando && tirar(a.chave)">
                <span aria-hidden="true">×</span>
              </button>
            </li>
          </ul>
          <div class="po-acoes-foto">
            <label v-if="anexos.length < OCORRENCIA_FOTOS_MAX" class="po-sec po-anexar">
              + Anexar foto
              <input id="po-anexar" type="file" accept="image/*" multiple class="po-escondido" :disabled="enviando" @change="escolheu" />
            </label>
            <span class="po-meta">{{ anexos.length }} de {{ OCORRENCIA_FOTOS_MAX }} fotos</span>
          </div>
          <p class="po-meta">{{ TEXTO_VISTORIA.privacidadeProblema }}</p>
        </div>

        <template #acoes>
          <button type="button" class="po-sec" :aria-disabled="enviando ? 'true' : undefined" @click="cancelar">Cancelar</button>
          <button type="button" class="po-forte" data-testid="ocorrencia-enviar" v-bind="attrsEnviar" @click="enviar">
            {{ enviando ? 'Enviando…' : 'Enviar à imobiliária' }}
          </button>
        </template>
      </GestaoFolha>
    </template>
  </div>
</template>

<style scoped>
.po {
  display: grid;
  gap: 16px;
}
.po p,
.po h2 {
  margin: 0;
}
.po h2 {
  margin-bottom: 8px;
  font-size: var(--fs-ui);
}
.po-aviso {
  font-weight: 700;
}
/* Sem texto a região viva não ocupa linha nem espaço entre os blocos. */
.po-aviso:empty {
  display: contents;
}
.po-motivo {
  color: var(--ink-soft);
  font-size: var(--fs-label);
}
.po-caixa {
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--ink-soft);
  font-size: var(--fs-caption);
}
.po-meta,
.po-vazio {
  color: var(--ink-soft);
  font-size: var(--fs-caption);
}
.po-lista,
.po-anexos {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.po-lista li {
  display: grid;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  min-width: 0;
}
.po-lista small {
  color: var(--ink-soft);
  font-size: var(--fs-caption);
}
.po-texto {
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.po-form {
  display: grid;
  gap: 10px;
  justify-items: start;
}
.po-form > * {
  max-width: 100%;
}
.po-form label[for='po-texto'] {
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
  /* 16 px e não `--fs-ui`: abaixo disso o iOS dá zoom na página ao focar o campo. */
  font-size: 16px;
}
textarea:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
.po-anexos {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.po-anexo {
  display: flex;
  align-items: center;
  gap: 4px 8px;
}
.po-foto {
  display: block;
  width: 56px;
  height: 56px;
  overflow: hidden;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--surface);
}
.po-foto img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
/* O alvo de 44 px fica ao lado da miniatura, e não sobre ela: sobre 56 px cobriria a foto toda. */
.po-x {
  min-width: 44px;
  min-height: 44px;
  border: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: 22px;
  cursor: pointer;
}
.po-acoes-foto {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.po-escuro,
.po-sec,
.po-forte {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 18px;
  border-radius: 10px;
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  cursor: pointer;
}
.po-escuro {
  border: 1px solid var(--ink);
  background: var(--ink);
  color: var(--paper);
}
.po-sec {
  position: relative;
  border: 1px solid var(--line-2);
  background: var(--paper);
  color: var(--ink);
}
/* Amarelo fixo: dentro de `.gestao-tema` o `--brand` é preto no claro e branco no escuro. */
.po-forte {
  border: 1px solid var(--gestao-amarelo);
  background: var(--gestao-amarelo);
  color: #17171a;
}
.po-escuro[aria-disabled='true'],
.po-forte[aria-disabled='true'],
.po-sec[aria-disabled='true'] {
  cursor: wait;
  opacity: 0.6;
}
.po-escuro:focus-visible,
.po-sec:focus-visible,
.po-sec:focus-within,
.po-forte:focus-visible,
.po-x:focus-visible,
.po-link:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
.po-escondido {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.po-erro {
  padding: 8px 12px;
  border: 1px solid var(--danger-line);
  border-radius: 8px;
  background: var(--danger-ghost);
  color: var(--danger);
  font-weight: 700;
}
.po-link {
  display: inline-block;
  margin-left: 4px;
  color: var(--ink);
  font-weight: 700;
  text-decoration: underline;
}
</style>
