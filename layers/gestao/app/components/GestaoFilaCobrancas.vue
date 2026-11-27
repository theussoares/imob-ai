<script setup lang="ts">
import { dataDaFila, GRUPOS_FILA, linkDaCobranca, totalDaFila, type FilaCobrancas } from '../../domain/fila-cobrancas'

defineProps<{ fila: FilaCobrancas }>()

const mes = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`
</script>

<template>
  <section class="[display:grid] gap-4" aria-labelledby="fila-titulo" data-testid="fila-cobrancas">
    <div>
      <h2 id="fila-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Fila de cobranças</h2>
      <p class="m-0 text-[var(--ink-soft)]" data-testid="fila-total">
        {{ totalDaFila(fila) === 1 ? '1 item pede' : `${totalDaFila(fila)} itens pedem` }} ação da imobiliária.
      </p>
    </div>

    <!-- Os três grupos aparecem sempre, mesmo vazios: «0» diz que está em dia, e o grupo que some
         faria a tela parecer incompleta para quem confere. -->
    <section v-for="g in GRUPOS_FILA" :key="g.chave" class="[display:grid] gap-2" :aria-labelledby="`fila-${g.chave}`" :data-testid="`fila-grupo-${g.chave}`">
      <h3 :id="`fila-${g.chave}`" class="m-0 flex items-center gap-2 text-[length:var(--fs-body)] font-bold">
        {{ g.rotulo }}
        <span class="rounded-full border border-[var(--line-2)] bg-[var(--paper)] px-2.5 py-0.5 text-[length:var(--fs-caption)] font-bold" :data-testid="`fila-contagem-${g.chave}`">{{ fila[g.chave].length }}</span>
      </h3>
      <p v-if="!fila[g.chave].length" class="m-0 text-[var(--ink-soft)]">{{ g.vazio }}</p>
      <ul v-else class="m-0 flex list-none flex-col gap-2 p-0">
        <li v-for="i in fila[g.chave]" :key="`${i.cobrancaId}-${i.comprovanteId ?? ''}`">
          <NuxtLink
            :to="linkDaCobranca(i)"
            class="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-[var(--ink)] no-underline hover:bg-[var(--brand-ghost)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]"
            data-testid="fila-item"
          >
            <span class="min-w-0">
              <strong class="block">{{ i.imovel }}</strong>
              <span class="text-[length:var(--fs-label)] text-[var(--ink-soft)]">{{ i.locatario }} · {{ i.locacaoId }}</span>
            </span>
            <span class="text-right text-[length:var(--fs-label)]">
              <span class="block">Competência {{ mes(i.competencia) }} · vence em {{ dataDaFila(i.vencimento) }}</span>
              <span v-if="dataDaFila(i.desde)" class="block text-[var(--ink-soft)]">{{ g.desde }} {{ dataDaFila(i.desde) }}</span>
            </span>
          </NuxtLink>
        </li>
      </ul>
    </section>
  </section>
</template>
