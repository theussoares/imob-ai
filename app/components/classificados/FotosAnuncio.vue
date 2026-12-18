<script setup lang="ts">
import { FOTOS_ANUNCIO_MAX } from '~~/shared/models/classificados'
import { isResizableImage } from '~/utils/image'
import { prepararFotoLocal, type FotoItem } from '~/utils/foto-anuncio'

/**
 * Lista de fotos do anúncio: adicionar, tirar e reordenar (a primeira é a capa). As fotos novas são reduzidas aqui,
 * no aparelho, e só sobem quando o formulário envia: o anúncio ainda pode nem existir (a pasta do bucket leva o id
 * do imóvel). Reordenar é por botões, e não por arrastar: no celular, onde a maioria cadastra, arrastar numa grade
 * rolável briga com a rolagem, e botão funciona também com teclado e leitor de tela.
 */
const props = defineProps<{ modelValue: FotoItem[]; desabilitado?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [FotoItem[]]; adicionadas: [number] }>()

const entrada = ref<HTMLInputElement | null>(null)
const processando = ref(false)
const avisos = ref<string[]>([])

const total = computed(() => props.modelValue.length)
const cheio = computed(() => total.value >= FOTOS_ANUNCIO_MAX)

function escolher() {
  entrada.value?.click()
}

async function aoEscolher(e: Event) {
  const el = e.target as HTMLInputElement
  const arquivos = Array.from(el.files ?? [])
  el.value = ''
  if (!arquivos.length) return
  avisos.value = []
  const vaga = FOTOS_ANUNCIO_MAX - total.value
  if (arquivos.length > vaga) {
    avisos.value.push(`Cabem mais ${vaga} ${vaga === 1 ? 'foto' : 'fotos'} neste anúncio (máximo de ${FOTOS_ANUNCIO_MAX}). As que passaram do limite ficaram de fora.`)
  }
  processando.value = true
  const novas: FotoItem[] = []
  for (const arquivo of arquivos.slice(0, Math.max(vaga, 0))) {
    if (!isResizableImage(arquivo)) {
      avisos.value.push(`"${arquivo.name}" não é uma imagem aceita. Envie JPG, PNG ou WebP.`)
      continue
    }
    try {
      novas.push(await prepararFotoLocal(arquivo))
    } catch {
      avisos.value.push(`Não foi possível preparar "${arquivo.name}". Tente outra foto.`)
    }
  }
  processando.value = false
  if (novas.length) {
    emit('update:modelValue', [...props.modelValue, ...novas])
    emit('adicionadas', novas.length)
  }
}

function mover(i: number, delta: -1 | 1) {
  const j = i + delta
  if (j < 0 || j >= props.modelValue.length) return
  const copia = [...props.modelValue]
  ;[copia[i], copia[j]] = [copia[j]!, copia[i]!]
  emit('update:modelValue', copia)
}

function tirar(i: number) {
  const f = props.modelValue[i]
  if (f?.url.startsWith('blob:')) URL.revokeObjectURL(f.url)
  emit('update:modelValue', props.modelValue.filter((_, k) => k !== i))
}

onBeforeUnmount(() => {
  for (const f of props.modelValue) if (f.estado === 'local' && f.url.startsWith('blob:')) URL.revokeObjectURL(f.url)
})
</script>

<template>
  <div class="an-fotos">
    <p id="fotos-contagem" class="an-fotos-conta" aria-live="polite">{{ total }} de {{ FOTOS_ANUNCIO_MAX }} fotos</p>
    <p class="an-dica">A primeira foto é a capa do anúncio. Fotos claras e sem filtro atraem mais contatos.</p>

    <ul v-if="total" class="an-fotos-grade">
      <li v-for="(f, i) in modelValue" :key="f.chave" class="an-foto">
        <img :src="f.url" :alt="`Foto ${i + 1}${i === 0 ? ', capa' : ''}`" loading="lazy" width="160" height="120">
        <span v-if="i === 0" class="an-selo an-foto-capa">Capa</span>
        <span v-if="f.estado !== 'atual'" class="an-selo an-selo-aviso an-foto-estado">{{ f.estado === 'local' ? 'Nova' : 'Em análise' }}</span>
        <div class="an-foto-acoes">
          <button type="button" :disabled="desabilitado || i === 0" :aria-label="`Mover a foto ${i + 1} para antes`" @click="mover(i, -1)">‹</button>
          <button type="button" :disabled="desabilitado || i === total - 1" :aria-label="`Mover a foto ${i + 1} para depois`" @click="mover(i, 1)">›</button>
          <button type="button" :disabled="desabilitado" :aria-label="`Remover a foto ${i + 1}`" @click="tirar(i)">Remover</button>
        </div>
      </li>
    </ul>

    <div v-if="avisos.length" class="an-caixa an-caixa-aviso" role="status">
      <p v-for="a in avisos" :key="a">{{ a }}</p>
    </div>

    <input ref="entrada" class="an-fotos-input" type="file" accept="image/jpeg,image/png,image/webp" multiple tabindex="-1" aria-hidden="true" @change="aoEscolher">
    <button type="button" class="an-btn an-btn-contorno" :disabled="desabilitado || cheio || processando" aria-describedby="fotos-contagem" @click="escolher">
      {{ processando ? 'Preparando as fotos…' : cheio ? 'Limite de fotos atingido' : total ? 'Adicionar mais fotos' : 'Adicionar fotos' }}
    </button>
  </div>
</template>

<style>
.an-fotos-conta {
  margin: 0;
  font-weight: 700;
  font-size: 15px;
}
.an-fotos-input {
  display: none;
}
.an-fotos-grade {
  list-style: none;
  margin: 12px 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}
.an-foto {
  position: relative;
  border: 1px solid var(--an-line);
  border-radius: 10px;
  overflow: hidden;
  background: var(--an-sf);
}
.an-foto img {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
}
.an-foto-capa {
  position: absolute;
  top: 6px;
  left: 6px;
  background: var(--an-primary);
  color: #fff;
}
.an-foto-estado {
  position: absolute;
  top: 6px;
  right: 6px;
}
.an-foto-acoes {
  display: flex;
  gap: 4px;
  padding: 6px;
}
.an-foto-acoes button {
  min-height: 40px;
  min-width: 40px;
  padding: 0 10px;
  border: 1px solid var(--an-line2);
  border-radius: 8px;
  background: #fff;
  color: var(--an-ink);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}
.an-foto-acoes button:last-child {
  margin-left: auto;
}
.an-foto-acoes button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
@media (min-width: 720px) {
  .an-fotos-grade {
    grid-template-columns: repeat(4, 1fr);
  }
}
</style>
