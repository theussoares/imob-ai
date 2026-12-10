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
const { lista, detalhe, carregada, falhaLista, indisponivel, erro, recarregar } = usePortalLocacao()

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
      <div class="pg-esq-a" />
      <div class="pg-esq-b" />
    </div>

    <PortalVazio v-else-if="estado === 'falha'" titulo="Não foi possível carregar." :texto="erro || 'Verifique sua conexão e tente de novo.'">
      <button type="button" class="pg-btn" @click="recarregar">Tentar de novo</button>
    </PortalVazio>

    <PortalVazio
      v-else-if="estado === 'vazio'"
      titulo="Nenhum contrato disponível"
      :texto="`Se você já assinou um contrato com a ${tenant?.name || 'imobiliária'}, fale com ela para liberar o seu acesso.`"
    >
      <NuxtLink to="/area-cliente/ajuda" class="pg-btn">Falar com a imobiliária</NuxtLink>
    </PortalVazio>

    <PortalVazio
      v-else-if="estado === 'indisponivel'"
      titulo="Locação indisponível"
      texto="Esta locação não está mais disponível no seu acesso. Se achar que é um engano, fale com a imobiliária."
    >
      <NuxtLink to="/area-cliente/ajuda" class="pg-btn">Falar com a imobiliária</NuxtLink>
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
  border: 0;
  border-radius: 10px;
  background: var(--brand);
  color: var(--on-brand);
  font-size: var(--fs-ui);
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}
.pg-btn:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.pg-esq {
  display: grid;
  gap: 14px;
}
.pg-esq-a,
.pg-esq-b {
  border-radius: 14px;
  background: linear-gradient(100deg, var(--line) 30%, var(--surface) 50%, var(--line) 70%) 0 0 / 300% 100%;
  animation: pg-brilho 1.4s ease-in-out infinite;
}
.pg-esq-a {
  height: 150px;
}
.pg-esq-b {
  height: 220px;
}
@keyframes pg-brilho {
  to {
    background-position: -150% 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pg-esq-a,
  .pg-esq-b {
    animation: none;
  }
}
</style>
