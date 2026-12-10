<script setup lang="ts">
/**
 * Barra de ação das telas de acesso da Área do Cliente: no celular fica fixa no
 * pé, com o botão principal ao alcance do polegar; no desktop é um bloco comum.
 *
 * Mora DENTRO do `<form>` (último filho), e não fora com `form="id"`: o
 * `AuthPasswordField` esconde a senha ouvindo o `submit` do `<form>` ancestral,
 * e um botão ligado por atributo não passa por esse caminho em todo navegador.
 *
 * Sem `visualViewport` nem script de teclado: no iOS a barra fica sob o teclado
 * enquanto ele está aberto. Acompanhar o teclado por JS custa mais do que vale
 * numa tela de dois campos, em que o «Ir» do teclado já envia o formulário.
 */
defineProps<{ rotulo: string }>()
</script>

<template>
  <div class="pa-barra" role="region" :aria-label="rotulo">
    <slot />
  </div>
</template>

<style>
.pa-barra {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 20px;
}

/* Contornado de propósito: o amarelo é só do botão principal de cada tela. Na
   resposta de recuperar senha o próximo passo está no e-mail, e em «link
   vencido» é o pedido de outro link; um segundo botão amarelo diria o contrário.
   Mora aqui, e não no `<style>` de uma página, porque o CSS de página só carrega
   com o chunk dela: abrir definir senha direto pelo convite o mostraria sem
   estilo. A classe só existe no portal, então a regra não alcança o /admin. */
.pa-btn-contorno {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 44px;
  padding: 0 18px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: transparent;
  color: var(--ink);
  font-family: inherit;
  font-size: 15px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}
.pa-btn-contorno:hover {
  border-color: var(--ink);
}
.pa-btn-contorno:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
.pa-btn-contorno[aria-disabled="true"] {
  color: var(--muted);
  cursor: not-allowed;
}
.pa-btn-contorno[aria-disabled="true"]:hover {
  border-color: var(--line);
}
/* Link que faz papel de botão amarelo (`NuxtLink class="pa-btn"`): sem isto herda
   o sublinhado de link. */
.pa-barra a.pa-btn {
  text-decoration: none;
}

@media (max-width: 767px) {
  .pa-gestao .pa-barra {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 20;
    margin-top: 0;
    padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
    background: var(--paper);
    border-top: 1px solid var(--line);
  }
  .pa-gestao .pa-barra > * {
    width: 100%;
  }
  /* Altura fixa do `.pa-btn` (50px, do AuthShell, que o /admin também usa) cortava o rótulo que quebra em
     duas linhas com texto ampliado: só aqui ele cresce, e o texto quebrado fica centralizado. */
  .pa-gestao .pa-barra .pa-btn {
    height: auto;
    min-height: 48px;
    padding-block: 10px;
    text-align: center;
  }
  .pa-gestao .pa-barra .pa-btn-contorno {
    padding-block: 10px;
    text-align: center;
  }
  /* Cabe a barra com dois botões empilhados (2 × 48 + 8 + padding), para o
     fim do formulário nunca ficar escondido atrás dela. `:has` limita o espaço
     às telas que têm a barra; padding global deixaria um vazio em recuperar e
     definir senha. */
  .pa-gestao .pa-main:has(.pa-barra) {
    padding-bottom: calc(140px + env(safe-area-inset-bottom));
  }
}
</style>
