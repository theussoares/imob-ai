<script setup lang="ts">
import { estadoDaPagina } from '~~/shared/utils/portal-falha'

/**
 * Cabeçalho e estados das páginas da Área do Cliente que dependem da locação selecionada.
 *
 * Um componente só, e não cada página com o seu `v-if`, porque são cinco estados (carregando, falha, nenhum
 * contrato, locação indisponível, pronto) que precisam dizer a MESMA coisa em todas as telas: na primeira
 * versão cada tela decidia sozinha, e uma falha de rede aparecia como «nenhum contrato» numa e como tela em
 * branco noutra. A regra está em `estadoDaPagina`, testada; aqui é só o desenho.
 *
 * `semLocacao`: Solicitações e Ajuda mostram o contato da imobiliária, que não depende de contrato nenhum.
 * Quem está sem vínculo é justamente quem mais precisa desse contato.
 */
withDefaults(defineProps<{ titulo: string; subtitulo?: string; semLocacao?: boolean }>(), { subtitulo: '', semLocacao: false })

const tenant = useTenant()
// A Ajuda abre no contrato que estava na tela: sem `?l=&p=` quem tem dois contratos cairia no primeiro.
const route = useRoute()
const { lista, detalhe, carregada, falhaLista, indisponivel, erro, recarregar } = usePortalLocacao()
const { aberta, podeTrocar, abrir } = usePortalTrocaContrato()

const estado = computed(() =>
  estadoDaPagina({
    carregada: carregada.value,
    falhaLista: falhaLista.value,
    total: lista.value.length,
    indisponivel: indisponivel.value,
    temDetalhe: !!detalhe.value,
    erro: erro.value,
  }),
)

/**
 * «Tentar de novo» recarrega a lista, que precisa de rede: sem conexão ou com a sessão caída o botão fica
 * `aria-disabled` com o motivo escrito ao lado, e o clique, que o navegador ainda entrega, não faz nada.
 */
const bloqueio = usePortalBloqueio('atualizar')
const attrsTentar = computed(() => ({
  'aria-disabled': bloqueio.value ? ('true' as const) : undefined,
  'aria-describedby': bloqueio.value ? 'pg-motivo' : undefined,
}))

const erroRef = ref<{ focar: () => void } | null>(null)
/**
 * Foco no título da falha: o conteúdo da página some e o foco ficaria no botão que deixou de existir (ou no
 * topo do documento). `nextTick` porque o `PortalVazio` só existe depois do render que trouxe o estado.
 */
async function focarErro() {
  await nextTick()
  erroRef.value?.focar()
}
// Entrar em `falha` (primeira carga ou depois de um sucesso). Falhar DE NOVO no «Tentar de novo» não muda o
// estado, então o watch sozinho não bastaria: `tentarDeNovo` foca no fim. Alternativa descartada: um `key`
// no PortalVazio para remontar, que faria o cartão piscar a cada tentativa.
watch(estado, (e) => {
  if (e === 'falha') void focarErro()
})
async function tentarDeNovo() {
  if (bloqueio.value) return
  await recarregar()
  if (estado.value === 'falha') void focarErro()
}
</script>

