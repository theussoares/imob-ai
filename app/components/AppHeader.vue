<script setup lang="ts">
import type { Tenant } from "~~/shared/models/tenant";
import { itensDoMenu } from "~~/shared/utils/header-menu";
import { fundoDoCabecalho, logoPorFundo } from "~~/shared/utils/logo-por-fundo";

/**
 * `tenant` por prop só para a PRÉVIA do painel (/gestao/site): o componente real, alimentado pelo formulário em
 * edição. Sem a prop, lê o tenant global, como sempre. Alternativa descartada: um cabeçalho "de mentira" no
 * painel, que divergiria do site no primeiro ajuste de CSS.
 */
const props = defineProps<{ tenant?: Tenant | null }>();
const tenantGlobal = useTenant();
const tenant = computed(() => props.tenant ?? tenantGlobal.value);
const { whatsappLink } = useContact();
const route = useRoute();

/**
 * Quais destinos existem — a regra mora em `shared/utils/header-menu.ts`, fora
 * do componente, porque este repositório não tem teste de componente (decisão
 * registrada no `vitest.config.ts`) e a condição da Área do Cliente já quebrou
 * antes, sem deixar erro.
 */
const itens = computed(() => itensDoMenu(tenant.value, whatsappLink(), route.path));

/**
 * Logo certa para o fundo do cabeçalho: a de fundo escuro nos estilos Marca e Escuro, quando existe.
 * `sem-logo` e o nome escondido no celular seguem a logo EFETIVA, e não `tenant.logoUrl`: com só a logo escura
 * enviada e o cabeçalho Claro não há logo a desenhar, e esconder o nome deixaria o topo sem identidade.
 */
const logo = computed(() => logoPorFundo(tenant.value, fundoDoCabecalho(tenant.value?.headerStyle)));

const aberto = ref(false);
const barra = ref<HTMLElement | null>(null);

/**
 * Fecha ao navegar.
 *
 * O painel flutua por cima da página, então sem isto ele continuaria aberto
 * sobre o conteúdo novo — e a pessoa tocaria no link duas vezes achando que o
 * primeiro toque não pegou.
 */
watch(() => route.fullPath, () => { aberto.value = false });

/**
 * Fecha no clique fora e no Esc.
 *
 * O clique fora existe porque o painel passou a flutuar POR CIMA da página:
 * tocar no conteúdo atrás é o gesto natural para dispensá-lo, e sem isso o
 * único jeito de fechar é acertar o burger de novo.
 *
 * O Esc é o par disso para quem navega por teclado — mesma saída, sem mouse.
 */
onClickOutside(barra, () => { aberto.value = false });
onKeyStroke("Escape", () => { aberto.value = false });
</script>

<template>
  <header class="bar">
    <div ref="barra" class="bar-in">
      <!--
        Com logo, o nome some no celular porque a própria arte já o carrega e
        não cabe duas vezes ao lado do burger. Sem logo, o nome é a ÚNICA marca
        da página e fica sempre visível: esconder os dois deixava o topo do
        celular sem identidade nenhuma — o ícone de reserva era branco sobre
        transparente, uma caixa vazia de 140px.

        Escondido com `sr-only`, não `hidden`: o link continua se chamando pelo
        nome da imobiliária no leitor de tela, e não "Compra · Venda · Locação".
      -->
      <NuxtLink class="brand" :class="{ 'sem-logo': !logo }" to="/">
        <span class="mark" aria-hidden="true">
          <img
            v-if="logo"
            :src="logo"
            alt=""
          />
          <AppIcon v-else name="home" />
        </span>
        <span>
          <b :class="logo ? 'sr-only md:not-sr-only md:flex' : ''">{{ tenant?.name || "Imóveis" }}</b>
          <small v-if="tenant?.tagline">{{ tenant.tagline }}</small>
        </span>
      </NuxtLink>

      <!--
        Sempre no DOM, aberto ou fechado: quem mostra e esconde é o CSS, não
        `v-if`/`v-show`. Assim os links existem no HTML do SSR e valem como
        navegação interna para o rastreador mesmo com o menu fechado — e no
        desktop o mesmo markup vira uma linha, sem `!important` brigando com
        estilo inline.
      -->
      <nav
        id="menu-site"
        class="menu"
        :class="{ aberto }"
        aria-label="Menu do site"
      >
        <template v-for="item in itens" :key="item.label">
          <a
            v-if="item.externo"
            class="menu-item destaque"
            :href="item.to"
            target="_blank"
            rel="noopener"
          >
            <AppIcon name="wa" />
            {{ item.label }}
          </a>
          <NuxtLink v-else class="menu-item" :to="item.to">
            {{ item.label }}
          </NuxtLink>
        </template>
      </nav>

      <!--
        Só no celular (o CSS o esconde no desktop, onde os itens já estão na
        barra). `aria-expanded` e `aria-controls` porque um botão que abre algo
        precisa dizer o que abriu e se está aberto — sem isso, leitor de tela
        anuncia "botão" e nada mais.
      -->
      <button
        class="burger"
        type="button"
        :aria-expanded="aberto"
        aria-controls="menu-site"
        :aria-label="aberto ? 'Fechar menu' : 'Abrir menu'"
        @click="aberto = !aberto"
      >
        <AppIcon :name="aberto ? 'close' : 'menu'" />
      </button>
    </div>
  </header>
</template>
