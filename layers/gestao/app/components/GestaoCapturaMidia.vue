<script setup lang="ts">
import { duracaoVideoOk, MIDIA_MAX_BYTES, VIDEO_MAX_SEGUNDOS } from '../../domain/vistoria-modelo'

/**
 * Captura de foto e vídeo no campo, por `<input type="file" capture>`: a `Permissions-Policy: camera=()` do
 * site bloqueia `getUserMedia`, e abrir a câmera exigiria afrouxar a política do site público inteiro. O input
 * abre a câmera do sistema, que o vistoriador já conhece, e devolve um arquivo.
 *
 * Tudo vai para a fila do aparelho (`useFilaVistoria`), nunca direto para o servidor: com ou sem sinal o
 * caminho é o mesmo.
 *
 * A hora da captura sai de `File.lastModified` ANTES de reduzir: o canvas gera um arquivo novo, com a hora de
 * agora, e a foto pode subir horas depois. O laudo mostra a hora da vistoria.
 */
const props = defineProps<{ vistoriaId: string; itens: { id: string; rotulo: string }[]; bloqueado: boolean }>()

const fila = useFilaVistoria()
const toast = useToast()
const { reduzirParaVistoria } = useRedimensionarFoto()
const alvo = ref('')
const ocupado = ref(false)
const foto = ref<HTMLInputElement | null>(null)
const video = ref<HTMLInputElement | null>(null)

watch(
  () => props.itens,
  (itens) => {
    if (!itens.some((i) => i.id === alvo.value)) alvo.value = itens[0]?.id ?? ''
  },
  { immediate: true },
)

const MIME_VIDEO: Record<string, string> = { mp4: 'video/mp4', mov: 'video/quicktime' }
/** Alguns Android entregam o vídeo com `type` vazio: o formato sai da extensão. Fora de MP4/MOV o bucket recusa. */
const mimeDoVideo = (f: File): string | null =>
  Object.values(MIME_VIDEO).includes(f.type) ? f.type : (MIME_VIDEO[f.name.split('.').pop()?.toLowerCase() ?? ''] ?? null)

/** Duração pelo próprio navegador. Sem metadado em 10 s vira `NaN`, que `duracaoVideoOk` recusa. */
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
    el.preload = 'metadata'
    el.onloadedmetadata = () => fim(el.duration)
    el.onerror = () => fim(Number.NaN)
    el.src = url
  })
}

const horaDaCaptura = (f: File) => (f.lastModified > 0 ? new Date(f.lastModified).toISOString() : null)

async function guardar(tipo: 'foto' | 'video', arquivo: File) {
  const capturadaEm = horaDaCaptura(arquivo)
  let bytes: ArrayBuffer
  let mime: string
  if (tipo === 'foto') {
    const r = await reduzirParaVistoria(arquivo)
    if ('erro' in r) return void toast.error(r.erro)
    ;({ bytes, mime } = r)
  } else {
    const m = mimeDoVideo(arquivo)
    if (!m) return void toast.error('Use vídeos em MP4 ou MOV.')
    if (arquivo.size > MIDIA_MAX_BYTES) return void toast.error('Vídeo acima de 50 MB. Grave um trecho menor.')
    if (!duracaoVideoOk(await duracao(arquivo))) return void toast.error(`O vídeo pode ter até ${VIDEO_MAX_SEGUNDOS} segundos.`)
    mime = m
    bytes = await arquivo.arrayBuffer()
  }
  await fila.adicionarMidia({ midiaId: crypto.randomUUID(), vistoriaId: props.vistoriaId, alvoId: alvo.value, tipo, mime, capturadaEm, bytes })
}

async function escolhido(tipo: 'foto' | 'video', ev: Event) {
  const input = ev.target as HTMLInputElement
  const arquivos = [...(input.files ?? [])]
  input.value = ''
  if (!arquivos.length || !alvo.value) return
  ocupado.value = true
  try {
    for (const a of arquivos) await guardar(tipo, a)
    toast.success(arquivos.length > 1 ? `${arquivos.length} arquivos guardados no aparelho.` : tipo === 'foto' ? 'Foto guardada no aparelho.' : 'Vídeo guardado no aparelho.')
  } catch (e) {
    toast.error((e as Error)?.message || 'Não foi possível guardar no aparelho.')
  } finally {
    ocupado.value = false
  }
}

const btn =
  'inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
</script>

<template>
  <section class="[display:grid] gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="captura-titulo" data-testid="captura">
    <h2 id="captura-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Fotos e vídeos</h2>
    <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
      Do item
      <select
        v-model="alvo"
        :disabled="bloqueado || !itens.length"
        class="min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)]"
        data-testid="captura-alvo"
      >
        <option v-for="i in itens" :key="i.id" :value="i.id">{{ i.rotulo }}</option>
      </select>
    </label>
    <div class="flex flex-wrap gap-2">
      <button type="button" :class="btn" :disabled="bloqueado || ocupado || !alvo" data-testid="captura-foto" @click="foto?.click()">Tirar foto</button>
      <button type="button" :class="btn" :disabled="bloqueado || ocupado || !alvo" data-testid="captura-video" @click="video?.click()">Gravar vídeo</button>
    </div>
    <p class="m-0 text-[length:var(--fs-caption)] text-[var(--ink-soft)]">Vídeo de até {{ VIDEO_MAX_SEGUNDOS }} segundos. Tudo fica no aparelho e sobe quando houver sinal.</p>
    <input ref="foto" type="file" accept="image/*" capture="environment" class="hidden" data-testid="captura-foto-input" @change="escolhido('foto', $event)" />
    <input ref="video" type="file" accept="video/*" capture="environment" class="hidden" data-testid="captura-video-input" @change="escolhido('video', $event)" />
  </section>
</template>