<template>
  <div class="pg">
    <header class="pg-topo">
      <p class="pg-olho"><span aria-hidden="true" />Sua área do cliente</p>
      <h1 id="portal-titulo" tabindex="-1">{{ titulo }}</h1>
      <p v-if="subtitulo" class="pg-sub">{{ subtitulo }}</p>
    </header>

    <slot v-if="semLocacao" />

    <div v-else-if="estado === 'carregando'" class="pg-esq" aria-busy="true" aria-label="Carregando">
      <div class="pg-esq-cartao" />
      <div class="pg-esq-botao" />
      <div class="pg-esq-linha" />
      <div class="pg-esq-linha pg-esq-linha-curta" />
      <div class="pg-esq-linha" />
    </div>

    <PortalVazio
      v-else-if="estado === 'falha'"
      ref="erroRef"
      tom="erro"
      titulo="Não foi possível carregar."
      :texto="erro || 'Não conseguimos falar com o servidor. Verifique sua conexão e tente de novo.'"
    >
      <PortalBarraAcao rotulo="Não foi possível carregar.">
        <template #default="{ bloqueada }">
          <button type="button" class="pg-btn" :class="bloqueada ? 'pg-btn-contorno' : 'pg-btn-amarelo'" v-bind="attrsTentar" @click="tentarDeNovo">Tentar de novo</button>
        </template>
      </PortalBarraAcao>
      <p v-if="bloqueio" id="pg-motivo" class="pg-motivo">{{ bloqueio }}</p>
      <NuxtLink :to="{ path: '/area-cliente/ajuda', query: route.query }" class="pg-btn pg-btn-contorno">Falar com a imobiliária</NuxtLink>
    </PortalVazio>

    <PortalVazio
      v-else-if="estado === 'vazio'"
      titulo="Nenhum contrato disponível"
      :texto="`Se você já assinou um contrato com a ${tenant?.name || 'imobiliária'}, fale com ela para liberar o seu acesso.`"
    >
      <PortalContato />
    </PortalVazio>

    <PortalVazio
      v-else-if="estado === 'indisponivel'"
      titulo="Locação indisponível"
      texto="Esta locação não está mais disponível no seu acesso. Se achar que é um engano, fale com a imobiliária."
    >
      <PortalBarraAcao v-if="podeTrocar" v-slot="{ bloqueada }" rotulo="Abrir outro contrato">
        <button
          type="button"
          class="pg-btn"
          :class="bloqueada ? 'pg-btn-contorno' : 'pg-btn-amarelo'"
          aria-haspopup="dialog"
          :aria-expanded="aberta"
          @click="abrir"
        >Abrir outro contrato</button>
      </PortalBarraAcao>
      <NuxtLink :to="{ path: '/area-cliente/ajuda', query: route.query }" class="pg-btn pg-btn-contorno">Falar com a imobiliária</NuxtLink>
    </PortalVazio>

    <slot v-else />
  </div>
</template>

<style scoped>
.pg {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.pg-topo h1 {
  margin: 4px 0 0;
  font-size: clamp(26px, 5vw, 32px);
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -0.01em;
}
.pg-olho {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: var(--fs-caption);
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ink-soft);
}
.pg-olho span {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--gestao-amarelo);
}
.pg-sub {
  margin: 6px 0 0;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.pg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid transparent;
  border-radius: 10px;
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}
/* Amarelo fixo: dentro de `.gestao-tema` o `--brand` é preto no claro e branco no escuro. No celular é só desta barra. */
.pg-btn-amarelo {
  min-height: 48px;
  border-color: var(--gestao-amarelo);
  background: var(--gestao-amarelo);
  color: #17171a;
}
.pg-btn-contorno {
  border-color: var(--line-2);
  background: var(--paper);
  color: var(--ink);
}
.pg-btn[aria-disabled='true'] {
  cursor: not-allowed;
  opacity: 0.6;
}
.pg-btn:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
.pg-motivo {
  margin: 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
/* Esqueleto com a forma do que vem: cartão, botão e lista. Três alturas, para não parecer uma tela em branco. */
.pg-esq {
  display: grid;
  gap: 14px;
}
.pg-esq-cartao,
.pg-esq-botao,
.pg-esq-linha {
  border-radius: 14px;
  background: linear-gradient(100deg, var(--line) 30%, var(--surface) 50%, var(--line) 70%) 0 0 / 300% 100%;
  animation: pg-brilho 1.4s ease-in-out infinite;
}
.pg-esq-cartao {
  height: 150px;
}
.pg-esq-botao {
  height: 48px;
  border-radius: 10px;
}
.pg-esq-linha {
  height: 64px;
}
.pg-esq-linha-curta {
  width: 70%;
}
@keyframes pg-brilho {
  to {
    background-position: -150% 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pg-esq-cartao,
  .pg-esq-botao,
  .pg-esq-linha {
    animation: none;
  }
}
</style>
