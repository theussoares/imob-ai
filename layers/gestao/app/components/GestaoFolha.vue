<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

/**
 * Folha (celular) / diálogo (desktop) sobre `<dialog>` nativo. O `showModal()` entrega de graça o fundo inerte,
 * a contenção do foco e o Esc; uma folha feita de `div` + `role="dialog"` precisaria reimplementar os três, e o
 * `inert` manual do fundo já falhou em Safari antigo. O pai manda em `aberta`: Esc e clique no fundo só pedem
 * `fechar`, para o pai poder recusar (envio em andamento, por exemplo) sem a folha sumir por trás dele.
 */
const props = defineProps<{ aberta: boolean; titulo: string; descricao?: string }>()
const emit = defineEmits<{ fechar: [] }>()

const dialogo = ref<HTMLDialogElement | null>(null)
/** Não pode se chamar `titulo`: no template o ref engoliria a prop de mesmo nome e `{{ titulo }}` mostrava o elemento. */
const tituloEl = ref<HTMLElement | null>(null)
// useId e não Math.random: ids sorteados no servidor e de novo no cliente divergiam e geravam hydration mismatch.
const id = useId()
const idTitulo = `folha-t-${id}`
const idDescricao = `folha-d-${id}`

/**
 * Teclado do celular. No iOS ele não encolhe o viewport de layout, só o visual: a folha, presa ao fundo do layout,
 * ficava atrás do teclado com o campo em foco e a linha de ações (Devolver, Registrar) invisíveis. Medir o
 * `visualViewport` e subir a folha pela diferença é o que resolve nos dois sistemas; `interactive-widget` na meta
 * do viewport foi descartado porque o Safari o ignora. No desktop (diálogo centrado) não há teclado na tela.
 */
const teclado = ref(0)
const visivel = ref<number | null>(null)
function medirTeclado() {
  const vv = window.visualViewport
  if (!vv || window.matchMedia('(min-width: 768px)').matches) {
    teclado.value = 0
    visivel.value = null
    return
  }
  teclado.value = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
  visivel.value = Math.round(vv.height)
  // O campo em foco pode ter ficado sob a nova borda da folha: traz de volta, sem rolar a página por trás.
  const foco = document.activeElement
  if (teclado.value && foco instanceof HTMLElement && dialogo.value?.contains(foco)) foco.scrollIntoView({ block: 'nearest' })
}
let ouvindo = false
function ouvirTeclado(ligar: boolean) {
  const vv = typeof window === 'undefined' ? undefined : window.visualViewport
  if (!vv || ligar === ouvindo) return
  ouvindo = ligar
  if (ligar) {
    vv.addEventListener('resize', medirTeclado)
    vv.addEventListener('scroll', medirTeclado)
    medirTeclado()
  } else {
    vv.removeEventListener('resize', medirTeclado)
    vv.removeEventListener('scroll', medirTeclado)
    teclado.value = 0
    visivel.value = null
  }
}

function sincronizar() {
  const d = dialogo.value
  if (!d) return
  if (props.aberta && !d.open) {
    d.showModal()
    ouvirTeclado(true)
    void nextTick(() => tituloEl.value?.focus())
  } else if (!props.aberta && d.open) {
    d.close()
    ouvirTeclado(false)
  }
}
onMounted(sincronizar)
watch(() => props.aberta, sincronizar)
onBeforeUnmount(() => ouvirTeclado(false))

/** Esc fecharia o `<dialog>` por conta própria, deixando `aberta` verdadeira: cancela e devolve a decisão ao pai. */
function aoCancelar(e: Event) {
  e.preventDefault()
  emit('fechar')
}
/** Chrome pode fechar num segundo Esc sem `cancel` cancelável; sem avisar, `aberta` ficaria verdadeira e o pai não reabriria. */
function aoFecharPorFora() {
  ouvirTeclado(false)
  if (props.aberta) emit('fechar')
}
/** O conteúdo fica num filho com o padding; o alvo do clique ser o próprio `<dialog>` significa clique no fundo. */
function aoClicar(e: MouseEvent) {
  if (e.target === dialogo.value) emit('fechar')
}
</script>

<template>
  <dialog
    ref="dialogo"
    class="gestao-folha"
    :style="teclado || visivel ? { '--folha-teclado': `${teclado}px`, '--folha-visivel': `${visivel}px` } : undefined"
    :aria-labelledby="idTitulo"
    :aria-describedby="descricao ? idDescricao : undefined"
    @cancel="aoCancelar"
    @close="aoFecharPorFora"
    @click="aoClicar"
  >
    <div class="gestao-folha__corpo">
      <h2 :id="idTitulo" ref="tituloEl" tabindex="-1" class="gestao-folha__titulo">{{ titulo }}</h2>
      <p v-if="descricao" :id="idDescricao" class="gestao-folha__descricao">{{ descricao }}</p>
      <div class="gestao-folha__conteudo"><slot /></div>
      <div v-if="$slots.acoes" class="gestao-folha__acoes"><slot name="acoes" /></div>
    </div>
  </dialog>
</template>

<style scoped>
.gestao-folha {
  padding: 0;
  border: 0;
  color: var(--ink);
  background: var(--paper);
  width: 100%;
  max-width: 100%;
  margin: auto 0 var(--folha-teclado, 0);
  max-height: min(90dvh, calc(var(--folha-visivel, 100dvh) - 12px));
  border-radius: 16px 16px 0 0;
  overflow: hidden;
}
.gestao-folha[open] {
  display: flex;
}
.gestao-folha::backdrop {
  background: rgba(0, 0, 0, 0.55);
}
.gestao-folha__corpo {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: 0;
  padding: 20px 16px calc(16px + env(safe-area-inset-bottom));
  gap: 12px;
}
.gestao-folha__titulo {
  margin: 0;
  font-size: 18px;
  line-height: 1.3;
  font-weight: 700;
}
.gestao-folha__titulo:focus {
  outline: none;
}
.gestao-folha__descricao {
  margin: 0;
  font-size: 15px;
  color: var(--ink-soft);
}
.gestao-folha__conteudo {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.gestao-folha__acoes {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: flex-end;
}
@media (min-width: 768px) {
  .gestao-folha {
    margin: auto;
    max-height: 90dvh;
    max-width: 560px;
    border-radius: 16px;
    border: 1px solid var(--line);
  }
  .gestao-folha__corpo {
    padding: 24px;
  }
}
</style>
