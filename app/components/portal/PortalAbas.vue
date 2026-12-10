<script setup lang="ts">
import type { PapelPortal } from '~~/shared/models/portal-gestao'
import { abaAtiva, abasDoPortal, itensDoMais, type ItemMais } from '~~/shared/utils/portal-navegacao'

/**
 * Abas fixas no pé do celular (Início, Financeiro, Documentos) e o botão «Mais», que abre uma folha com o
 * resto. No computador o menu lateral continua mandando: este componente some acima de 767 px.
 *
 * O amarelo da marca NÃO aparece aqui: no celular ele é reservado à barra de ação (`PortalBarraAcao`), para
 * o único botão amarelo da tela ser o que faz a coisa principal. A aba ativa se marca por peso e por um
 * traço no topo, em tinta. Alternativa descartada: pintar a aba ativa de amarelo, que competia com a ação
 * e, no tema claro, dava texto amarelo sobre branco sem contraste.
 *
 * A folha é o `GestaoFolha` (`<dialog>` nativo): Esc, fundo inerte e devolução do foco ao botão «Mais»
 * vêm do navegador, sem reimplementar.
 */
const props = defineProps<{ papel: PapelPortal | null; temVistorias: boolean }>()

const route = useRoute()
const { selecionada } = usePortalLocacao()

// Mesma origem do `PortalMenu`: sem a seleção, trocar de aba voltaria à locação padrão e o «Visualizando
// como» de quem tem mais de um papel se perderia a cada toque.
const query = computed(() => (selecionada.value ? { l: selecionada.value.id, p: selecionada.value.papel } : undefined))
const abas = computed(() => abasDoPortal(props.papel))
const itens = computed(() => itensDoMais(props.papel, props.temVistorias))
const ativa = computed(() => abaAtiva(route.path))
// Mesma regra de prefixo de `abaAtiva` (o caminho ou um filho dele): `startsWith` puro marcaria
// `/area-cliente/imovel` também em `/area-cliente/imovel-novo`. «Atividades» é âncora da Visão geral, nunca página.
const itemAtual = (i: ItemMais) => !i.hash && (route.path === i.rota || route.path.startsWith(`${i.rota}/`))

const folha = ref(false)
// Navegar (item da folha, aba, voltar do navegador) fecha a folha: ela é modal e não pode ficar por cima da
// página nova.
watch(() => route.fullPath, () => { folha.value = false })
// Alargar a janela com a folha aberta (girar o aparelho) escondia as abas e deixava a folha como diálogo
// centrado, sem o botão que a abriu.
const celular = usePortalCelular()
watch(celular, (e) => { if (!e) folha.value = false })
</script>

<template>
  <nav class="abas" aria-label="Seções">
    <template v-for="a in abas" :key="a.chave">
      <NuxtLink
        v-if="a.rota"
        :to="{ path: a.rota, query }"
        class="aba"
        :class="{ ativa: ativa === a.chave }"
        :aria-current="ativa === a.chave ? 'page' : undefined"
      >
        <svg class="aba-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="a.icone" /></svg>
        <span class="aba-rotulo">{{ a.rotulo }}</span>
      </NuxtLink>
      <button
        v-else
        type="button"
        class="aba"
        :class="{ ativa: ativa === a.chave }"
        :aria-current="ativa === a.chave ? 'page' : undefined"
        aria-haspopup="dialog"
        :aria-expanded="folha"
        @click="folha = true"
      >
        <svg class="aba-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="a.icone" /></svg>
        <span class="aba-rotulo">{{ a.rotulo }}</span>
      </button>
    </template>
  </nav>

  <GestaoFolha :aberta="folha" titulo="Mais" @fechar="folha = false">
    <ul class="mais-lista">
      <li v-for="i in itens" :key="i.rotulo">
        <NuxtLink :to="{ path: i.rota, query, hash: i.hash }" class="mais-item" :aria-current="itemAtual(i) ? 'page' : undefined" @click="folha = false">
          <svg class="mais-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="i.icone" /></svg>
          {{ i.rotulo }}
        </NuxtLink>
      </li>
    </ul>
  </GestaoFolha>
</template>

<style scoped>
/* Base escondida e liga no celular, com `max-width`: o mesmo corte do layout, que o `portal-mobile.test.ts`
   guarda (o teste não varre este arquivo; a convenção é mantida à mão). */
.abas {
  display: none;
}
@media (max-width: 767px) {
  .abas {
    display: flex;
    border-top: 1px solid var(--line);
    background: var(--paper);
  }
}
.aba {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  min-height: 56px;
  /* 2px e não 4px: a 200% a sílaba mais longa («mentos») pede ~88px e o miolo da aba tinha 86px. */
  padding: 6px 2px;
  border: 0;
  background: transparent;
  color: var(--ink-soft);
  font: inherit;
  font-size: var(--fs-caption);
  font-weight: 600;
  line-height: 1.15;
  text-align: center;
  text-decoration: none;
  cursor: pointer;
}
.aba-ic {
  width: 24px;
  height: 24px;
  flex: none;
}
.aba-rotulo {
  max-width: 100%;
  overflow-wrap: break-word;
}
.aba.ativa {
  color: var(--ink);
  font-weight: 800;
}
.aba.ativa::before {
  content: '';
  position: absolute;
  top: 0;
  left: 25%;
  right: 25%;
  height: 3px;
  border-radius: 0 0 3px 3px;
  background: var(--ink);
}
.aba:focus-visible,
.mais-item:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: -4px;
  border-radius: 8px;
}
.mais-lista {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}
.mais-item {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 48px;
  padding: 0 4px;
  color: var(--ink);
  font-weight: 600;
  text-decoration: none;
}
.mais-ic {
  width: 22px;
  height: 22px;
  flex: none;
  color: var(--ink-soft);
}
</style>
