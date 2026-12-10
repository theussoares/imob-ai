<script setup lang="ts">
import type { AtividadePortal } from '~~/shared/models/portal-gestao'
import { acaoDoSino, fraseDasNovas, quandoDoSino, rotuloDoSino } from '~~/shared/utils/portal-sino'

/**
 * Sino de atividades: o histórico da locação, no recorte do papel (o servidor já filtrou; esta tela só
 * mostra).
 *
 * «Vista» guardada no `localStorage` (`portal_atividades_vistas`), e não no servidor: é uma conveniência
 * deste aparelho, e gravar a leitura no banco pediria tabela, endpoint e política de privacidade para
 * decidir se o ponto vermelho aparece. O custo é o ponto voltar a aparecer em outro aparelho, aceito.
 * Todo acesso ao storage vai em `try/catch`: bloqueado, o sino só mostra tudo como novo.
 *
 * A lista abre numa folha (`GestaoFolha`, `<dialog>` nativo): Esc, «Fechar», o voltar do Android (o Chrome
 * manda `cancel` ao diálogo modal) e a devolução do foco ao sino vêm do navegador. Alternativa descartada: o
 * painel solto com `click`/`keydown` no `document`, que não prendia o foco nem tratava o voltar do celular.
 *
 * `AtividadePortal` não tem id; a identidade é locação + data + texto. Duas ações idênticas no mesmo
 * minuto contam como uma, o que para um aviso é o comportamento certo.
 */
const props = defineProps<{ atividades: readonly AtividadePortal[]; locacaoId: string }>()

const CHAVE_VISTAS = 'portal_atividades_vistas'
// A lista só cresce com o uso; este teto mantém o storage pequeno e descarta as mais antigas.
const MAX_VISTAS = 300

const aberto = ref(false)
const vistas = ref<Set<string>>(new Set())
/** Fotografia do que era novo no momento de abrir: marcar como vista na hora apagaria o destaque que a folha acabou de mostrar. */
const novasAoAbrir = ref<Set<string>>(new Set())

const idDe = (a: AtividadePortal) => `${props.locacaoId}|${a.quando}|${a.acao}`
const naoVistas = computed(() => props.atividades.filter((a) => !vistas.value.has(idDe(a))))

onMounted(() => {
  try {
    const bruto = localStorage.getItem(CHAVE_VISTAS)
    const lista = bruto ? JSON.parse(bruto) : []
    if (Array.isArray(lista)) vistas.value = new Set(lista.filter((x): x is string => typeof x === 'string'))
  } catch {
    // Storage bloqueado ou JSON corrompido: começa sem nada visto.
  }
})

function guardar() {
  try {
    localStorage.setItem(CHAVE_VISTAS, JSON.stringify([...vistas.value].slice(-MAX_VISTAS)))
  } catch {
    // Sem storage, a marcação vale só até recarregar.
  }
}

/** Lida uma vez ao abrir: a folha mostra o que a pessoa vê naquele momento, e um relógio só a faria piscar. */
const agora = ref(new Date())
// Tamanho da fotografia, não de `naoVistas`: ao abrir, tudo vira visto e `naoVistas` cairia a 0 na hora.
const frase = computed(() => fraseDasNovas(novasAoAbrir.value.size))

// Uma conta por item: a data era calculada duas vezes no template (texto e datetime). O `id` não serve de
// `:key` sozinho: duas ações iguais no mesmo minuto têm o mesmo id (contam como uma para «vista», de propósito),
// e chave repetida faz o Vue reaproveitar o `<li>` errado; por isso a chave leva também a posição.
const itens = computed(() =>
  props.atividades.map((a) => ({ id: idDe(a), acao: acaoDoSino(a.acao), quando: quandoDoSino(a.quando, agora.value) })),
)

/**
 * O layout monta o sino com `v-if="detalhe"`: ao trocar de locação (voltar do navegador mudando `?l=`) o
 * componente desmonta com o `<dialog>` aberto e o foco cairia no `body`. Um `watch` em `locacaoId` não basta,
 * porque o `v-if` desmonta antes de a prop mudar. O botão de troca de contrato do cabeçalho não desmonta.
 *
 * O foco vai no `nextTick`, não aqui: neste ponto o `<dialog>` ainda está aberto por `showModal()` e deixa o
 * resto da página inerte, e `focus()` num elemento inerte não faz nada (conferido no navegador: o foco ia
 * para o `body` mesmo com a chamada). Depois do patch o dialog já saiu do DOM e a página volta a aceitar foco.
 */
