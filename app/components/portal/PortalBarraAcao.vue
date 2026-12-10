<script setup lang="ts">
/**
 * Ação principal da página, fixa no pé do celular (acima das abas) e no lugar de sempre no desktop.
 *
 * No celular o conteúdo é teleportado para `#portal-acao`, que o layout põe dentro do `.dock`. `defer`
 * porque o alvo é do layout, montado depois da página que usa este componente.
 *
 * Alternativa descartada: `position: sticky; bottom: 0` no próprio lugar. Sticky prende ao contêiner, e
 * a ação mora dentro de um cartão, longe do fim da página: ao rolar além do cartão a barra sumiria junto
 * com ele. Fixa no pé, ela fica visível enquanto a pessoa lê o resto.
 *
 * Bloqueada (sem rede ou sessão expirada), o layout esconde o `#portal-acao` e o Teleport desliga: o conteúdo
 * volta para dentro do cartão, onde o motivo está escrito. Alternativa descartada: deixar a barra no pé com o
 * botão cinza, que mostraria uma ação morta sem o texto que explica por quê. O slot recebe `bloqueada` para o
 * botão trocar o estilo principal pelo secundário: amarelo é de ação que funciona.
 */
defineProps<{
  /** Lê o que a barra faz para quem usa leitor de tela, ex.: «Aluguel de dezembro de 2026». */
  rotulo: string
}>()

const celular = usePortalCelular()
const bloqueada = usePortalBloqueada()
// Mesma condição que liga o Teleport: só a barra que de fato foi para o pé ganha o acabamento de barra.
const noPe = computed(() => celular.value && !bloqueada.value)

/**
 * Quando a rede cai ou volta, o Teleport muda o nó de lugar e o navegador manda o foco para o `body`: quem
 * estava num botão da barra (teclado, leitor de tela) perdia o lugar. `flush: 'pre'` lê o foco antes de o DOM
 * mudar; depois do render o mesmo elemento recebe o foco de volta. Alternativa descartada: focar o primeiro
 * botão da barra, que erraria quando a barra tem dois (contestar e aceitar).
 */
const raiz = ref<HTMLElement | null>(null)
watch(noPe, async () => {
  const ativo = document.activeElement
  if (!(ativo instanceof HTMLElement) || !raiz.value?.contains(ativo)) return
  await nextTick()
  if (ativo.isConnected && document.activeElement !== ativo) ativo.focus()
}, { flush: 'pre' })
</script>

<template>
  <Teleport defer to="#portal-acao" :disabled="!celular || bloqueada">
    <div ref="raiz" class="barra-acao" :class="{ 'barra-acao--pe': noPe }" role="region" :aria-label="rotulo">
      <slot :bloqueada="bloqueada" />
    </div>
  </Teleport>
</template>

<style scoped>
.barra-acao {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
/*
 * Fora do pé (desktop, ou celular bloqueado, quando o Teleport desliga) a barra divide a linha com os
 * irmãos do cartão em vez de virar um bloco de largura própria.
 */
.barra-acao:not(.barra-acao--pe) {
  flex: 1 1 auto;
  min-width: 0;
}
/*
 * Só a barra teleportada ganha cara de barra, por classe e não pela largura da tela: a media query sozinha
 * valia também para a barra bloqueada, que volta para dentro do cartão, e ela caía ali com borda de topo,
 * fundo e filhos esticados (o boleto ficava estreito e centrado ao lado do «Já paguei»).
 */
@media (max-width: 767px) {
  .barra-acao--pe {
    flex-wrap: nowrap;
    padding: 10px 16px;
    border-top: 1px solid var(--line);
    background: var(--paper);
  }
  .barra-acao--pe > :deep(*) {
    flex: 1;
    min-width: 0;
  }
}
</style>
