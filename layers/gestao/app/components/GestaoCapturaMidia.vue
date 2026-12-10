<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { duracaoVideoOk, MIDIA_MAX_BYTES, VIDEO_MAX_SEGUNDOS } from '../../domain/vistoria-modelo'
import { fotoEscura } from '../../domain/vistoria-tela'
import { medirLuminancia } from '../composables/useLuminancia'

/**
 * Captura de foto e vídeo de UM item, dentro do próprio item. Antes era uma seção no topo com um select de 67
 * itens: para fotografar o 3.4 o vistoriador subia a tela, achava o item na lista e descia de novo, e a foto não
 * aparecia onde ele estava.
 *
 * Por `<input type="file" capture>`: a `Permissions-Policy: camera=()` do site bloqueia `getUserMedia`, e abrir a
 * câmera exigiria afrouxar a política do site público inteiro. O input abre a câmera do sistema, que o vistoriador
 * já conhece, e devolve um arquivo. Tudo vai para a fila do aparelho (`useFilaVistoria`), nunca direto ao servidor.
 *
 * A hora da captura sai de `File.lastModified` ANTES de reduzir: o canvas gera um arquivo novo, com a hora de
 * agora, e a foto pode subir horas depois. O laudo mostra a hora da vistoria.
 *
 * `destaque`: quem decide é o pai (`amareloDoCampo`); a Foto só é amarela quando o pai manda `destaque` e nenhuma
 * ação maior da tela tem o amarelo. Dois amarelos juntos (Foto e Enviar, por exemplo) competiriam entre si.
 */
const props = withDefaults(
  defineProps<{ vistoriaId: string; alvoId: string; rotulo: string; bloqueado: boolean; motivoBloqueio?: string; destaque?: boolean }>(),
  { motivoBloqueio: undefined, destaque: true },
)
const emit = defineEmits<{ guardada: [] }>()

const fila = useFilaVistoria()
const toast = useToast()
const { reduzirParaVistoria } = useRedimensionarFoto()
const ocupado = ref(false)
const foto = ref<HTMLInputElement | null>(null)
const fotoDeNovo = ref<HTMLInputElement | null>(null)
const video = ref<HTMLInputElement | null>(null)

/**
 * Foto escura esperando a escolha. Os bytes ficam só aqui, na memória: a medida é feita ANTES da fila porque o que
 * entra nela só sai por recusa do servidor (`descartarRetido`), e «Refazer» precisa jogar esta fora sem rastro.
 */
const previa = ref<{ bytes: ArrayBuffer; mime: string; capturadaEm: string | null; url: string } | null>(null)

const MIME_VIDEO: Record<string, string> = { mp4: 'video/mp4', mov: 'video/quicktime' }
/** Alguns Android entregam o vídeo com `type` vazio: o formato sai da extensão. Fora de MP4/MOV o bucket recusa. */
const mimeDoVideo = (f: File): string | null =>
  Object.values(MIME_VIDEO).includes(f.type) ? f.type : (MIME_VIDEO[f.name.split('.').pop()?.toLowerCase() ?? ''] ?? null)

/**
 * Duração pelo próprio navegador, ou `NaN` quando ele não a dá. `muted` e `playsInline` porque o Safari do iPhone
 * não carrega nem o metadado de um vídeo que, para ele, tocaria com som em tela cheia.
 */
function duracao(f: File): Promise<number> {
  return new Promise((ok) => {
    const url = URL.createObjectURL(f)
    const el = document.createElement('video')
    const fim = (d: number) => {
      clearTimeout(t)
      URL.revokeObjectURL(url)
      ok(d)
    }
    const t = setTimeout(() => fim(Number.NaN), 10_000)
    el.muted = true
    el.playsInline = true
    el.preload = 'metadata'
    el.onloadedmetadata = () => fim(el.duration)
    el.onerror = () => fim(Number.NaN)
    el.src = url
  })
}

const horaDaCaptura = (f: File) => (f.lastModified > 0 ? new Date(f.lastModified).toISOString() : null)

async function enfileirar(tipo: 'foto' | 'video', bytes: ArrayBuffer, mime: string, capturadaEm: string | null) {
  await fila.adicionarMidia({ midiaId: crypto.randomUUID(), vistoriaId: props.vistoriaId, alvoId: props.alvoId, tipo, mime, capturadaEm, bytes })
  emit('guardada')
  toast.success(tipo === 'foto' ? 'Foto guardada no aparelho.' : 'Vídeo guardado no aparelho.')
}

/** Um arquivo por vez: o input não tem `multiple`, e a câmera devolve uma foto. */
function tirar(ev: Event): File | null {
  const input = ev.target as HTMLInputElement
  const arquivo = input.files?.[0] ?? null
  input.value = ''
  return arquivo
}

async function comOcupado(fn: () => Promise<void>) {
  ocupado.value = true
  try {
    await fn()
  } catch (e) {
    toast.error((e as Error)?.message || 'Não foi possível guardar no aparelho.')
  } finally {
    ocupado.value = false
  }
}

function fotoEscolhida(ev: Event) {
  const arquivo = tirar(ev)
  if (!arquivo) return
  return comOcupado(async () => {
    const capturadaEm = horaDaCaptura(arquivo)
    const r = await reduzirParaVistoria(arquivo)
    if ('erro' in r) return void toast.error(r.erro)
    // Mede a foto já reduzida (JPEG): é a que vai para o laudo, e o navegador sempre a decodifica.
    const blob = new Blob([r.bytes], { type: r.mime })
    const luz = await medirLuminancia(blob)
    if (luz !== null && fotoEscura(luz)) {
      previa.value = { bytes: r.bytes, mime: r.mime, capturadaEm, url: URL.createObjectURL(blob) }
      return
    }
    await enfileirar('foto', r.bytes, r.mime, capturadaEm)
  })
}

