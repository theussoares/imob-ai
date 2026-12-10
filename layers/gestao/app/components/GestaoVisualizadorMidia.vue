<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ESPERA_RENOVACAO_MS, renovacaoFalhou } from '../../domain/urls-de-midia'
import { videoToca, type MidiaNaTela } from '../../domain/vistoria-tela'

/**
 * Visualizador em tela cheia, também usado na Área do Cliente, que não tem as variáveis do painel: por isso as
 * cores são fixas. `inicial === null` é fechado. O zoom da foto é o nativo (`touch-action: pinch-zoom`): uma
 * biblioteca de gestos brigaria com a rolagem do celular e pesaria no bundle do campo.
 *
 * URL assinada expira: no primeiro erro de carga (ou com a URL ainda `null` de um pedido que falhou) o pai recebe
 * `renovar(id)`, uma vez por abertura do visualizador. Se a URL nova também falha, a tela diz que não abriu em
 * vez de pedir de novo, para uma mídia apagada não virar laço. Vídeo que falha depois disso vira a mensagem de
 * formato com «Baixar vídeo»: o erro de mídia não distingue formato de rede, e baixar serve nos dois casos.
 */
const props = defineProps<{ midias: MidiaNaTela[]; inicial: number | null; url: (id: string) => string | null | undefined }>()
const emit = defineEmits<{ fechar: []; renovar: [id: string] }>()

const idTitulo = `visualizador-t-${Math.random().toString(36).slice(2, 8)}`
const dialogo = ref<HTMLDialogElement | null>(null)
const tituloEl = ref<HTMLElement | null>(null)
const indice = ref(0)
const clareado = ref(false)
const renovadas = ref(new Set<string>())
const falhas = ref(new Set<string>())
const recarregadas = ref(new Set<string>())

const aberto = computed(() => props.inicial !== null)
const atual = computed(() => props.midias[indice.value])
const urlAtual = computed(() => (atual.value ? props.url(atual.value.id) : undefined))
const falhou = computed(() => !!atual.value && falhas.value.has(atual.value.id))

/** `canPlayType` precisa de um elemento; só roda aberto, no navegador. HEVC do iPhone é o caso que cai aqui. */
const toca = computed(() => {
  const m = atual.value
  if (!m || m.tipo !== 'video' || typeof document === 'undefined') return true
  const el = document.createElement('video')
  return videoToca(m.mime, (t) => el.canPlayType(t))
})

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const limparTimers = () => {
  timers.forEach(clearTimeout)
  timers.clear()
}

function sincronizar(n: number | null) {
  const d = dialogo.value
  if (!d) return
  if (n !== null) {
    indice.value = Math.min(Math.max(n, 0), Math.max(props.midias.length - 1, 0))
    renovadas.value = new Set()
    falhas.value = new Set()
    recarregadas.value = new Set()
    limparTimers()
    if (!d.open) d.showModal()
    void nextTick(() => tituloEl.value?.focus())
  } else {
    limparTimers()
    if (d.open) d.close()
  }
}
onBeforeUnmount(limparTimers)
onMounted(() => sincronizar(props.inicial))
watch(() => props.inicial, sincronizar, { flush: 'post' })

/** Pedido que falhou deixa `null`: renova uma vez antes de dar a mídia por perdida (rede de celular oscila). */
watch(
  () => (atual.value && urlAtual.value === null ? atual.value.id : null),
  (id) => {
    if (id && !renovadas.value.has(id)) aoErrar()
  },
  { flush: 'post' },
)

const ir = (passo: number) => {
  const n = props.midias.length
  if (n < 2) return
  indice.value = (indice.value + passo + n) % n
}

function aoTeclar(e: KeyboardEvent) {
  // Com foco nos controles do vídeo, ← → andam no tempo do vídeo; trocar de mídia por cima disso tira o chão do usuário.
  if (e.target instanceof HTMLVideoElement) return
  if (e.key === 'ArrowLeft') ir(-1)
  else if (e.key === 'ArrowRight') ir(1)
  else return
  e.preventDefault()
}
function aoCancelar(e: Event) {
  e.preventDefault()
  emit('fechar')
}
/** Chrome fecha o `<dialog>` num segundo Esc sem `cancel` cancelável: sem isto `inicial` ficaria preso e o pai não reabriria. */
function aoFecharPorFora() {
  if (props.inicial !== null) emit('fechar')
}
function aoErrar() {
  const m = atual.value
  if (!m) return
  if (renovadas.value.has(m.id)) {
    falhas.value = new Set(falhas.value).add(m.id)
  } else {
    renovadas.value = new Set(renovadas.value).add(m.id)
    const antes = props.url(m.id)
    emit('renovar', m.id)
    timers.set(
      m.id,
      setTimeout(() => {
        timers.delete(m.id)
        if (renovacaoFalhou(antes, props.url(m.id))) falhas.value = new Set(falhas.value).add(m.id)
      }, ESPERA_RENOVACAO_MS),
    )
  }
}
function aoCarregar() {
  const m = atual.value
  if (m) recarregadas.value = new Set(recarregadas.value).add(m.id)
}
const carregandoDeNovo = computed(
  () => !!atual.value && renovadas.value.has(atual.value.id) && !recarregadas.value.has(atual.value.id) && !falhou.value,
)
/** Vídeo que não abriu (formato ou rede): mensagem de formato e download. */
const videoSemTocar = computed(() => atual.value?.tipo === 'video' && (!toca.value || falhou.value))
</script>

