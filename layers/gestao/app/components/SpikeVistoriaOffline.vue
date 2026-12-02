<script setup lang="ts">
/**
 * SPIKE (Task 12 de vistorias) — descartável. Tela que simula a vistoria aberta no campo:
 * mostra se há rede, se a página veio controlada pelo service worker e um rascunho guardado no
 * aparelho (localStorage aqui; a fila de verdade será IndexedDB). Nada de API: o que se mede é
 * se o SHELL abre sem rede.
 */
const props = defineProps<{ vistoriaId: string }>()

const online = ref(true)
const controlado = ref(false)
const escopo = ref('—')
const rascunho = ref('')
const aberturas = ref(0)
const chave = computed(() => `spike-vistoria:${props.vistoriaId}`)

onMounted(async () => {
  online.value = navigator.onLine
  window.addEventListener('online', () => (online.value = true))
  window.addEventListener('offline', () => (online.value = false))
  controlado.value = !!navigator.serviceWorker?.controller
  const reg = await navigator.serviceWorker?.getRegistration('/gestao/')
  escopo.value = reg?.scope ?? 'nenhum'
  rascunho.value = localStorage.getItem(chave.value) ?? ''
  aberturas.value = Number(localStorage.getItem(`${chave.value}:aberturas`) ?? 0) + 1
  localStorage.setItem(`${chave.value}:aberturas`, String(aberturas.value))
})
watch(rascunho, (v) => localStorage.setItem(chave.value, v))
</script>

<template>
  <main data-spike="vistoria" style="font-family: system-ui, sans-serif; padding: 24px; max-width: 560px">
    <h1 style="font-size: 22px; margin: 0 0 12px">Vistoria {{ vistoriaId }} (spike offline)</h1>
    <ul style="line-height: 1.8; padding-left: 18px">
      <li>Rede: <strong data-spike="rede">{{ online ? 'online' : 'SEM REDE' }}</strong></li>
      <li>Página servida pelo SW: <strong data-spike="controlado">{{ controlado ? 'sim' : 'não' }}</strong></li>
      <li>Escopo do SW: <code data-spike="escopo">{{ escopo }}</code></li>
      <li>Aberturas neste aparelho: <strong data-spike="aberturas">{{ aberturas }}</strong></li>
    </ul>
    <label style="display: block; margin-top: 12px">
      Observação da sala (fica no aparelho)
      <textarea v-model="rascunho" data-spike="rascunho" rows="4" style="display: block; width: 100%; margin-top: 4px" />
    </label>
    <p style="margin-top: 16px">
      <NuxtLink to="/gestao/vistorias">Lista</NuxtLink> ·
      <NuxtLink to="/gestao/vistorias/v-001">Vistoria v-001</NuxtLink> ·
      <NuxtLink to="/gestao/vistorias/v-002">Vistoria v-002</NuxtLink>
    </p>
  </main>
</template>