function videoEscolhido(ev: Event) {
  const arquivo = tirar(ev)
  if (!arquivo) return
  return comOcupado(async () => {
    const m = mimeDoVideo(arquivo)
    if (!m) return void toast.error('Use vídeos em MP4 ou MOV.')
    if (arquivo.size > MIDIA_MAX_BYTES) return void toast.error('Vídeo acima de 50 MB. Grave um trecho menor.')
    // Recusa só a duração medida acima do limite. Duração que o navegador não deu (`NaN`, ou `Infinity` de
    // alguns Android) passa: recusá-la barrava um vídeo de 8 s gravado no próprio aparelho, e quem segura o
    // armazenamento é o teto de 50 MB, que vale do mesmo jeito.
    const d = await duracao(arquivo)
    if (Number.isFinite(d) && !duracaoVideoOk(d)) return void toast.error(`O vídeo pode ter até ${VIDEO_MAX_SEGUNDOS} segundos.`)
    await enfileirar('video', await arquivo.arrayBuffer(), m, horaDaCaptura(arquivo))
  })
}

function largarPrevia() {
  if (previa.value) URL.revokeObjectURL(previa.value.url)
  previa.value = null
}
/**
 * Abre a câmera pelo input que mora DENTRO da folha: com o `<dialog>` modal aberto, o resto da página é inerte, e o
 * input de fora pode não abrir o seletor. O clique vem antes de fechar, ainda no gesto do toque, que é o que o
 * navegador exige para abrir a câmera.
 */
function refazer() {
  fotoDeNovo.value?.click()
  largarPrevia()
}
function usarAssim() {
  const p = previa.value
  if (!p) return
  largarPrevia()
  return comOcupado(() => enfileirar('foto', p.bytes, p.mime, p.capturadaEm))
}
onBeforeUnmount(largarPrevia)

function abrir(qual: 'foto' | 'video') {
  if (props.bloqueado || ocupado.value) return
  ;(qual === 'foto' ? foto : video).value?.click()
}

const base = 'inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 font-bold'
const amarelo = `${base} bg-[var(--gestao-amarelo)] text-[#17171a] hover:opacity-90`
const contorno = `${base} border border-[var(--line-controle)] bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--surface)]`
/** Travado é sólido, com cadeado e o motivo: contornado cinza parecia ativo, e cinza claro some no sol. */
const travado = `${base} cursor-not-allowed bg-[var(--surface)] text-[var(--ink)]`
const contornoFolha = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-5 font-bold text-[var(--ink)]'
const amareloFolha = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-[var(--gestao-amarelo)] px-5 font-bold text-[#17171a] hover:opacity-90'
</script>

<template>
  <div class="flex flex-wrap gap-2" data-testid="captura">
    <button
      type="button"
      :class="bloqueado ? travado : destaque ? amarelo : contorno"
      :aria-disabled="bloqueado || ocupado"
      :aria-busy="ocupado"
      data-testid="captura-foto"
      @click="abrir('foto')"
    >
      <GestaoCadeado v-if="bloqueado" />
      <span>Foto<span class="sr-only"> de {{ rotulo }}</span></span>
      <span v-if="bloqueado" class="text-[13px] font-semibold">· {{ motivoBloqueio ?? 'Captura bloqueada' }}</span>
    </button>
    <button
      type="button"
      :class="bloqueado ? travado : contorno"
      :aria-disabled="bloqueado || ocupado"
      :aria-busy="ocupado"
      data-testid="captura-video"
      @click="abrir('video')"
    >
      <GestaoCadeado v-if="bloqueado" />
      <span>Vídeo<span class="sr-only"> de {{ rotulo }}, até {{ VIDEO_MAX_SEGUNDOS }} segundos</span></span>
      <span v-if="bloqueado" class="text-[13px] font-semibold">· {{ motivoBloqueio ?? 'Captura bloqueada' }}</span>
    </button>
    <input ref="foto" type="file" accept="image/*" capture="environment" class="hidden" data-testid="captura-foto-input" @change="fotoEscolhida" />
    <input ref="video" type="file" accept="video/*" capture="environment" class="hidden" data-testid="captura-video-input" @change="videoEscolhido" />

    <!-- Fechar (Esc, fundo) descarta, como «Refazer» sem abrir a câmera: a foto não entrou na fila, e deixá-la
         pendurada esperando uma escolha que a tela já não mostra seria pior. -->
    <GestaoFolha :aberta="!!previa" titulo="Foto escura. Refazer com a lanterna?" descricao="Prévia: esta foto ainda não entrou na fila de envio." @fechar="largarPrevia">
      <figure v-if="previa" class="m-0 [display:grid] gap-2" data-testid="captura-previa">
        <img :src="previa.url" alt="Prévia da foto escura" class="max-h-[45dvh] w-full rounded-[10px] bg-[var(--surface)] object-contain" />
        <figcaption class="text-[14px] text-[var(--ink-soft)]">{{ rotulo }} · foto nova. «Refazer» descarta esta e abre a câmera. «Usar assim» manda esta para a fila.</figcaption>
      </figure>
      <template #acoes>
        <button type="button" :class="amareloFolha" data-testid="captura-refazer" @click="refazer">Refazer</button>
        <button type="button" :class="contornoFolha" data-testid="captura-usar-assim" @click="usarAssim">Usar assim</button>
        <input ref="fotoDeNovo" type="file" accept="image/*" capture="environment" class="hidden" @change="fotoEscolhida" />
      </template>
    </GestaoFolha>
  </div>
</template>
