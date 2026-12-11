<script setup lang="ts">
import { SITE_SECTION_HINTS, SITE_SECTION_LABELS } from '~~/shared/models/site-sections'

const toast = useToast()
const s = useSecoesSite()
onMounted(s.carregar)

async function salvar() {
  if (await s.salvar()) toast.success('Seções do site salvas. O site atualiza em até um minuto.')
}

const card = 'rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4 shadow-[0_1px_2px_rgba(20,22,26,0.05)] md:p-5'
</script>

<template>
  <!-- Nenhuma seção liberada = bloco ausente, e não uma lista vazia com "fale com o suporte":
       quem não contratou não precisa ser lembrado disso a cada visita às Configurações. -->
  <section v-if="s.disponivel && s.secoes.value && s.oferecidas.value.length" :class="card" aria-labelledby="cfg-site">
    <h2 id="cfg-site" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Seções do site</h2>
    <p class="mt-1 mb-3 text-[var(--ink-soft)]">Ligue ou desligue as seções liberadas para o seu site.</p>
    <ul class="m-0 flex list-none flex-col gap-3 p-0">
      <li v-for="sec in s.oferecidas.value" :key="sec">
        <label class="flex min-h-11 cursor-pointer items-start gap-3">
          <input v-model="s.secoes.value[sec]" type="checkbox" class="mt-1 size-5 accent-[var(--brand)]" :data-testid="`secao-${sec}`" />
          <span class="[display:grid] gap-0.5">
            <b>{{ SITE_SECTION_LABELS[sec] }}</b>
            <span class="text-[length:var(--fs-caption)] text-[var(--ink-soft)]">{{ SITE_SECTION_HINTS[sec] }}</span>
          </span>
        </label>
      </li>
    </ul>
    <p v-if="s.erro.value" role="alert" class="mt-3 mb-0 font-semibold text-[var(--danger)]">{{ s.erro.value }}</p>
    <button
      type="button"
      class="mt-4 min-h-11 cursor-pointer rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-5 font-bold hover:bg-[var(--line)] disabled:opacity-60"
      :disabled="s.salvando.value"
      data-testid="secoes-salvar"
      @click="salvar"
    >
      {{ s.salvando.value ? 'Salvando…' : 'Salvar seções do site' }}
    </button>
  </section>
</template>