<template>
  <dialog ref="dialogo" class="visualizador" :aria-labelledby="idTitulo" @cancel="aoCancelar" @close="aoFecharPorFora" @keydown="aoTeclar">
    <template v-if="aberto && atual">
      <header class="visualizador__topo">
        <button type="button" class="visualizador__botao" @click="emit('fechar')">Fechar</button>
        <h2 :id="idTitulo" ref="tituloEl" tabindex="-1" class="visualizador__contador" aria-live="polite">
          {{ indice + 1 }} de {{ midias.length }}
        </h2>
        <button type="button" class="visualizador__botao" :aria-pressed="clareado" @click="clareado = !clareado">Clarear</button>
      </header>

      <div class="visualizador__palco">
        <button v-if="midias.length > 1" type="button" class="visualizador__seta visualizador__seta--esq" aria-label="Mídia anterior" @click="ir(-1)">‹</button>

        <div v-if="falhou && atual.tipo === 'video'" class="visualizador__aviso" role="alert">
          Este vídeo está num formato que este navegador não toca, ou não carregou. Baixe o vídeo para assistir.
        </div>
        <p v-else-if="falhou" class="visualizador__aviso" role="alert">Não foi possível abrir este arquivo.</p>
        <p v-else-if="urlAtual == null" class="visualizador__aviso" role="status">Carregando…</p>
        <template v-else-if="atual.tipo === 'video'">
          <div v-if="!toca" class="visualizador__aviso" role="alert">
            Este vídeo foi gravado num formato que este navegador não toca. Baixe o vídeo para assistir.
          </div>
          <video
            v-else
            :key="`${atual.id}:${urlAtual}`"
            class="visualizador__midia"
            :src="urlAtual!"
            controls
            playsinline
            preload="metadata"
            :style="clareado ? { filter: 'brightness(1.6)' } : undefined"
            @error="aoErrar"
            @loadedmetadata="aoCarregar"
          />
        </template>
        <img
          v-else
          :key="`${atual.id}:${urlAtual}`"
          class="visualizador__midia visualizador__foto"
          :src="urlAtual!"
          :alt="atual.legenda"
          decoding="async"
          :style="clareado ? { filter: 'brightness(1.6)' } : undefined"
          @error="aoErrar"
          @load="aoCarregar"
        />

        <button v-if="midias.length > 1" type="button" class="visualizador__seta visualizador__seta--dir" aria-label="Próxima mídia" @click="ir(1)">›</button>
      </div>

      <footer class="visualizador__rodape">
        <p class="visualizador__legenda">{{ atual.legenda }}</p>
        <p v-if="carregandoDeNovo" class="visualizador__discreto" role="status">Carregando de novo…</p>
        <div class="visualizador__acoes">
          <button type="button" class="visualizador__botao" @click="emit('fechar')">Fechar</button>
          <a v-if="videoSemTocar && urlAtual" class="visualizador__botao" :href="urlAtual" download>Baixar vídeo</a>
        </div>
      </footer>
    </template>
  </dialog>
</template>

<style scoped>
.visualizador {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: #000;
  color: #fff;
}
.visualizador[open] {
  display: flex;
  flex-direction: column;
}
.visualizador::backdrop {
  background: #000;
}
.visualizador__topo,
.visualizador__rodape {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: #18181b;
}
.visualizador__rodape {
  flex-direction: column;
  align-items: stretch;
  padding-bottom: calc(10px + env(safe-area-inset-bottom));
}
.visualizador__contador {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}
.visualizador__contador:focus {
  outline: none;
}
.visualizador__botao {
  min-height: 44px;
  min-width: 44px;
  padding: 0 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 2px solid #fff;
  border-radius: 10px;
  background: transparent;
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}
.visualizador__botao[aria-pressed='true'] {
  background: #fff;
  color: #000;
}
.visualizador__palco {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.visualizador__midia {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.visualizador__foto {
  touch-action: pinch-zoom;
}
.visualizador__aviso {
  max-width: 28rem;
  margin: 0;
  padding: 16px;
  text-align: center;
  font-size: 16px;
}
.visualizador__seta {
  position: absolute;
  top: 50%;
  z-index: 1;
  width: 48px;
  height: 48px;
  margin-top: -24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 2px solid #fff;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.75);
  color: #fff;
  font-size: 28px;
  line-height: 1;
  cursor: pointer;
}
.visualizador__seta--esq {
  left: 8px;
}
.visualizador__seta--dir {
  right: 8px;
}
.visualizador__legenda {
  margin: 0;
  font-size: 15px;
}
.visualizador__discreto {
  margin: 0;
  font-size: 13px;
  color: #d4d4d8;
}
.visualizador__acoes {
  display: flex;
  gap: 10px;
}
.visualizador__acoes > * {
  flex: 1;
}
button:focus-visible,
a:focus-visible {
  outline: 3px solid #facc15;
  outline-offset: 2px;
}
</style>
