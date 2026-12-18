<script setup lang="ts">
import { semAcento } from '../../domain/imoveis'
import { itensDoMenu, PERFIS } from '../../domain/permissions'

const route = useRoute()
const tenant = useTenant()
const { sessao, sair } = useGestaoSessao()
const store = useGestaoStore()
const toast = useToast()
const versaoApp = useRuntimeConfig().public.versaoApp

await store.carregar(false, ['base'])

// Vistorias só entra no menu com a flag ligada: a permissão existe na matriz de todo tenant, mas o módulo
// sai para um cliente por vez. Sem a flag a tela diria «não está ativo», um item de menu que leva a um aviso.
// Começa desligado (sem piscar o item) e liga depois da consulta, que no mock responde na hora.
const vistoriasLigadas = ref(false)
// Classificados segue o mesmo desenho: começa desligado e liga depois da consulta ao servidor.
const classificadosLigados = ref(false)
const atualizacao = usePwaUpdate()
onMounted(async () => {
  vistoriasLigadas.value = await store.vistoriasLigadas()
  classificadosLigados.value = await store.classificadosLigados()
  // O app instalável do vistoriador vai junto com o módulo (ver `sincronizarPwaGestao`).
  await sincronizarPwaGestao(store.vistoriasFlag(), tenant.value?.name ?? null, atualizacao)
})

const itens = computed(() =>
  sessao.value
    ? itensDoMenu(store.matriz.value, sessao.value.perfil, { vistorias: vistoriasLigadas.value, classificados: classificadosLigados.value })
    : [],
)

// '/gestao' (dashboard) só fica ativo exato; as demais por prefixo.
const ativo = (rota: string) => (rota === '/gestao' ? route.path === '/gestao' : route.path.startsWith(rota))

async function trocarPerfil() {
  await sair()
  await navigateTo('/gestao/login')
}

async function restaurarDados() {
  await store.restaurar()
  toast.success('Dados de exemplo restaurados.')
}

// Grupos do menu. Item sem grupo conhecido cai em Administração, para uma
// chave nova nunca sumir do menu.
const GRUPOS: { nome: string; chaves: string[] }[] = [
  { nome: 'Operação', chaves: ['dashboard', 'imoveis', 'vendas', 'locacao', 'vistorias'] },
  { nome: 'Financeiro', chaves: ['financeiro', 'consulta'] },
  { nome: 'Classificados', chaves: ['classificados', 'classificadosFila', 'classificadosDenuncias', 'classificadosCadastrar'] },
]
// Fixos no rodapé, junto da conta: Configurações é o que se abre de vez em quando, não no dia a dia, e
// no rodapé não empurra as telas de trabalho para baixo. Continua sujeito à mesma permissão de antes.
const RODAPE = ['config']
const grupos = computed(() => {
  const usados = new Set([...GRUPOS.flatMap((g) => g.chaves), ...RODAPE])
  const lista = GRUPOS.map((g) => ({ nome: g.nome, itens: itens.value.filter((m) => g.chaves.includes(m.chave)) }))
  lista.push({ nome: 'Administração', itens: itens.value.filter((m) => !usados.has(m.chave)) })
  return lista.filter((g) => g.itens.length)
})
const fixos = computed(() => itens.value.filter((m) => RODAPE.includes(m.chave)))

