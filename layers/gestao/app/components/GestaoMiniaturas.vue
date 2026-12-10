<script setup lang="ts">
import { computed } from 'vue'
import type { MidiaNaTela } from '../../domain/vistoria-tela'

/**
 * Tira de miniaturas do item. Não pede URL: quem usa chama `pedir` do `useUrlsDeMidia` para as fotos visíveis e
 * passa `url`. Vídeo mostra só o ▶, sem URL, porque buscar o arquivo para desenhar um quadro custaria dados
 * móveis do vistoriador por uma imagem que o toque no botão já substitui.
 */
const props = withDefaults(defineProps<{ midias: MidiaNaTela[]; url: (id: string) => string | null | undefined; max?: number }>(), { max: 6 })
const emit = defineEmits<{ abrir: [indice: number]; repetir: [id: string] }>()

/**
 * Pedido que falhou (`null`): o toque pede de novo em vez de abrir um visualizador sem imagem. A `<img>` lazy também
 * avisa no erro: a URL assinada pode vencer antes de a miniatura entrar na tela, e sem isso ficava a imagem quebrada.
 * Mídia do aparelho fica de fora: a object URL é local, e pedir ao servidor uma mídia que ainda não subiu não ajuda.
 */
const semUrl = (m: MidiaNaTela) => m.tipo === 'foto' && !m.noAparelho && props.url(m.id) === null

const excedente = computed(() => Math.max(0, props.midias.length - props.max))
/** Com excedente, o último botão vira «+N» e ocupa a vaga de uma miniatura: `max` botões no total. */
const visiveis = computed(() => (excedente.value ? props.midias.slice(0, props.max - 1) : props.midias))
const resto = computed(() => props.midias.length - visiveis.value.length)
</script>

<template>
  <div v-if="midias.length" class="gestao-minis" role="group" aria-label="Fotos e vídeos do item">
    <button
      v-for="(m, i) in visiveis"
      :key="m.id"
      type="button"
      class="gestao-mini"
      :aria-label="semUrl(m) ? `${m.legenda}: não carregou, toque para tentar de novo` : m.legenda"
      @click="semUrl(m) ? emit('repetir', m.id) : emit('abrir', i)"
    >
      <span v-if="m.noAparelho" class="gestao-mini__marca" aria-hidden="true">↑</span>
      <span v-else-if="m.tipo === 'video'" class="gestao-mini__marca" aria-hidden="true">▶</span>
      <span v-else-if="semUrl(m)" class="gestao-mini__marca" aria-hidden="true">↻</span>
      <img
        v-else-if="url(m.id)"
        :src="url(m.id)!"
        alt=""
        loading="lazy"
        decoding="async"
        width="44"
        @error="!m.noAparelho && emit('repetir', m.id)"
        height="44"
      />
    </button>
    <button v-if="excedente" type="button" class="gestao-mini gestao-mini--mais" :aria-label="`Ver mais ${resto} fotos e vídeos`" @click="emit('abrir', visiveis.length)">
      +{{ resto }}
    </button>
  </div>
</template>

<style scoped>
.gestao-minis {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.gestao-mini {
  position: relative;
  width: 44px;
  height: 44px;
  padding: 0;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 2px solid var(--line-controle, #71717a);
  border-radius: 8px;
  background: var(--surface, #f4f4f5);
  color: var(--ink, #17171a);
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.gestao-mini img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.gestao-mini__marca {
  font-size: 16px;
}
.gestao-mini:focus-visible {
  outline: 3px solid var(--ink, #17171a);
  outline-offset: 2px;
}
</style>
