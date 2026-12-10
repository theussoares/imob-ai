<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Vistoriador } from '../../domain/vistoria-respostas'
import { PASSOS_SUBSTITUIR, TEXTO_SUBSTITUIR } from '../../domain/vistoria-tela'

/**
 * Confirmação de «Substituir por nova vistoria», no lugar do `confirm()` do navegador: a ação é irreversível (a
 * original sai do fluxo quando a nova for publicada), e o `confirm()` não tem onde perguntar quem vai a campo nem
 * mostrar o antes e o depois. O botão de confirmar não é amarelo: o amarelo da tela é «Responder com adendo», e
 * dois amarelos fariam a ação irreversível parecer o caminho padrão.
 *
 * `inicial` é o vistoriador sugerido (o da original); a escolha volta a ele cada vez que a folha abre, para quem
 * desistiu da última vez não confirmar com um nome que escolheu e esqueceu.
 */
const props = defineProps<{ aberta: boolean; vistoriadores: Vistoriador[]; inicial: string; ocupado: boolean }>()
const emit = defineEmits<{ fechar: []; confirmar: [vistoriadorId: string] }>()

const escolhido = ref(props.inicial)
watch(
  () => props.aberta,
  (a) => {
    if (a) escolhido.value = props.inicial
  },
)

const opcao =
  'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--line-controle)] px-3.5 font-semibold has-[:checked]:border-[var(--ink)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2'
</script>

<template>
  <GestaoFolha :aberta="aberta" titulo="Substituir por nova vistoria?" @fechar="emit('fechar')">
    <div class="[display:grid] gap-4 text-[15px]" data-testid="substituir-folha">
      <p class="m-0">{{ TEXTO_SUBSTITUIR }}</p>

      <section class="[display:grid] gap-1" aria-labelledby="substituir-passos">
        <h3 id="substituir-passos" class="m-0 text-[13px] font-bold tracking-wide text-[var(--ink-soft)] uppercase">O que acontece com este laudo</h3>
        <ol class="m-0 [display:grid] list-none gap-2 p-0">
          <li v-for="(p, n) in PASSOS_SUBSTITUIR" :key="p.quando" class="flex items-start gap-2.5">
            <span class="[display:grid] size-6 shrink-0 place-items-center rounded-full bg-[var(--surface)] text-[13px] font-bold" aria-hidden="true">{{ n + 1 }}</span>
            <span><strong>{{ p.quando }}:</strong> {{ p.texto }}</span>
          </li>
        </ol>
      </section>

      <fieldset class="m-0 [display:grid] min-w-0 gap-1.5 border-0 p-0">
        <legend class="mb-1 p-0 text-[13px] font-bold tracking-wide text-[var(--ink-soft)] uppercase">Quem vai a campo</legend>
        <p v-if="!vistoriadores.length" class="m-0 text-[var(--ink-soft)]">Nenhum vistoriador cadastrado.</p>
        <label v-for="v in vistoriadores" :key="v.id" :class="opcao">
          <input v-model="escolhido" type="radio" name="substituir-vistoriador" :value="v.id" class="size-5 accent-[var(--ink)]" data-testid="substituir-vistoriador" />
          {{ v.nome }}
          <span v-if="escolhido === v.id" class="ml-auto font-bold" aria-hidden="true">✓</span>
        </label>
      </fieldset>
    </div>
    <template #acoes>
      <button
        type="button"
        class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-5 font-bold text-[var(--ink)]"
        @click="emit('fechar')"
      >
        Voltar
      </button>
      <button
        type="button"
        class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--danger-line)] bg-[var(--paper)] px-5 font-bold text-[var(--danger)] disabled:cursor-wait disabled:opacity-60"
        :disabled="ocupado || !escolhido"
        :aria-busy="ocupado"
        data-testid="substituir-confirmar"
        @click="emit('confirmar', escolhido)"
      >
        Substituir por nova vistoria
      </button>
    </template>
  </GestaoFolha>
</template>
