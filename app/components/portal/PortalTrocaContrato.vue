<script setup lang="ts">
import { ROTULO_PAPEL } from '~~/shared/models/portal-gestao'
import { imovelCurto, opcoesDeContrato, outroTemPendencia, type OpcaoContrato } from '~~/shared/utils/portal-navegacao'

/**
 * Botão «Trocar contrato» no cabeçalho e a folha com as opções. Cada opção é um vínculo (contrato + papel):
 * a mesma pessoa pode ser inquilina de um imóvel e proprietária de outro, e uma escolha só substitui as
 * duas dependentes de antes («Visualizando como» e «Imóvel»).
 *
 * Reverte o `<select>` nativo de `PortalSeletores`, escolhido por dar área de toque, leitor de tela e o
 * seletor do sistema de graça. Dois selects dependentes pediam ao cliente decidir o papel antes de achar o
 * imóvel; uma lista de rádios mostra tudo de uma vez. O custo assumido: foco, Esc e fechamento passam a
 * depender do `GestaoFolha` (`<dialog>` nativo), não mais do seletor do sistema. O dropdown desenhado à mão
 * continua descartado, pelos mesmos motivos.
 *
 * Só aparece com mais de um vínculo (`podeTrocar`): com um só não há o que escolher. `aberta` vem de
 * `usePortalTrocaContrato`, porque a tela de locação indisponível abre esta mesma folha. A seleção mora só na URL
 * (`usePortalLocacao().trocar`); nada vai para `localStorage` nem cookie.
 *
 * Qualquer clique que não seja de seta (mouse, toque, leitor de tela) troca na hora; no teclado as setas só
 * movem a marca e Enter ou Espaço aplicam. O rádio nativo dispara `change` e `click` a cada seta, e trocar o
 * contrato na primeira tiraria o cliente da folha antes de ele ler as opções: o teclado paga uma tecla a mais.
 * Distinguir pela seta (e não pelo ponteiro) é o que mantém o leitor de tela, que clica sem pointerdown nem
 * tecla, funcionando.
 *
 * Sem amarelo da marca: no celular ele é reservado à barra de ação.
 */
const { lista, selecionada, trocar } = usePortalLocacao()
const { aberta, podeTrocar, abrir } = usePortalTrocaContrato()
const route = useRoute()

const opcoes = computed(() => opcoesDeContrato(lista.value))
const atual = computed(() => (selecionada.value ? `${selecionada.value.id}:${selecionada.value.papel}` : ''))

/** Ponto no botão fechado: só para pendência fora do contrato aberto, que o cliente não veria de outro modo. */
const outroPendente = computed(() => outroTemPendencia(lista.value, atual.value))

/** Rádio marcado na folha: só vira contrato ao aplicar. Volta à seleção real ao abrir e ao fechar (Esc). */
const marcada = ref(atual.value)
watch([aberta, atual], () => { marcada.value = atual.value })
// Voltar do navegador com a folha aberta não pode deixá-la por cima da página anterior.
watch(() => route.fullPath, () => { aberta.value = false })

/** Vale por uma tarefa (zerada por `setTimeout 0`): cobre só o `click` sintético que o rádio nativo dispara dentro do mesmo keydown da seta. Esse clique é marca, não escolha. */
let setaRecente = false
function aoApertar(e: KeyboardEvent) {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
  setaRecente = true
  // No Chromium a ordem é keydown, blur no rádio antigo, foco no novo, click, change, keyup. O click
  // simulado roda dentro da ação padrão do keydown, antes deste timer; `blur` e `keyup` foram descartados
  // porque o blur limpava a flag antes do click (a primeira seta trocava o contrato) e o keyup se perde se
  // o foco sair com Tab.
  setTimeout(() => { setaRecente = false }, 0)
}
function aoClicar(o: OpcaoContrato) {
  if (setaRecente) {
    setaRecente = false
    return
  }
  aplicar(o.chave)
}
function aplicar(chave: string) {
  // Firefox ainda dispara o `click` do Espaço no keyup depois de o keydown já ter aplicado: com a folha
  // fechada e `atual` ainda velho, `trocar` rodaria duas vezes.
  if (!aberta.value) return
  const o = opcoes.value.find((x) => x.chave === chave)
  aberta.value = false
  if (o && o.chave !== atual.value) void trocar(o.id, o.papel)
}
</script>

