<script setup lang="ts">
import type { AtividadePortal } from '~~/shared/models/portal-gestao'

/**
 * Sino de atividades: o histórico da locação, no recorte do papel (o servidor já filtrou; esta tela só
 * mostra).
 *
 * «Vista» guardada no `localStorage` (`portal_atividades_vistas`), e não no servidor: é uma conveniência
 * deste aparelho, e gravar a leitura no banco pediria tabela, endpoint e política de privacidade para
 * decidir se o ponto vermelho aparece. O custo é o ponto voltar a aparecer em outro aparelho, aceito.
 * Todo acesso ao storage vai em `try/catch`: bloqueado, o sino só mostra tudo como novo.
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
/** Fotografia do que era novo no momento de abrir: marcar como vista na hora apagaria o destaque que o painel acabou de mostrar. */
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

function alternar() {
  aberto.value = !aberto.value
  if (!aberto.value) return
  novasAoAbrir.value = new Set(naoVistas.value.map(idDe))
  if (!naoVistas.value.length) return
  const proximo = new Set(vistas.value)
  for (const a of props.atividades) proximo.add(idDe(a))
  vistas.value = proximo
  guardar()
}

const raiz = ref<HTMLElement | null>(null)
function foraOuEsc(e: Event) {
  if (!aberto.value) return
  if (e instanceof KeyboardEvent) {
    if (e.key === 'Escape') aberto.value = false
  } else if (raiz.value && !raiz.value.contains(e.target as Node)) {
    aberto.value = false
  }
}
onMounted(() => {
  document.addEventListener('click', foraOuEsc)
  document.addEventListener('keydown', foraOuEsc)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', foraOuEsc)
  document.removeEventListener('keydown', foraOuEsc)
})
</script>

<template>
  <div ref="raiz" class="sino">
    <button
      type="button"
      class="sino-btn"
      :aria-label="naoVistas.length ? `Atividades recentes, ${naoVistas.length} nova(s)` : 'Atividades recentes'"
      :aria-expanded="aberto"
      aria-haspopup="true"
      data-testid="sino"
      @click="alternar"
    >
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7Zm4 10a2 2 0 0 0 4 0" /></svg>
      <span v-if="naoVistas.length" class="sino-ponto" aria-hidden="true">{{ naoVistas.length > 9 ? '9+' : naoVistas.length }}</span>
    </button>

    <div v-if="aberto" class="sino-painel" role="region" aria-label="Atividades recentes">
      <p class="sino-tit">Atividades recentes</p>
      <ul v-if="atividades.length" class="sino-lista">
        <li v-for="a in atividades" :key="idDe(a)" :class="{ nova: novasAoAbrir.has(idDe(a)) }">
          <span class="sino-acao">{{ a.acao }}</span>
          <small>{{ a.quando }}</small>
        </li>
      </ul>
      <p v-else class="sino-vazio">Nada de novo por aqui.</p>
    </div>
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
  background: var(--gestao-amarelo);
  color: #17171a;
  font-size: clamp(11px, .75em, 16px);
  font-weight: 800;
  box-shadow: 0 0 0 2px var(--paper);
}
.sino-painel {
  position: absolute;
  right: 0;
  z-index: 40;
  width: min(360px, calc(100vw - 32px));
  max-height: 70dvh;
  margin-top: 8px;
  overflow-y: auto;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  box-shadow: 0 8px 24px rgba(20, 22, 26, 0.16);
}
.sino-tit {
  margin: 0;
  padding: 14px 16px 8px;
  font-weight: 700;
}
.sino-lista {
  margin: 0;
  padding: 0 8px 8px;
  list-style: none;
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
.sino-lista li.nova {
  background: var(--brand-ghost);
}
.sino-lista small {
  color: var(--ink-soft);
}
.sino-vazio {
  margin: 0;
  padding: 8px 16px 18px;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
@media (max-width: 639px) {
  /* O botão fica perto da borda direita; ancorado nele, o painel sairia da tela. Preso ao cabeçalho. */
  .sino {
    position: static;
  }
  .sino-painel {
    right: 16px;
  }
}
</style>
