<script setup lang="ts">
/**
 * Campo de senha das telas de acesso (`AuthShell`), com o botão de mostrar.
 *
 * Mostrar a senha não é enfeite: no celular, errar uma letra no teclado
 * pequeno é a causa mais comum de "a senha não funciona", e a pessoa só
 * descobre vendo o que digitou.
 *
 * `textual` (só a Área do Cliente passa): o botão vira a palavra «Mostrar», sem
 * ícone nem `aria-label`. O olho não diz a um leitor de tela nem a quem não
 * conhece o ícone se a senha está visível; o rótulo fixo com `aria-pressed`
 * evita o outro erro comum, trocar o texto («Esconder») e fazer o leitor
 * anunciar a mudança de nome e o estado juntos. O painel segue com o olho.
 */
/**
 * `inheritAttrs: false` + `$attrs` no input: `aria-invalid` e `aria-describedby`
 * (erro e dica de uma página) têm de chegar ao `<input>`, e não à `<div>` da
 * raiz, onde não dizem nada a ninguém. Props dedicadas foram descartadas: cada
 * atributo ARIA novo viraria mais uma prop aqui. Os chamadores só passam props
 * declaradas, então a raiz não perde nenhum atributo que recebia antes.
 */
defineOptions({ inheritAttrs: false })
defineProps<{
  id: string
  autocomplete: 'current-password' | 'new-password'
  placeholder?: string
  textual?: boolean
}>()
const model = defineModel<string>({ required: true })
const visivel = ref(false)

/**
 * No envio, o campo volta a ser `password` antes de o navegador ler o
 * formulário. Enviado como `text`, o gerenciador de senhas não reconhece a
 * credencial e não oferece salvar, e alguns navegadores guardam o valor no
 * histórico de autopreenchimento de campos comuns — a senha visível para
 * qualquer um que digite a primeira letra no mesmo campo depois.
 *
 * Captura no `<form>` (e não um prop que cada página teria de lembrar de
 * ligar): as seis telas de acesso ficam cobertas por construção.
 */
const raiz = ref<HTMLElement | null>(null)
function esconder() {
  visivel.value = false
}
let form: HTMLFormElement | null = null
onMounted(() => {
  form = raiz.value?.closest('form') ?? null
  form?.addEventListener('submit', esconder, true)
})
onBeforeUnmount(() => form?.removeEventListener('submit', esconder, true))
</script>

<template>
  <div ref="raiz" class="pa-campo">
    <AppIcon name="lock" class="pa-campo-ic" />
    <input
      :id="id"
      v-model="model"
      :class="['pa-inp', 'com-olho', { 'com-olho-texto': textual }]"
      :type="visivel ? 'text' : 'password'"
      :autocomplete="autocomplete"
      :placeholder="placeholder"
      required
      v-bind="$attrs"
    >
    <button
      v-if="textual"
      type="button"
      class="pa-olho pa-olho-texto"
      :aria-pressed="visivel"
      :aria-controls="id"
      @click="visivel = !visivel"
    >Mostrar</button>
    <button
      v-else
      type="button"
      class="pa-olho"
      :aria-label="visivel ? 'Esconder senha' : 'Mostrar senha'"
      :aria-pressed="visivel"
      @click="visivel = !visivel"
    >
      <AppIcon :name="visivel ? 'eye-off' : 'eye'" />
    </button>
  </div>
</template>

<style>
/* Texto no lugar do ícone: a largura passa a depender da palavra, e o alvo de
   toque tem 44px de altura. As regras dependem de classes que só o modo
   `textual` emite, então o painel não é afetado. */
.pa-olho.pa-olho-texto {
  width: auto;
  min-width: 44px;
  height: 44px;
  padding: 0 10px;
  font-family: inherit;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
  text-decoration: underline;
  text-decoration-color: var(--ipe);
  text-decoration-thickness: 2px;
  text-underline-offset: 4px;
}
/* Três classes de propósito: `.pa-inp.com-olho` do AuthShell empata com duas
   (0,2,0) e a ordem dos chunks no build decidiria qual padding vale. */
.pa-inp.com-olho.com-olho-texto {
  padding-right: 84px;
}
</style>