// Ícones de linha (24x24, traço); um caminho por item.
const ICONES: Record<string, string> = {
  dashboard: 'M3 13h8V3H3v10Zm10 8h8V11h-8v10ZM3 21h8v-6H3v6Zm10-12h8V3h-8v6Z',
  imoveis: 'M3 11 12 3l9 8M5 10v10h14V10M10 20v-5h4v5',
  vendas: 'M6 3h9l3 3v15H6V3Zm3 7h6M9 14h6M9 18h4',
  locacao: 'M15 7a4 4 0 1 1-3.9 5L3 20v-3l2-1v-2h2l1-1 3.1-.1A4 4 0 0 1 15 7Z',
  vistorias: 'M9 4h6v3H9V4ZM7 5H5v16h14V5h-2M8 12l2 2 4-4M8 17h8',
  financeiro: 'M4 20V10m6 10V4m6 16v-7m4 7H2',
  consulta: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4-4',
  arquivados: 'M4 5h16v4H4V5Zm1 4v11h14V9M10 13h4',
  auditoria: 'M12 7v5l3 2M3 12a9 9 0 1 0 3-6.7L3 8m0-4v4h4',
  usuarios: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9a6 6 0 0 1 12 0M17 11a3 3 0 1 0 0-6m2 8a5 5 0 0 1 3 5',
  config: 'M4 7h10m4 0h2M4 17h2m4 0h10M16 4v6M8 14v6',
  // Painel: linha de tendência sobre eixos. Fila: caixa de entrada. Denúncias: bandeira. Cadastrar: pessoa com «+».
  classificados: 'M3 3v18h18M7 15l4-4 3 3 5-6',
  classificadosFila: 'M3 13l3-8h12l3 8M3 13v6h18v-6M3 13h5a4 4 0 0 0 8 0h5',
  classificadosDenuncias: 'M5 21V4m0 0h11l-2 4 2 4H5',
  classificadosCadastrar: 'M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 10a7 7 0 0 1 14 0M19 8v6m-3-3h6',
}

// Menu da conta e paleta de navegação (Ctrl/Cmd+K). Fecham com Esc ou clique fora. O menu da conta
// abre do cabeçalho no celular e do rodapé do menu lateral no desktop; guardar DE ONDE abriu é o que
// impede os dois de abrirem juntos quando a tela muda de largura com ele aberto.
const menuAberto = ref<'' | 'topo' | 'rodape'>('')
const drawer = ref(false)

// Menu recolhido (só ícones), no desktop. No celular o menu é a gaveta de sempre: as classes que
// recolhem levam `md:`, então a gaveta ignora a escolha mesmo com ela gravada.
const { recolhido, alternar: alternarMenu } = useGestaoMenuRecolhido()
// Dica com o nome do item no menu recolhido. Fica FORA do <nav>, em `fixed`: a lista rola
// (overflow), e uma dica absoluta dentro dela seria cortada na borda do menu, que é justamente onde
// ela aparece. Alternativa descartada: `title` — só surge com o mouse parado, nunca no foco do teclado.
const dica = ref<{ texto: string; top: number; left: number } | null>(null)
function mostrarDica(e: Event, texto: string) {
  if (!recolhido.value || !window.matchMedia('(min-width: 768px)').matches) return
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  dica.value = { texto, top: r.top + r.height / 2, left: r.right + 8 }
}
function recolherOuExpandir() {
  dica.value = null
  menuAberto.value = ''
  alternarMenu()
}