onBeforeUnmount(() => {
  if (!aberto.value || typeof document === 'undefined') return
  const foco = document.activeElement
  if (foco instanceof HTMLElement && foco.closest('dialog.gestao-folha')) {
    void nextTick(() => document.querySelector<HTMLElement>('[data-testid="trocar-contrato"]')?.focus())
  }
})

function abrir() {
  aberto.value = true
  agora.value = new Date()
  novasAoAbrir.value = new Set(naoVistas.value.map(idDe))
  if (!naoVistas.value.length) return
  const proximo = new Set(vistas.value)
  for (const a of props.atividades) proximo.add(idDe(a))
  vistas.value = proximo
  guardar()
}
</script>

<template>
  <div class="sino">
    <button
      type="button"
      class="sino-btn"
      :aria-label="rotuloDoSino(naoVistas.length)"
      :aria-expanded="aberto"
      aria-haspopup="dialog"
      data-testid="sino"
      @click="abrir"
    >
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7Zm4 10a2 2 0 0 0 4 0" /></svg>
      <span v-if="naoVistas.length" class="sino-ponto" aria-hidden="true">{{ naoVistas.length > 9 ? '9+' : naoVistas.length }}</span>
    </button>

    <GestaoFolha :aberta="aberto" titulo="Atividades recentes" @fechar="aberto = false">
      <p v-if="frase" class="sino-frase">{{ frase }}</p>
      <ul v-if="atividades.length" class="sino-lista" tabindex="0" aria-label="Atividades">
        <li v-for="(a, i) in itens" :key="`${i}|${a.id}`">
          <span class="sino-acao">
            {{ a.acao }}
            <span v-if="novasAoAbrir.has(a.id)" class="sino-nova">Nova</span>
          </span>
          <small><time :datetime="a.quando.datetime ?? undefined">{{ a.quando.texto }}</time></small>
        </li>
      </ul>
      <p v-else class="sino-vazio">Nada de novo por aqui.</p>
      <template #acoes>
        <button type="button" class="sino-fechar" @click="aberto = false">Fechar</button>
      </template>
    </GestaoFolha>
  </div>
</template>

<style scoped>
.sino {
  position: relative;
}
.sino-btn {
  position: relative;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  cursor: pointer;
}
.sino-btn:hover {
  background: var(--brand-ghost);
}
.sino-btn:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.sino-ponto {
  /* Deslocamento calculado para que «9+» a 200% cubra no máximo um quinto do ícone: mais para dentro
     cobre o sino, e para fora o selo sai do cabeçalho. */
  position: absolute;
  top: -.6em;
  right: -.6em;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  min-width: 1.6em;
  height: 1.6em;
  line-height: 1.6em;
  padding: 0 .3em;
  border-radius: 999px;
  /* Vermelho fixo, o ponto dos outros quadros. `var(--danger)` ficou de fora: no tema escuro do gestão é
     claro (#fecaca) e daria texto branco sem contraste. O amarelo é só do botão principal da barra. */
  background: #b91c1c;
  color: #fff;
  font-size: clamp(11px, .75em, 16px);
  font-weight: 800;
  box-shadow: 0 0 0 2px var(--paper);
}
.sino-frase {
  margin: 0 0 8px;
  color: var(--ink-soft);
  font-size: var(--fs-ui);
}
.sino-lista {
  margin: 0;
  padding: 0;
  list-style: none;
  /* A lista é a área que rola, e não o corpo do GestaoFolha: sem nada focável dentro de uma região rolável, o
     Safari não rola com o teclado e quem não usa mouse nunca chega às atividades antigas. O GestaoFolha é
     compartilhado com o /gestao, então a rolagem vem para cá em vez de mexer nele. O teto fica abaixo do
     máximo da folha (90dvh menos título e «Fechar»), para o corpo dela não rolar também. */
  max-height: min(40dvh, 28rem);
  overflow-y: auto;
}
.sino-lista:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.sino-lista li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 8px;
  border-radius: 10px;
  font-size: var(--fs-ui);
}
.sino-lista li + li {
  border-top: 1px solid var(--line);
}
.sino-nova {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 7px;
  border-radius: 6px;
  /* Tinta sobre papel, invertidos no tema escuro; antes a novidade dependia só do fundo do item. */
  background: var(--ink);
  color: var(--paper);
  font-size: 12px;
  font-weight: 700;
}
.sino-fechar {
  width: 100%;
  min-height: 48px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.sino-fechar:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.sino-lista small {
  color: var(--ink-soft);
}
.sino-vazio {
  margin: 0;
  padding: 8px 0 0;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
</style>