<template>
  <template v-if="podeTrocar">
    <button
      type="button"
      class="troca"
      aria-haspopup="dialog"
      :aria-expanded="aberta"
      data-testid="trocar-contrato"
      @click="abrir"
    >
      <svg class="troca-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7" /></svg>
      <span class="troca-imovel">{{ imovelCurto(selecionada!.imovel) }}</span>
      <span class="troca-papel">· {{ ROTULO_PAPEL[selecionada!.papel] }}</span>
      <span v-if="outroPendente" class="troca-ponto" aria-hidden="true" />
      <span class="sr">, trocar contrato<template v-if="outroPendente">, outro contrato tem pendência</template></span>
    </button>

    <GestaoFolha :aberta="aberta" titulo="Trocar contrato" @fechar="aberta = false">
      <fieldset class="opcoes">
        <legend class="sr">Contrato e papel</legend>
        <label v-for="o in opcoes" :key="o.chave" class="opcao" :class="{ marcada: o.chave === marcada }">
          <input
            type="radio"
            name="portal-contrato"
            class="opcao-radio"
            :value="o.chave"
            :checked="o.chave === marcada"
            @change="marcada = o.chave"
            @click="aoClicar(o)"
            @keydown="aoApertar"
            @keydown.enter.prevent="aplicar(marcada)"
            @keydown.space.prevent="aplicar(marcada)"
          >
          <span class="opcao-txt">
            <span class="opcao-imovel">{{ o.imovel }}</span>
            <span class="opcao-papel">{{ o.papelRotulo }}<template v-if="o.encerrada"> · Encerrada<template v-if="o.ateCurto"> · até {{ o.ateCurto }}</template></template></span>
            <span v-if="o.pendencia" class="opcao-pendencia">{{ o.pendencia }}</span>
          </span>
        </label>
      </fieldset>
    </GestaoFolha>
  </template>
</template>

<style scoped>
.troca {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 1 auto;
  min-width: 0;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-label);
  font-weight: 600;
  cursor: pointer;
}
.troca:hover {
  background: var(--surface);
}
.troca:focus-visible,
.opcao:has(:focus-visible) {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
.troca-ic {
  width: 18px;
  height: 18px;
  flex: none;
}
.troca-imovel {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* O papel nunca é cortado: é ele que separa dois vínculos do mesmo imóvel. */
.troca-papel {
  flex: none;
  white-space: nowrap;
}
/* `--danger-solid` e não `--danger`: este é cor de texto e no tema escuro vira rosa claro; o ponto é preenchimento
   e precisa do vermelho cheio nos dois temas. `flex: none` e 8px fixos: o nome do imóvel é quem cede (elipse). */
.troca-ponto {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--danger-solid);
}
.opcoes {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}
.opcao {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 48px;
  padding: 8px 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  cursor: pointer;
}
.opcao.marcada {
  border-color: var(--ink);
  background: var(--surface);
}
.opcao-radio {
  flex: none;
  width: 20px;
  height: 20px;
  margin: 0;
  accent-color: var(--ink);
}
.opcao-txt {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.opcao-imovel {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.opcao-papel {
  color: var(--ink-soft);
  font-size: var(--fs-label);
}
.opcao-pendencia {
  color: var(--danger);
  font-size: var(--fs-label);
  font-weight: 600;
}
/* Abaixo de 340 px (21,1875em com a letra padrão de 16 px) o botão, o sino e o avatar não cabem
   numa linha: o papel, que nunca corta, vazava para fora do botão e aparecia entre o sino e o avatar. O botão
   ganha a linha de cima inteira e o sino e o avatar descem para a de baixo. Alternativa descartada: inverter
   com `order` e deixar o sino em cima, que separaria a ordem do Tab da ordem que se vê.
   Em `em`, e não em px: no media query o `em` segue a letra padrão do navegador, e o Dimensionamento de
   texto do Chrome no Android aumenta a letra sem estreitar a tela. Com px, um celular de 375 com texto a
   200% nunca entrava no corte e o papel vazava de novo; com `em` o corte vira 678 px e ele entra. */
@media (max-width: 21.1875em) {
  .troca {
    flex: 1 1 100%;
  }
}
</style>