watch(() => route.path, () => {
  drawer.value = false
  dica.value = null
})
const buscaAberta = ref(false)
const termo = ref('')
const campoBusca = ref<HTMLInputElement | null>(null)
// Telas (sempre) + contratos e imóveis (a partir da 1ª letra): por id, imóvel e nomes das partes.
// Só procura no que já está carregado; abrir a busca pede as fatias que faltam (ver `abrirBusca`).
const POR_GRUPO = 5
const resultados = computed(() => {
  const t = termo.value.trim().toLowerCase()
  const telas = itens.value.filter((m) => !t || m.rotulo.toLowerCase().includes(t)).map((m) => ({ ...m, grupo: '' }))
  if (!t) return telas
  const q = semAcento(t)
  const casa = (...campos: (string | null | undefined)[]) => semAcento(campos.filter(Boolean).join(' ')).includes(q)
  const vendas = store.processos.value
    .filter((p) => casa(p.id, p.imovel, p.vendedor.nome, p.comprador.nome))
    .slice(0, POR_GRUPO)
    .map((p) => ({ chave: `v-${p.id}`, rotulo: `${p.id} · ${p.imovel}`, rota: `/gestao/vendas/${p.id}`, grupo: 'Vendas' }))
  const locs = store.locacoes.value
    .filter((l) => casa(l.id, l.imovel, l.locador.nome, l.locatario.nome))
    .slice(0, POR_GRUPO)
    .map((l) => ({ chave: `l-${l.id}`, rotulo: `${l.id} · ${l.imovel}`, rota: `/gestao/locacao/${l.id}`, grupo: 'Locações' }))
  const imoveis = store.imoveis.value
    .filter((i) => casa(i.title, i.location, i.neighborhood, i.ownerName))
    .slice(0, POR_GRUPO)
    .map((i) => ({ chave: `i-${i.id}`, rotulo: i.title, rota: `/gestao/imoveis/${i.id}`, grupo: 'Imóveis' }))
  return [...telas, ...vendas, ...locs, ...imoveis]
})
async function abrirBusca() {
  menuAberto.value = ''
  drawer.value = false
  buscaAberta.value = true
  termo.value = ''
  void store.carregar(false, ['vendas', 'locacoes', 'imoveis'])
  await nextTick()
  campoBusca.value?.focus()
}
async function ir(rota: string) {
  buscaAberta.value = false
  await navigateTo(rota)
}
function teclas(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    void abrirBusca()
  } else if (e.key === 'Escape') {
    menuAberto.value = ''
    buscaAberta.value = false
    drawer.value = false
    dica.value = null
  }
}
onMounted(() => document.addEventListener('keydown', teclas))
onBeforeUnmount(() => document.removeEventListener('keydown', teclas))
</script>

