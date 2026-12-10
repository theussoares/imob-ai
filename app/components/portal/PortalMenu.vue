<script setup lang="ts">
/**
 * Menu lateral da Área do Cliente, só no computador (coluna fixa). Abaixo de 768 px ele some: quem navega
 * no celular são as abas do pé (`PortalAbas`). A gaveta que existia aqui foi descartada porque escondia a
 * navegação atrás de um botão no topo, longe do polegar.
 *
 * O logo é o da imobiliária (`tenant.logoUrl`), num selo claro: logo de imobiliária quase sempre é escuro
 * sobre transparente, e no tema escuro, direto sobre o fundo, sumia. Sem logo, o nome dela. A identidade
 * da plataforma não aparece aqui de propósito (ver o comentário do layout).
 *
 * Os links levam a seleção (`?l=&p=`) junto: sem ela, trocar de seção voltaria à locação padrão e o
 * «Visualizando como» de quem tem mais de um papel se perderia a cada clique.
 */
export interface ItemMenuPortal {
  rota: string
  rotulo: string
  /** Caminho do SVG (24x24, traço). */
  icone: string
}

defineProps<{ itens: readonly ItemMenuPortal[] }>()

const route = useRoute()
const tenant = useTenant()
const { selecionada } = usePortalLocacao()

const query = computed(() => (selecionada.value ? { l: selecionada.value.id, p: selecionada.value.papel } : undefined))
const ativo = (rota: string) => (rota === '/area-cliente' ? route.path === rota : route.path.startsWith(rota))
const ajudaAtiva = computed(() => route.path.startsWith('/area-cliente/ajuda'))
</script>

<template>
  <nav class="menu" aria-label="Seções">
    <div class="menu-topo">
      <NuxtLink :to="{ path: '/area-cliente', query }" class="marca">
        <span v-if="tenant?.logoUrl" class="marca-selo">
          <img :src="tenant.logoUrl" :alt="tenant?.name || ''" class="marca-logo">
        </span>
        <b v-else class="marca-nome">{{ tenant?.name || 'Área do Cliente' }}</b>
        <small v-if="tenant?.logoUrl">Área do Cliente</small>
      </NuxtLink>
    </div>

    <p class="menu-rotulo">Menu principal</p>
    <ul class="menu-lista">
      <li v-for="i in itens" :key="i.rota">
        <NuxtLink
          :to="{ path: i.rota, query }"
          class="item"
          :class="{ ativo: ativo(i.rota) }"
          :aria-current="ativo(i.rota) ? 'page' : undefined"
        >
          <svg class="item-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="i.icone" /></svg>
          {{ i.rotulo }}
        </NuxtLink>
      </li>
    </ul>

    <div class="ajuda">
      <span class="ajuda-ic" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1v-4Zm16 0h-3v5h2a1 1 0 0 0 1-1v-4Z" /></svg>
      </span>
      <b>Precisa de ajuda?</b>
      <p>Fale com a {{ tenant?.name || 'imobiliária' }}: o contato dela está na Central de ajuda.</p>
      <NuxtLink :to="{ path: '/area-cliente/ajuda', query }" class="ajuda-link" :aria-current="ajudaAtiva ? 'page' : undefined">
        Central de ajuda
        <AppIcon name="chevron-right" />
      </NuxtLink>
    </div>
  </nav>
</template>

<style scoped>
.menu {
  display: none;
  flex-direction: column;
  gap: 4px;
  width: 272px;
  /* Paisagem em iPhone com notch (812–932 px já é layout de menu lateral): com `viewport-fit=cover` o menu
     desenharia sob o notch. */
  padding: 16px 12px;
  padding-left: max(12px, env(safe-area-inset-left));
  overflow-y: auto;
  border-right: 1px solid var(--line);
  background: var(--paper);
}
@media (min-width: 768px) {
  .menu {
    display: flex;
    position: sticky;
    top: 0;
    flex: none;
    height: 100dvh;
    width: 248px;
  }
}
.menu-topo {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px 12px;
}
.marca {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
  color: var(--ink);
  text-decoration: none;
}
.marca:focus-visible,
.item:focus-visible,
.ajuda-link:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
  border-radius: 8px;
}
.marca-selo {
  display: grid;
  place-items: center;
  height: 44px;
  padding: 4px 10px;
  border-radius: 10px;
  background: #fff;
  border: 1px solid var(--line);
}
.marca-logo {
  height: 34px;
  width: auto;
  max-width: 160px;
  object-fit: contain;
}
.marca-nome {
  font-size: var(--fs-body);
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.marca small {
  font-size: var(--fs-caption);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-soft);
}
.menu-rotulo {
  margin: 8px 0 4px;
  padding: 0 12px;
  font-size: var(--fs-caption);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-soft);
}
.menu-lista {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 10px;
  color: var(--ink-soft);
  font-weight: 600;
  text-decoration: none;
}
.item:hover {
  background: var(--surface);
}
.item.ativo {
  background: var(--surface);
  color: var(--ink);
  font-weight: 700;
  /* Mesmo realce do menu do painel: a faixa amarela diz «você está aqui» sem depender só da cor do texto. */
  box-shadow: inset 3px 0 0 var(--gestao-amarelo);
}
.item-ic {
  width: 20px;
  height: 20px;
  flex: none;
}
.ajuda {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  margin-top: auto;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface);
}
.ajuda-ic {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  margin-bottom: 6px;
  border-radius: 10px;
  background: var(--gestao-amarelo);
  color: #17171a;
}
.ajuda b {
  font-size: var(--fs-body);
}
.ajuda p {
  margin: 0;
  font-size: var(--fs-label);
  line-height: 1.45;
  color: var(--ink-soft);
}
.ajuda-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  margin-top: 4px;
  font-size: var(--fs-ui);
  font-weight: 700;
  color: var(--ink);
}
</style>
