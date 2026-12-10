<script setup lang="ts">
/**
 * Menu da conta (perfil, tema, restaurar dados do demo, sair). Abre de dois lugares: do avatar no
 * cabeçalho, no celular, e do bloco do usuário no rodapé do menu lateral, no desktop. Um componente só
 * para os dois não divergirem: antes ele vivia inline no layout, e a cópia que se esquece é a que perde
 * um item (o «Restaurar dados» do demo, por exemplo).
 *
 * Quem posiciona é o pai (classe no elemento raiz): para baixo no cabeçalho, para cima no rodapé.
 */
import { PERFIS } from '../../domain/permissions'

const emit = defineEmits<{ fechar: []; restaurar: []; sair: [] }>()

const { sessao } = useGestaoSessao()
const store = useGestaoStore()
const tema = useGestaoTema()
const TEMAS = [
  { v: 'sistema', r: 'Sistema' },
  { v: 'claro', r: 'Claro' },
  { v: 'escuro', r: 'Escuro' },
] as const
</script>

<template>
  <div
    v-if="sessao"
    role="menu"
    class="absolute z-40 flex w-56 flex-col gap-1 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-2 shadow-[0_8px_24px_rgba(20,22,26,0.12)]"
  >
    <p class="m-0 px-3 py-1 text-[var(--ink-soft)]">{{ PERFIS[sessao.perfil].nome }}</p>
    <div role="group" aria-label="Tema" class="flex gap-1 px-1 pb-1" data-testid="tema">
      <button
        v-for="t in TEMAS"
        :key="t.v"
        type="button"
        class="min-h-9 flex-1 cursor-pointer rounded-lg border px-2 text-[length:var(--fs-caption)] font-semibold"
        :class="tema.preferencia.value === t.v ? 'border-[var(--brand)] bg-[var(--brand)] text-[var(--on-brand)]' : 'border-[var(--line-2)] text-[var(--ink-soft)]'"
        :aria-pressed="tema.preferencia.value === t.v"
        :data-testid="`tema-${t.v}`"
        @click="tema.definir(t.v)"
      >
        {{ t.r }}
      </button>
    </div>
    <button v-if="!store.http" type="button" role="menuitem" class="min-h-11 cursor-pointer rounded-lg border-0 bg-transparent px-3 text-left font-semibold hover:bg-[var(--surface)]" @click="emit('fechar'); emit('restaurar')">
      Restaurar dados
    </button>
    <button type="button" role="menuitem" class="min-h-11 cursor-pointer rounded-lg border-0 bg-transparent px-3 text-left font-semibold hover:bg-[var(--surface)]" data-testid="sair" @click="emit('fechar'); emit('sair')">
      {{ store.http ? 'Sair' : 'Trocar perfil' }}
    </button>
  </div>
</template>