<template>
  <div class="gestao-tema flex min-h-dvh flex-col md:h-dvh md:overflow-hidden bg-[var(--surface)] text-[length:var(--fs-ui)] text-[var(--ink)]">
    <a
      href="#gestao-conteudo"
      class="absolute -left-[999px] top-2 z-50 rounded-lg bg-[var(--paper)] px-3 py-2 focus:left-2"
    >
      Ir para o conteúdo
    </a>

    <header
      class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--paper)] px-4 py-2.5"
    >
      <div class="flex items-center gap-2.5 font-bold">
        <button
          v-if="sessao"
          type="button"
          class="[display:grid] size-11 cursor-pointer place-items-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] md:hidden"
          aria-label="Abrir menu"
          :aria-expanded="drawer"
          aria-controls="gestao-menu"
          data-testid="menu-drawer"
          @click="drawer = true"
        >
          <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
        <span
          class="[display:grid] size-8 place-items-center rounded-lg bg-[var(--brand)] font-bold text-[var(--on-brand)]"
          aria-hidden="true"
        >
          {{ (tenant?.name || 'G').slice(0, 1) }}
        </span>
        <span>{{ tenant?.name || 'Gestão' }}</span>
        <span
          v-if="!store.http"
          class="rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-0.5 text-[length:var(--fs-caption)] font-bold text-[var(--ink-soft)]"
        >
          Demonstração
        </span>
      </div>
      <div v-if="sessao" class="flex items-center gap-2">
        <button
          type="button"
          class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[var(--ink-soft)] hover:bg-[var(--brand-ghost)]"
          data-testid="busca-global"
          aria-label="Ir para…"
          @click="abrirBusca"
        >
          <svg class="size-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4-4" /></svg>
          <span class="hidden sm:inline">Ir para…</span>
          <kbd class="hidden rounded border border-[var(--line-2)] px-1.5 text-[length:var(--fs-caption)] sm:inline">Ctrl K</kbd>
        </button>
        <!-- No desktop a conta mora no rodapé do menu lateral; aqui fica só para o celular, onde o menu é gaveta. -->
        <div class="relative md:hidden">
          <button
            type="button"
            class="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full border border-[var(--line)] bg-[var(--paper)] py-1 pr-3 pl-1 outline-none hover:bg-[var(--brand-ghost)] focus-visible:ring-2 focus-visible:ring-[var(--line-2)]"
            aria-haspopup="menu"
            :aria-expanded="menuAberto === 'topo'"
            data-testid="menu-avatar"
            @click="menuAberto = menuAberto === 'topo' ? '' : 'topo'"
          >
            <span class="[display:grid] size-9 place-items-center rounded-full bg-[var(--brand)] font-bold text-[var(--on-brand)]" aria-hidden="true">
              {{ sessao.nome.slice(0, 1) }}
            </span>
            <span class="hidden flex-col text-left leading-tight sm:flex">
              <strong>{{ sessao.nome }}</strong>
              <small class="text-[var(--ink-soft)]">{{ PERFIS[sessao.perfil].nome }}</small>
            </span>
          </button>
          <GestaoMenuConta v-if="menuAberto === 'topo'" class="right-0 mt-2" @fechar="menuAberto = ''" @restaurar="restaurarDados" @sair="trocarPerfil" />
        </div>
      </div>
    </header>

    <div class="flex min-h-0 flex-1 flex-col md:flex-row">
      <nav
        v-if="sessao"
        id="gestao-menu"
        class="flex-none flex-col gap-1 border-[var(--line)] bg-[var(--paper)] p-3 md:static md:z-auto md:flex md:border-r md:shadow-none md:transition-[width] md:duration-150 motion-reduce:transition-none"
        :class="[
          drawer ? 'fixed inset-y-0 left-0 z-50 flex w-72 shadow-[0_0_40px_rgba(20,22,26,0.3)]' : 'hidden',
          recolhido ? 'md:w-[4.5rem] md:px-2' : 'md:w-58',
        ]"
        aria-label="Seções do painel"
      >
        <div class="flex flex-none items-center" :class="recolhido ? 'md:justify-center' : 'md:justify-end'">
          <button type="button" class="mb-1 ml-auto min-h-11 cursor-pointer rounded-[10px] border-0 bg-transparent px-3 font-bold text-[var(--ink-soft)] md:hidden" @click="drawer = false">Fechar</button>
          <button
            type="button"
            class="hidden size-10 cursor-pointer place-items-center rounded-[10px] border-0 bg-transparent text-[var(--ink-soft)] hover:bg-[var(--surface)] hover:text-[var(--ink)] md:[display:grid]"
            :aria-label="recolhido ? 'Expandir menu' : 'Recolher menu'"
            :aria-expanded="!recolhido"
            data-testid="menu-recolher"
            @click="recolherOuExpandir"
            @mouseenter="mostrarDica($event, 'Expandir menu')"
            @mouseleave="dica = null"
            @focus="mostrarDica($event, 'Expandir menu')"
            @blur="dica = null"
          >
            <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2.5" />
              <path d="M9.5 4v16" />
            </svg>
          </button>
        </div>

        <div class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto" @scroll="dica = null">
          <div v-for="(g, i) in grupos" :key="g.nome" class="flex flex-none flex-col gap-1">
            <p
              class="m-0 px-3 pb-1 pt-3 text-[length:var(--fs-caption)] font-semibold uppercase tracking-wide text-[var(--ink-soft)]"
              :class="recolhido && 'md:hidden'"
            >
              {{ g.nome }}
            </p>
            <hr v-if="recolhido && i > 0" class="mx-2 my-2 hidden border-0 border-t border-[var(--line)] md:block" />
            <NuxtLink
              v-for="m in g.itens"
              :key="m.chave"
              :to="m.rota"
              class="flex min-h-11 items-center gap-2.5 whitespace-nowrap rounded-[10px] px-3 font-semibold no-underline hover:bg-[var(--surface)]"
              :class="[
                ativo(m.rota)
                  ? 'bg-[var(--surface)] font-bold text-[var(--brand)] shadow-[inset_3px_0_0_var(--brand)]'
                  : 'text-[var(--ink-soft)]',
                recolhido && 'md:justify-center md:px-0',
              ]"
              :aria-current="ativo(m.rota) ? 'page' : undefined"
              :aria-label="recolhido ? m.rotulo : undefined"
              @mouseenter="mostrarDica($event, m.rotulo)"
              @mouseleave="dica = null"
              @focus="mostrarDica($event, m.rotulo)"
              @blur="dica = null"
            >
              <svg
                class="size-[18px] flex-none"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path :d="ICONES[m.chave]" />
              </svg>
              <span :class="recolhido && 'md:sr-only'">{{ m.rotulo }}</span>
            </NuxtLink>
          </div>
        </div>

        <!-- Rodapé: itens fixos e, por último, a conta com a versão do build (ver shared/versao-build.ts). -->
        <div class="relative flex flex-none flex-col gap-1 border-t border-[var(--line)] pt-2" data-testid="menu-rodape">
          <NuxtLink
            v-for="m in fixos"
            :key="m.chave"
            :to="m.rota"
            class="flex min-h-11 items-center gap-2.5 whitespace-nowrap rounded-[10px] px-3 font-semibold no-underline hover:bg-[var(--surface)]"
            :class="[
              ativo(m.rota)
                ? 'bg-[var(--surface)] font-bold text-[var(--brand)] shadow-[inset_3px_0_0_var(--brand)]'
                : 'text-[var(--ink-soft)]',
              recolhido && 'md:justify-center md:px-0',
            ]"
            :aria-current="ativo(m.rota) ? 'page' : undefined"
            :aria-label="recolhido ? m.rotulo : undefined"
            @mouseenter="mostrarDica($event, m.rotulo)"
            @mouseleave="dica = null"
            @focus="mostrarDica($event, m.rotulo)"
            @blur="dica = null"
          >
            <svg class="size-[18px] flex-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path :d="ICONES[m.chave]" />
            </svg>
            <span :class="recolhido && 'md:sr-only'">{{ m.rotulo }}</span>
          </NuxtLink>

          <div class="flex items-center gap-1">
            <button
              type="button"
              class="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[10px] border-0 bg-transparent px-1.5 text-left hover:bg-[var(--surface)]"
              :class="recolhido && 'md:justify-center md:px-0'"
              aria-haspopup="menu"
              :aria-expanded="menuAberto === 'rodape'"
              :aria-label="recolhido ? `Conta de ${sessao.nome}` : undefined"
              data-testid="menu-conta"
              @click="menuAberto = menuAberto === 'rodape' ? '' : 'rodape'; dica = null"
              @mouseenter="mostrarDica($event, sessao.nome)"
              @mouseleave="dica = null"
              @focus="mostrarDica($event, sessao.nome)"
              @blur="dica = null"
            >
              <span class="[display:grid] size-8 flex-none place-items-center rounded-full bg-[var(--brand)] font-bold text-[var(--on-brand)]" aria-hidden="true">
                {{ sessao.nome.slice(0, 1) }}
              </span>
              <span class="flex min-w-0 flex-col leading-tight" :class="recolhido && 'md:hidden'">
                <strong class="truncate text-[var(--ink)]">{{ sessao.nome }}</strong>
                <small class="truncate text-[length:var(--fs-caption)] tabular-nums text-[var(--ink-soft)]" data-testid="versao-app">{{ versaoApp }}</small>
              </span>
            </button>
            <button
              type="button"
              class="[display:grid] size-10 flex-none cursor-pointer place-items-center rounded-[10px] border-0 bg-transparent text-[var(--ink-soft)] hover:bg-[var(--danger-ghost)] hover:text-[var(--danger)]"
              :class="recolhido && 'md:hidden'"
              :aria-label="store.http ? 'Sair' : 'Trocar perfil'"
              :title="store.http ? 'Sair' : 'Trocar perfil'"
              data-testid="sair-rodape"
              @click="trocarPerfil"
            >
              <svg class="size-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l4-4-4-4M14 12H4" />
              </svg>
            </button>
          </div>
          <GestaoMenuConta v-if="menuAberto === 'rodape'" class="bottom-full left-0 mb-2" @fechar="menuAberto = ''" @restaurar="restaurarDados" @sair="trocarPerfil" />
        </div>
      </nav>
      <!-- z-[35]: acima do aviso de versão nova (`sticky z-30` no <main>), que senão ficava clicável com o menu
           aberto; abaixo do menu (z-40). Aberto do cabeçalho, some no desktop junto com o avatar, para não
           sobrar uma camada invisível engolindo o próximo clique quando a tela alarga com ele aberto. -->
      <div v-if="menuAberto" class="fixed inset-0 z-[35]" :class="menuAberto === 'topo' && 'md:hidden'" aria-hidden="true" @click="menuAberto = ''" />
      <div
        v-if="dica"
        role="tooltip"
        class="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-lg bg-[var(--ink)] px-2.5 py-1.5 text-[length:var(--fs-caption)] font-semibold text-[var(--paper)] shadow-[0_4px_12px_rgba(20,22,26,0.2)]"
        :style="{ top: `${dica.top}px`, left: `${dica.left}px` }"
        data-testid="menu-dica"
      >
        {{ dica.texto }}
      </div>

      <div v-if="drawer" class="fixed inset-0 z-40 bg-black/40 md:hidden" aria-hidden="true" @click="drawer = false" />

      <!-- `relative`: o `sr-only` (absolute) sem ancestral posicionado ia parar no documento, na altura em que
           nasceu dentro deste rolador, e esticava a página por baixo do `h-dvh`. Na tela de permissões o
           `<caption class="sr-only">` da matriz fazia o fim da rolagem mostrar uma faixa branca. -->
      <main id="gestao-conteudo" class="relative min-w-0 flex-1 p-3 outline-none md:overflow-y-auto md:p-5" tabindex="-1">
        <!-- Avisa, não troca: no campo a troca no meio de um laudo recarregaria a tela que está sendo preenchida. -->
        <div
          v-if="atualizacao.temAtualizacao.value"
          role="status"
          class="sticky top-0 z-30 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--line-2)] bg-[var(--brand-ghost)] px-3 py-2"
          data-testid="gestao-versao-nova"
        >
          <span><strong>Nova versão disponível.</strong> Atualize quando terminar o que está fazendo.</span>
          <button
            type="button"
            class="inline-flex min-h-11 cursor-pointer items-center rounded-[10px] bg-[var(--brand)] px-4 font-bold text-white"
            @click="atualizacao.aplicarAtualizacao()"
          >
            Atualizar agora
          </button>
        </div>
        <p
          v-if="store.erroCarga.value"
          role="alert"
          class="m-0 mb-3 rounded-[10px] border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-semibold text-[var(--danger)]"
          data-testid="erro-carga"
        >
          {{ store.erroCarga.value }}
          <button type="button" class="ml-2 cursor-pointer font-bold underline" @click="store.carregar(true)">Tentar de novo</button>
        </p>
        <div class="mx-auto w-full max-w-6xl"><slot /></div>
      </main>
    </div>

    <div v-if="buscaAberta" class="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[15vh]" @click.self="buscaAberta = false">
      <div role="dialog" aria-modal="true" aria-label="Ir para uma tela" class="w-full max-w-md overflow-hidden rounded-xl bg-[var(--paper)] shadow-[0_20px_48px_rgba(20,22,26,0.25)]">
        <input
          ref="campoBusca"
          v-model="termo"
          type="search"
          placeholder="Telas, contratos (V-/L-), imóveis ou nomes…"
          class="min-h-12 w-full border-0 border-b border-[var(--line)] px-4 text-[length:var(--fs-body)] outline-none"
          data-testid="busca-global-campo"
          @keydown.enter="resultados[0] && ir(resultados[0].rota)"
        />
        <ul class="m-0 max-h-72 list-none overflow-y-auto p-2">
          <li v-for="m in resultados" :key="m.chave">
            <button type="button" class="min-h-11 w-full cursor-pointer rounded-lg border-0 bg-transparent px-3 text-left font-semibold hover:bg-[var(--brand-ghost)]" @click="ir(m.rota)">
              <small v-if="m.grupo" class="mr-2 font-bold text-[var(--ink-soft)]">{{ m.grupo }}</small>{{ m.rotulo }}
            </button>
          </li>
          <li v-if="!resultados.length" class="px-3 py-3 text-[var(--ink-soft)]">Nada encontrado.</li>
        </ul>
      </div>
    </div>

    <AdminToasts />
    <AdminConfirmDialog />
  </div>
</template>
