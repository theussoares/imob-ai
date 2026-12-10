<script setup lang="ts">
import type { CampoItem, ItemVistoria, LaudoVistoria } from '../../domain/types'
import type { LaudoVigente } from '../../domain/vistoria-laudo'
import {
  ambienteParaAbrir,
  AMBIENTES_PADRAO,
  colunasDoItem,
  novoAmbiente,
  numeracao,
  OPCOES_ESTADO,
  OPCOES_MATERIAL,
  OPCOES_PINTURA,
  progressoDoAmbiente,
  progressoDoLaudo,
  type OpcaoVistoria,
} from '../../domain/vistoria-modelo'
import { itemEhExcecao, itemPassa, proximoNaoAvaliado as proximoDoLaudo, type FiltroRevisao, type MidiaNaTela } from '../../domain/vistoria-tela'

/**
 * Laudo por ambientes e itens, com a numeração «1.1» derivada da posição (nunca guardada). Serve à revisão no
 * escritório e, na Fase 3, ao campo. Edita uma CÓPIA e emite o laudo inteiro: o servidor grava o laudo todo com
 * a versão lida, sem mescla por item, então a tela também pensa no laudo inteiro.
 *
 * Na saída, cada item que veio da entrada mostra o que a entrada dizia logo abaixo (`entrada`): é a comparação
 * que a gestão faz na devolução das chaves, e ter de abrir outra aba para isso é como erro passa.
 */
/*
 * Na revisão (`midias`, `url`, `filtros`, `mudaram`) cada item traz as próprias miniaturas, e o laudo pode ser
 * filtrado. As mídias chegam por item, já como `MidiaNaTela`: quem pede as URLs é a página, que sabe qual ambiente
 * está na tela. Pedir aqui, por item, seria uma busca por miniatura montada, inclusive as que ninguém rolou até ver.
 */
const props = defineProps<{
  modelValue: LaudoVistoria
  editavel: boolean
  entrada?: LaudoVigente
  contagemMidias?: Record<string, number>
  midias?: Record<string, MidiaNaTela[]>
  url?: (id: string) => string | null | undefined
  filtros?: ReadonlySet<FiltroRevisao>
  mudaram?: ReadonlySet<string>
}>()
const emit = defineEmits<{ 'update:modelValue': [laudo: LaudoVistoria]; 'abrir-midia': [midias: MidiaNaTela[], indice: number]; 'repetir-midia': [id: string] }>()

const novoId = () => globalThis.crypto.randomUUID()
const numeros = computed(() => numeracao(props.modelValue))

const itensDaEntrada = computed(() => {
  const m = new Map<string, ItemVistoria>()
  for (const a of props.entrada?.ambientes ?? []) for (const i of a.itens) m.set(i.id, i)
  return m
})

const OPCOES: Partial<Record<CampoItem, OpcaoVistoria[]>> = { material: OPCOES_MATERIAL, pintura: OPCOES_PINTURA, estado: OPCOES_ESTADO }
const ROTULO_CAMPO: Record<CampoItem, string> = { material: 'Material', pintura: 'Pintura', cor: 'Cor', estado: 'Estado', leitura: 'Leitura', quantidade: 'Quantidade' }
const rotuloOpcao = (c: CampoItem, v: unknown) => OPCOES[c]?.find((o) => o.valor === v)?.rotulo ?? (v === undefined || v === '' ? '—' : String(v))

/** O que a entrada dizia sobre o item, numa linha. */
function resumoEntrada(refId: string | undefined): string {
  const i = refId ? itensDaEntrada.value.get(refId) : undefined
  if (!i) return ''
  const partes = i.campos.map((c) => `${ROTULO_CAMPO[c].toLowerCase()} ${rotuloOpcao(c, i[c])}`)
  return [partes.join('; '), i.observacao].filter(Boolean).join('. ')
}

// Cópia de trabalho, não a prop: mutar a prop mudaria a «versão lida» na tela, e copiar a prop a cada mudança
// perde edição quando duas chegam no mesmo tick (a prop só volta atualizada no próximo render, e a segunda
// cópia sai sem a primeira; visto no navegador, campo de estado sumindo ao salvar). A cópia segue a prop
// quando ela muda de fora (laudo recarregado do servidor).
const clonar = (l: LaudoVistoria) => JSON.parse(JSON.stringify(l)) as LaudoVistoria
let trabalho = clonar(props.modelValue)
let emitido: LaudoVistoria | null = null
watch(
  () => props.modelValue,
  (l) => {
    if (l === emitido) return
    trabalho = clonar(l)
    // Laudo trocado de fora (recarregado do servidor, conflito resolvido): o item removido pode nem existir mais lá.
    removido.value = null
  },
)
function mudar(fn: (l: LaudoVistoria) => void) {
  // Qualquer edição é «a próxima ação» que encerra o Desfazer: desfazer depois dela reinseriria o item num laudo
  // que já mudou em volta dele.
  removido.value = null
  fn(trabalho)
  emitido = clonar(trabalho)
  emit('update:modelValue', emitido)
}

function definirCampo(ia: number, ii: number, c: CampoItem | 'observacao' | 'nome', valor: string) {
  // Nome vazio o servidor recusa (422) e derrubaria o laudo inteiro no salvar: mantém o anterior.
  if (c === 'nome' && !valor.trim()) return
  mudar((l) => {
    const item = l.ambientes[ia]!.itens[ii]! as unknown as Record<string, unknown>
    if (c === 'leitura' || c === 'quantidade') {
      const n = valor.trim() === '' ? undefined : Number(valor.replace(',', '.'))
      // Fora da faixa do servidor (leitura ≥ 0; quantidade inteira até 1000) o salvar do laudo inteiro daria 422.
      const valido = n !== undefined && Number.isFinite(n) && n >= 0 && (c === 'leitura' || (Number.isInteger(n) && n <= 1000))
      if (!valido) delete item[c]
      else item[c] = n
    } else if (valor === '' && c !== 'observacao' && c !== 'nome') delete item[c]
    else item[c] = valor
  })
}

// Ambientes recolhidos, com um só aberto: a lista padrão tem 272 campos e, toda aberta, dava uns 26.500 px de
// rolagem num celular de 375 px; o vistoriador perdia o lugar a cada foto. Abre o primeiro ambiente ainda
// incompleto, para continuar de onde parou. A escolha é feita UMA vez, quando o laudo chega: refazê-la a cada
// mudança fecharia o ambiente na cara de quem acabou de preencher o último item dele. A leitura não recolhe nada
// (ver o template); `abertos` só vale para o modo de edição.
const abertos = ref(new Set<string>())
let abriuInicial = false
watch(
  () => [props.modelValue, props.editavel] as const,
  ([l, editavel], antes) => {
    if (!l.ambientes.length) return
    const virouLeitura = !!antes?.[1] && !editavel
    if (abriuInicial && !virouLeitura) return
    abriuInicial = true
    const id = ambienteParaAbrir(l)
    abertos.value = new Set(editavel ? (id ? [id] : []) : l.ambientes.map((a) => a.id))
  },
  { immediate: true },
)
function alternar(id: string, aberto: boolean) {
  if (aberto === abertos.value.has(id)) return
  const s = new Set(abertos.value)
  if (aberto) s.add(id)
  else s.delete(id)
  abertos.value = s
}
const progresso = computed(() => new Map(props.modelValue.ambientes.map((a) => [a.id, progressoDoAmbiente(a)])))
const completo = (id: string) => {
  const p = progresso.value.get(id)
  return !!p && p.avaliados === p.total
}
// Barra geral no topo, como nos apps de vistoria de campo («8 de 10 cômodos · 80%»): com tudo recolhido, a
// contagem por ambiente diz onde falta, e só esta diz quanto falta.
const geral = computed(() => progressoDoLaudo(props.modelValue))

// O atalho só aparece com mais de 3 ambientes: com poucos, a lista recolhida já cabe na tela e o select é ruído.
async function pularPara(id: string) {
  if (!id) return
  alternar(id, true)
  await nextTick()
  document.getElementById(`laudo-ambiente-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
}

/**
 * Atalho da barra de baixo do campo («Próximo item não avaliado»): parte do último devolvido, para quem pulou um
 * item de propósito não voltar sempre a ele.
 */
let ultimoProximo: string | null = null
function proximoNaoAvaliado(): string | null {
  const p = proximoDoLaudo(props.modelValue, ultimoProximo)
  if (!p) return null
  ultimoProximo = p.itemId
  alternar(p.ambienteId, true)
  void nextTick(() => document.getElementById(`laudo-item-${p.itemId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
  return p.itemId
}
defineExpose({ abrirAmbiente: (id: string) => void pularPara(id), proximoNaoAvaliado })

// ---------------------------------------------------------------- leitura (revisão)

const SEM_FILTRO: ReadonlySet<FiltroRevisao> = new Set()
const NENHUM: ReadonlySet<string> = new Set()
const filtrando = computed(() => !props.editavel && !!props.filtros?.size)
const passa = (item: ItemVistoria) => !filtrando.value || itemPassa(item, props.filtros ?? SEM_FILTRO, props.mudaram ?? NENHUM)
// «+ 11 itens fora do filtro» abre o resto daquele ambiente só: o revisor que achou o chuveiro ruim quer ver o
// banheiro inteiro, não desligar o filtro e perder os outros ambientes. Filtro novo recomeça do zero.
const ambientesInteiros = ref(new Set<string>())
watch(
  () => props.filtros,
  () => (ambientesInteiros.value = new Set()),
)
const verAmbienteInteiro = (id: string) => (ambientesInteiros.value = new Set(ambientesInteiros.value).add(id))
const passamNo = (a: LaudoVistoria['ambientes'][number]) => a.itens.filter(passa).length
const itensNaTela = (a: LaudoVistoria['ambientes'][number]) => (filtrando.value && !ambientesInteiros.value.has(a.id) ? a.itens.filter(passa) : a.itens)
const ambientesNaTela = computed(() => (filtrando.value ? props.modelValue.ambientes.filter((a) => passamNo(a) > 0) : props.modelValue.ambientes))

const midiasDoItem = (id: string) => props.midias?.[id] ?? []
const midiasDoAmbiente = (a: LaudoVistoria['ambientes'][number]) => a.itens.flatMap((i) => midiasDoItem(i.id))
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`
function contagemDoAmbiente(a: LaudoVistoria['ambientes'][number]): string {
  const p = progresso.value.get(a.id)
  const itens = filtrando.value ? `${passamNo(a)} de ${a.itens.length} itens` : `${p?.avaliados ?? 0} de ${p?.total ?? 0} itens avaliados`
  const ms = midiasDoAmbiente(a)
  const fotos = ms.filter((m) => m.tipo === 'foto').length
  const videos = ms.length - fotos
  return [itens, fotos ? plural(fotos, 'foto', 'fotos') : '', videos ? plural(videos, 'vídeo', 'vídeos') : ''].filter(Boolean).join(' · ')
}

/** O item em leitura, nas colunas do laudo impresso: o que a gestão lê aqui é o que o inquilino recebe. */
function leitura(item: ItemVistoria) {
  const c = colunasDoItem({ ...item, origem: {} })
  const mede = item.campos.includes('estado')
  const estado = mede ? (item.estado ? rotuloOpcao('estado', item.estado) : 'Sem estado') : c.vistoriado ? null : 'não vistoriado'
  return { estado, descricao: c.descricao, observacao: c.observacao }
}

/** Ruim e Não funciona falam por si; o «!» de um «Bom» com observação precisa dizer por que está em destaque. */
function rotuloExcecao(item: ItemVistoria): string {
  const estado = leitura(item).estado
  if (item.estado === 'ruim' || item.estado === 'nao_funciona') return estado ?? ''
  return estado ? `${estado} · com observação` : 'Com observação'
}

/** «Ver fotos do ambiente»: confere também o que veio como «Bom», que é justamente o que não tem caixa de exceção. */
const grade = ref<string | null>(null)
const ambienteDaGrade = computed(() => props.modelValue.ambientes.find((a) => a.id === grade.value) ?? null)
const itemDaMidia = computed(() => {
  const m = new Map<string, ItemVistoria>()
  for (const i of ambienteDaGrade.value?.itens ?? []) for (const md of midiasDoItem(i.id)) m.set(md.id, i)
  return m
})
const descricaoDaGrade = computed(() => {
  const ms = ambienteDaGrade.value ? midiasDoAmbiente(ambienteDaGrade.value) : []
  const fotos = ms.filter((m) => m.tipo === 'foto').length
  const partes = [fotos ? plural(fotos, 'foto', 'fotos') : '', ms.length - fotos ? plural(ms.length - fotos, 'vídeo', 'vídeos') : ''].filter(Boolean)
  return `${partes.join(' · ')}, cada uma com o item. Toque para ampliar.`
})
const semFoto = computed(() => {
  const sem = (ambienteDaGrade.value?.itens ?? []).filter((i) => !midiasDoItem(i.id).length)
  if (!sem.length) return ''
  const primeiro = `${numeros.value.get(sem[0]!.id)} ${sem[0]!.nome}`
  return sem.length === 1 ? `Sem foto: ${primeiro}.` : `Sem foto: ${primeiro} e mais ${plural(sem.length - 1, 'item', 'itens')}.`
})

const novoNomeAmbiente = ref('')
function adicionarAmbiente() {
  const nome = novoNomeAmbiente.value.trim()
  if (!nome) return
  const novo = novoAmbiente(nome, novoId)
  mudar((l) => l.ambientes.push(novo))
  alternar(novo.id, true)
  novoNomeAmbiente.value = ''
}
const removerAmbiente = (ia: number) => mudar((l) => l.ambientes.splice(ia, 1))
const moverAmbiente = (ia: number, d: -1 | 1) =>
  mudar((l) => {
    const [a] = l.ambientes.splice(ia, 1)
    l.ambientes.splice(ia + d, 0, a!)
  })
const adicionarItem = (ia: number) =>
  mudar((l) => l.ambientes[ia]!.itens.push({ id: novoId(), nome: 'Item novo', campos: ['material', 'estado'], observacao: '' }))
/**
 * Remover não pede confirmação: no campo, um `confirm()` a cada item novo criado por engano é atrito, e o item
 * volta inteiro pelo Desfazer. O aviso fica até a próxima edição ou o ✕, sem tempo contado (WCAG 2.2.1): um toast
 * de 6 s some enquanto o vistoriador ainda está com a câmera na mão.
 */
const removido = ref<{ item: ItemVistoria; ambienteId: string; posicao: number; rotulo: string } | null>(null)
const desfazerEl = ref<HTMLButtonElement | null>(null)
function removerItem(ia: number, ii: number, ev?: Event) {
  fecharMenu(ev)
  const a = props.modelValue.ambientes[ia]!
  const item = a.itens[ii]!
  const rotulo = `${numeros.value.get(item.id) ?? ''} ${item.nome}`.trim()
  mudar((l) => l.ambientes[ia]!.itens.splice(ii, 1))
  removido.value = { item: JSON.parse(JSON.stringify(item)) as ItemVistoria, ambienteId: a.id, posicao: ii, rotulo }
  // O botão que removeu sumiu com o item; sem mover o foco, ele cairia no começo da página.
  void nextTick(() => desfazerEl.value?.focus())
}
function desfazerRemocao() {
  const r = removido.value
  if (!r) return
  mudar((l) => {
    const a = l.ambientes.find((x) => x.id === r.ambienteId)
    a?.itens.splice(Math.min(r.posicao, a.itens.length), 0, r.item)
  })
  void nextTick(() => document.getElementById(`laudo-item-${r.item.id}`)?.scrollIntoView({ block: 'center' }))
}

/** O «⋯» é um `<details>`: sem fechá-lo à mão, o menu ficaria aberto por cima da folha de renomear. */
const fecharMenu = (ev?: Event) => (ev?.target as HTMLElement | undefined)?.closest('details')?.removeAttribute('open')

/**
 * Renomear em folha, e não mais um campo «Nome do item» sempre aberto: o nome muda raramente, e o campo ocupava
 * uma linha inteira de cada item, logo acima do estado, que é o que se toca toda hora.
 */
const renomeando = ref<string | null>(null)
const nomeNovo = ref('')
function abrirRenomear(item: ItemVistoria, ev: Event) {
  fecharMenu(ev)
  nomeNovo.value = item.nome
  renomeando.value = item.id
}
function salvarNome() {
  const id = renomeando.value
  renomeando.value = null
  props.modelValue.ambientes.forEach((a, ia) => {
    const ii = a.itens.findIndex((i) => i.id === id)
    if (ii >= 0 && nomeNovo.value.trim() && nomeNovo.value.trim() !== a.itens[ii]!.nome) definirCampo(ia, ii, 'nome', nomeNovo.value.trim())
  })
}
/** `''` passa por `definirCampo`, que apaga o `estado`: o item volta a «sem estado», como se nunca marcado. */
const OPCOES_ESTADO_CAMPO: readonly { valor: string; rotulo: string }[] = [...OPCOES_ESTADO, { valor: '', rotulo: 'Não avaliado' }]
const outrosCampos = (item: ItemVistoria) => item.campos.filter((c) => c !== 'estado')

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)] disabled:opacity-70'
/** Estado em chips de radio: o ✓ marca a seleção além da cor (no sol a cor some), e o fundo escuro dá contraste. */
const chip =
  'flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-3 text-[15px] font-semibold text-[var(--ink)] has-[:checked]:border-[var(--ink)] has-[:checked]:bg-[var(--ink)] has-[:checked]:text-[var(--paper)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--ink)] has-[:disabled]:cursor-not-allowed'
/**
 * «Não avaliado» é a ausência de escolha, não uma escolha: com o fundo escuro e o ✓ dos outros chips, todo item
 * por avaliar parecia já respondido. Selecionado, ganha só um contorno grosso (o rádio nativo, `sr-only`, segue
 * marcando a seleção para o leitor de tela). Alternativa descartada: esconder o chip, que tira o único jeito de desfazer.
 */
const chipVazio =
  'flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-[var(--line-controle)] bg-[var(--paper)] px-3 text-[15px] font-semibold text-[var(--ink-soft)] has-[:checked]:border-solid has-[:checked]:border-2 has-[:checked]:border-[var(--ink)] has-[:checked]:text-[var(--ink)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--ink)] has-[:disabled]:cursor-not-allowed'
const itemMenu = 'flex min-h-11 w-full cursor-pointer items-center rounded-lg px-3 text-left font-semibold hover:bg-[var(--surface)]'
const btnPequeno =
  'inline-flex min-h-9 cursor-pointer items-center justify-center rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-label)] font-bold text-[var(--ink)] hover:bg-[var(--brand-ghost)] disabled:cursor-not-allowed disabled:opacity-50'
</script>

<template>
  <div class="[display:grid] gap-3" data-testid="laudo-editor">
    <div v-if="editavel && modelValue.ambientes.length" class="[display:grid] gap-1.5" data-testid="laudo-progresso-geral">
      <div class="flex items-baseline justify-between gap-2 text-[length:var(--fs-label)] font-bold">
        <span>{{ geral.ambientesCompletos }} de {{ geral.ambientes }} ambientes completos</span>
        <span class="tabular-nums" :class="geral.percentual === 100 ? 'text-[var(--ok)]' : 'text-[var(--ink-soft)]'">{{ geral.percentual }}% dos itens</span>
      </div>
      <div
        class="h-2 overflow-hidden rounded-full bg-[var(--line)]"
        role="progressbar"
        aria-label="Itens avaliados no laudo"
        :aria-valuenow="geral.percentual"
        aria-valuemin="0"
        aria-valuemax="100"
      >
        <div class="h-full rounded-full transition-[width]" :class="geral.percentual === 100 ? 'bg-[var(--ok)]' : 'bg-[var(--brand)]'" :style="{ width: `${geral.percentual}%` }" />
      </div>
    </div>

    <!-- Na revisão (com `filtros`) a navegação mora na barra de baixo, «Ir para ambiente»: dois seletores para a
         mesma coisa, um deles longe do polegar, é ruído. -->
    <label v-if="modelValue.ambientes.length > 3 && (editavel || !filtros)" class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
      Pular para o ambiente
      <select :class="campo" value="" data-testid="laudo-pular-ambiente" @change="pularPara(($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = ''">
        <option value="">Escolha…</option>
        <option v-for="a in modelValue.ambientes" :key="a.id" :value="a.id">
          {{ numeros.get(a.id) }} {{ a.nome }} ({{ progresso.get(a.id)?.avaliados }}/{{ progresso.get(a.id)?.total }})
        </option>
      </select>
    </label>

    <!-- Laudo travado sai como texto, no formato da impressão, e não como 272 campos desabilitados: campo cinza
         ainda parece campo, e quem abre a revisão tenta clicar antes de entender que não pode. Sem recolher: quem
         revisa percorre o laudo, e cada toque para abrir um ambiente é um a mais por vistoria. -->
    <template v-if="!editavel">
      <section
        v-for="a in ambientesNaTela"
        :id="`laudo-ambiente-${a.id}`"
        :key="a.id"
        class="scroll-mt-4 rounded-[14px] border border-[var(--line)] bg-[var(--paper)]"
        :aria-labelledby="`laudo-ambiente-t-${a.id}`"
        data-testid="laudo-ambiente"
      >
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
          <div class="[display:grid] min-w-0 flex-1">
            <h2 :id="`laudo-ambiente-t-${a.id}`" class="m-0 text-[length:var(--fs-title-sm)] font-bold">{{ numeros.get(a.id) }} · {{ a.nome }}</h2>
            <span class="text-[13px] text-[var(--ink-soft)] tabular-nums" data-testid="laudo-ambiente-progresso">{{ contagemDoAmbiente(a) }}</span>
          </div>
          <button
            v-if="midiasDoAmbiente(a).length"
            type="button"
            class="inline-flex min-h-11 cursor-pointer items-center px-1 text-[15px] font-semibold text-[var(--ink)] underline underline-offset-3"
            :aria-label="`Ver fotos do ambiente ${a.nome}`"
            data-testid="laudo-ver-fotos-ambiente"
            @click="grade = a.id"
          >
            Ver fotos do ambiente
          </button>
        </div>

        <p v-if="!a.itens.length" class="m-0 border-t border-[var(--line)] px-4 py-3 text-[var(--ink-soft)]">Nenhum item neste ambiente.</p>
        <ol v-else class="m-0 [display:grid] list-none gap-0 border-t border-[var(--line)] p-0" data-testid="laudo-leitura">
          <li
            v-for="item in itensNaTela(a)"
            :id="`laudo-item-${item.id}`"
            :key="item.id"
            class="scroll-mt-24"
            :class="itemEhExcecao(item) ? 'mx-2 my-1.5 rounded-[10px] border border-[var(--danger)] px-3 py-2' : 'border-b border-[var(--line)] px-4 py-2 last:border-b-0'"
            data-testid="laudo-item-leitura"
          >
            <div class="flex flex-wrap items-start gap-x-3 gap-y-1.5">
              <div class="[display:grid] min-w-0 flex-1 gap-0.5 leading-snug">
                <span class="flex flex-wrap items-baseline gap-x-2">
                  <span><span class="font-bold">{{ numeros.get(item.id) }}</span> {{ item.nome }}</span>
                  <span v-if="itemEhExcecao(item)" class="ml-auto inline-flex items-center gap-1 font-bold text-[var(--danger)]" data-testid="laudo-item-excecao">
                    <span class="[display:grid] size-6 place-items-center text-[14px]" aria-hidden="true">!</span>{{ rotuloExcecao(item) }}
                  </span>
                  <span v-else-if="leitura(item).estado" class="font-bold">{{ leitura(item).estado }}</span>
                  <span v-if="!itemEhExcecao(item) && leitura(item).descricao" class="text-[14px] text-[var(--ink-soft)]">{{ leitura(item).descricao }}</span>
                </span>
                <span v-if="itemEhExcecao(item) && (leitura(item).descricao || leitura(item).observacao)" class="text-[15px]">
                  {{ leitura(item).descricao }}<template v-if="leitura(item).descricao && leitura(item).observacao">. </template><template v-if="leitura(item).observacao">Obs.: {{ leitura(item).observacao }}</template>
                </span>
                <span v-if="item.refEntradaId && resumoEntrada(item.refEntradaId)" class="text-[14px] text-[var(--ink-soft)]" data-testid="laudo-na-entrada">
                  Na entrada: {{ resumoEntrada(item.refEntradaId) }}
                </span>
                <span v-if="!midias && contagemMidias?.[item.id]" class="text-[13px] font-semibold text-[var(--ink-soft)]">
                  ({{ contagemMidias[item.id] }} {{ contagemMidias[item.id] === 1 ? 'mídia' : 'mídias' }})
                </span>
              </div>
              <GestaoMiniaturas v-if="url && midiasDoItem(item.id).length" :midias="midiasDoItem(item.id)" :url="url" @abrir="(i: number) => emit('abrir-midia', midiasDoItem(item.id), i)" @repetir="(id: string) => emit('repetir-midia', id)" />
            </div>
            <slot name="item-acoes" :item="item" :ambiente="a" />
          </li>
        </ol>
        <button
          v-if="filtrando && !ambientesInteiros.has(a.id) && a.itens.length > passamNo(a)"
          type="button"
          class="mx-2 mb-2 flex min-h-11 w-[calc(100%-1rem)] cursor-pointer items-center rounded-[10px] border border-[var(--line-controle)] bg-[var(--paper)] px-3 text-left text-[14px] font-semibold text-[var(--ink)]"
          data-testid="laudo-fora-do-filtro"
          @click="verAmbienteInteiro(a.id)"
        >
          + {{ plural(a.itens.length - passamNo(a), 'item fora do filtro', 'itens fora do filtro') }}
        </button>
      </section>
    </template>

    <template v-else>
    <details
      v-for="(a, ia) in modelValue.ambientes"
      :id="`laudo-ambiente-${a.id}`"
      :key="a.id"
      :open="abertos.has(a.id)"
      class="scroll-mt-4 rounded-[14px] border border-[var(--line)] bg-[var(--paper)]"
      data-testid="laudo-ambiente"
      @toggle="alternar(a.id, ($event.target as HTMLDetailsElement).open)"
    >
      <summary class="flex min-h-12 cursor-pointer items-center gap-2 px-4 font-bold">
        <span class="text-[var(--ink-soft)]">{{ numeros.get(a.id) }}</span>
        <span class="flex-1 uppercase">{{ a.nome }}</span>
        <span v-if="editavel && completo(a.id) && a.itens.length" class="text-[var(--ok)]" aria-hidden="true">✓</span>
        <span
          class="text-[length:var(--fs-caption)] font-semibold tabular-nums"
          :class="completo(a.id) && a.itens.length ? 'text-[var(--ok)]' : 'text-[var(--ink-soft)]'"
          :aria-label="`${progresso.get(a.id)?.avaliados} de ${progresso.get(a.id)?.total} itens avaliados`"
          data-testid="laudo-ambiente-progresso"
        >{{ progresso.get(a.id)?.avaliados }}/{{ progresso.get(a.id)?.total }}</span>
      </summary>

      <div class="[display:grid] gap-3 border-t border-[var(--line)] p-4">
        <div v-if="editavel" class="flex flex-wrap gap-2">
          <button type="button" :class="btnPequeno" class="max-md:min-h-11" :disabled="ia === 0" :aria-label="`Subir ${a.nome}`" @click="moverAmbiente(ia, -1)">↑</button>
          <button type="button" :class="btnPequeno" class="max-md:min-h-11" :disabled="ia === modelValue.ambientes.length - 1" :aria-label="`Descer ${a.nome}`" @click="moverAmbiente(ia, 1)">↓</button>
          <button type="button" :class="btnPequeno" class="text-[var(--danger)] max-md:min-h-11" data-testid="laudo-remover-ambiente" @click="removerAmbiente(ia)">Remover ambiente</button>
        </div>

        <p v-if="!a.itens.length" class="m-0 text-[var(--ink-soft)]">Nenhum item neste ambiente.</p>

        <template v-if="editavel">
          <fieldset
            v-for="(item, ii) in a.itens"
            :id="`laudo-item-${item.id}`"
            :key="item.id"
            class="relative m-0 [display:grid] scroll-mt-24 gap-3 rounded-[10px] border border-[var(--line)] p-3 pt-2"
            data-testid="laudo-item"
          >
            <legend class="px-1 font-bold">
              {{ numeros.get(item.id) }} · {{ item.nome }}
              <span v-if="contagemMidias?.[item.id]" class="ml-1 text-[length:var(--fs-caption)] font-semibold text-[var(--ink-soft)]">
                ({{ contagemMidias[item.id] }} {{ contagemMidias[item.id] === 1 ? 'mídia' : 'mídias' }})
              </span>
            </legend>
            <!-- «Remover item» mora no menu, longe da Foto: no campo, com luva ou no sol, o toque errado ao lado da
                 câmera apagava o item. -->
            <details class="absolute -top-3 right-2 z-10" data-testid="laudo-item-mais">
              <summary
                class="[display:grid] size-11 cursor-pointer list-none place-items-center rounded-[10px] border border-[var(--line-controle)] bg-[var(--paper)] text-[20px] font-bold [&::-webkit-details-marker]:hidden"
                :aria-label="`Mais opções de ${numeros.get(item.id)} ${item.nome}`"
              >
                <span aria-hidden="true">⋯</span>
              </summary>
              <div class="absolute right-0 mt-1 [display:grid] min-w-48 gap-1 rounded-[12px] border border-[var(--line)] bg-[var(--paper)] p-2 shadow-lg">
                <button type="button" :class="itemMenu" aria-haspopup="dialog" data-testid="laudo-renomear-item" @click="abrirRenomear(item, $event)">Renomear</button>
                <button type="button" :class="itemMenu" class="text-[var(--danger)]" data-testid="laudo-remover-item" @click="removerItem(ia, ii, $event)">Remover item</button>
              </div>
            </details>
            <GestaoMiniaturas v-if="url && midiasDoItem(item.id).length" class="pr-14" :midias="midiasDoItem(item.id)" :url="url" @abrir="(i: number) => emit('abrir-midia', midiasDoItem(item.id), i)" @repetir="(id: string) => emit('repetir-midia', id)" />
            <p v-if="item.refEntradaId && resumoEntrada(item.refEntradaId)" class="m-0 rounded-lg bg-[var(--surface)] py-2 pl-3 pr-14 text-[length:var(--fs-label)] text-[var(--ink-soft)]" data-testid="laudo-na-entrada">
              Na entrada: {{ resumoEntrada(item.refEntradaId) }}
            </p>
            <!-- O «⋯» é absoluto e desce ~32 px sobre o conteúdo; os dois primeiros blocos (miniaturas e «Na entrada»)
                 reservam `pr-14` à direita. Alternativa descartada: pôr o «⋯» na linha do título, que o `<legend>` do
                 fieldset não deixa abrigar um botão sem quebrar o agrupamento para leitor de tela. -->
            <!-- Radio nativo, e não select: um toque em vez de dois, as opções à vista, e setas e leitor de tela de
                 graça. «Não avaliado» (vazio) fica por último: um radio não volta a vazio sozinho, e sem ele um toque
                 errado só se desfazia removendo o item. Por último, e não primeiro, porque o mockup põe as cinco
                 opções do laudo na ordem do impresso e o polegar começa por elas. -->
            <fieldset v-if="item.campos.includes('estado')" class="m-0 border-0 p-0" data-testid="laudo-campo-estado">
              <legend class="mb-1 p-0 text-[length:var(--fs-label)] font-semibold">Estado</legend>
              <div class="flex flex-wrap gap-2">
                <label v-for="o in OPCOES_ESTADO_CAMPO" :key="o.valor" :class="[o.valor ? chip : chipVazio]" :data-testid="o.valor ? undefined : 'laudo-estado-nao-avaliado'">
                  <input
                    type="radio"
                    class="sr-only"
                    :name="`laudo-estado-${item.id}`"
                    :value="o.valor"
                    :checked="(item.estado ?? '') === o.valor"
                    @change="definirCampo(ia, ii, 'estado', o.valor)"
                  />
                  <span v-if="o.valor && (item.estado ?? '') === o.valor" aria-hidden="true">✓</span>
                  {{ o.rotulo }}
                </label>
              </div>
            </fieldset>
            <div v-if="outrosCampos(item).length" class="[display:grid] gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <label v-for="c in outrosCampos(item)" :key="c" class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
                {{ ROTULO_CAMPO[c] }}
                <select
                  v-if="OPCOES[c]"
                  :value="item[c] ?? ''"
                  :class="campo"
                  :data-testid="`laudo-campo-${c}`"
                  @change="definirCampo(ia, ii, c, ($event.target as HTMLSelectElement).value)"
                >
                  <option value="">—</option>
                  <option v-for="o in OPCOES[c]" :key="o.valor" :value="o.valor">{{ o.rotulo }}</option>
                </select>
                <input
                  v-else
                  :value="item[c] ?? ''"
                  :inputmode="c === 'cor' ? 'text' : 'decimal'"
                  :maxlength="c === 'cor' ? 60 : undefined"
                  :class="campo"
                  :data-testid="`laudo-campo-${c}`"
                  @change="definirCampo(ia, ii, c, ($event.target as HTMLInputElement).value)"
                />
              </label>
            </div>
            <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
              Observações
              <textarea
                :value="item.observacao"
                rows="2"
                maxlength="4000"
                :class="campo"
                class="py-2"
                data-testid="laudo-observacao"
                @change="definirCampo(ia, ii, 'observacao', ($event.target as HTMLTextAreaElement).value)"
              />
            </label>
            <slot name="item-acoes" :item="item" :ambiente="a" />
          </fieldset>

          <div>
            <button type="button" :class="btnPequeno" class="min-h-11" data-testid="laudo-adicionar-item" @click="adicionarItem(ia)">+ Item em {{ a.nome }}</button>
          </div>
        </template>
      </div>
    </details>
    </template>

    <form v-if="editavel" class="flex flex-wrap items-end gap-2" @submit.prevent="adicionarAmbiente">
      <label class="[display:grid] min-w-56 flex-1 gap-1 text-[length:var(--fs-label)] font-semibold">
        Novo ambiente
        <input v-model="novoNomeAmbiente" list="laudo-ambientes-padrao" :class="campo" maxlength="120" placeholder="Ex.: Dormitório 3" data-testid="laudo-novo-ambiente" />
        <datalist id="laudo-ambientes-padrao">
          <option v-for="p in AMBIENTES_PADRAO" :key="p.nome" :value="p.nome" />
        </datalist>
      </label>
      <button type="submit" :class="btnPequeno" class="min-h-11" data-testid="laudo-adicionar-ambiente">+ Ambiente</button>
    </form>

    <!-- Acima da barra de baixo do campo, que publica a própria altura em `--barra-campo`; fora do campo vale 0. -->
    <div
      v-if="editavel && removido"
      role="status"
      class="fixed inset-x-3 bottom-[calc(var(--barra-campo,0px)+0.75rem)] z-30 flex items-center gap-2 rounded-xl bg-[var(--ink)] py-1 pr-1 pl-4 text-[15px] text-[var(--paper)] shadow-lg md:left-61"
      data-testid="laudo-item-removido"
    >
      <span class="min-w-0 flex-1">Item removido: {{ removido.rotulo }}</span>
      <button ref="desfazerEl" type="button" class="min-h-11 cursor-pointer rounded-lg px-3 font-bold underline" data-testid="laudo-desfazer" @click="desfazerRemocao">Desfazer</button>
      <button type="button" class="[display:grid] size-11 cursor-pointer place-items-center rounded-lg text-[18px] font-bold" aria-label="Fechar aviso" @click="removido = null">✕</button>
    </div>

    <GestaoFolha :aberta="!!renomeando" titulo="Renomear item" @fechar="renomeando = null">
      <form id="laudo-renomear" class="[display:grid] gap-1" @submit.prevent="salvarNome">
        <label class="[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold">
          Nome do item
          <input v-model="nomeNovo" :class="campo" maxlength="120" required data-testid="laudo-nome-novo" />
        </label>
      </form>
      <template #acoes>
        <button type="button" :class="btnPequeno" class="min-h-11 px-5" @click="renomeando = null">Voltar</button>
        <button type="submit" form="laudo-renomear" :class="btnPequeno" class="min-h-11 px-5" :disabled="!nomeNovo.trim()" data-testid="laudo-salvar-nome">Salvar nome</button>
      </template>
    </GestaoFolha>

    <GestaoFolha
      v-if="url"
      :aberta="!!ambienteDaGrade"
      :titulo="ambienteDaGrade ? `Fotos · ${numeros.get(ambienteDaGrade.id)} ${ambienteDaGrade.nome}` : 'Fotos'"
      :descricao="descricaoDaGrade"
      @fechar="grade = null"
    >
      <ul v-if="ambienteDaGrade" class="m-0 [display:grid] list-none grid-cols-3 gap-2 p-0 sm:grid-cols-4" data-testid="laudo-grade-fotos">
        <li v-for="(m, i) in midiasDoAmbiente(ambienteDaGrade)" :key="m.id" class="[display:grid] min-w-0 gap-1">
          <button
            type="button"
            class="relative [display:grid] aspect-square w-full cursor-pointer place-items-center overflow-hidden rounded-[10px] border-2 border-[var(--line-controle)] bg-[var(--surface)] p-0 text-[var(--ink)] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
            :aria-label="m.legenda"
            @click="emit('abrir-midia', midiasDoAmbiente(ambienteDaGrade), i)"
          >
            <span v-if="m.tipo === 'video'" class="text-[20px]" aria-hidden="true">▶</span>
            <img v-else-if="url(m.id)" :src="url(m.id)!" alt="" loading="lazy" decoding="async" class="absolute inset-0 size-full object-cover" />
          </button>
          <span class="text-[13px] leading-tight" aria-hidden="true">
            <span class="font-bold">{{ numeros.get(itemDaMidia.get(m.id)?.id ?? '') }}</span> {{ itemDaMidia.get(m.id)?.nome }}
            <span v-if="itemDaMidia.get(m.id) && itemEhExcecao(itemDaMidia.get(m.id)!)" class="font-bold text-[var(--danger)]">! {{ rotuloExcecao(itemDaMidia.get(m.id)!) }}</span>
          </span>
        </li>
      </ul>
      <p v-if="semFoto" class="mt-3 mb-0 text-[14px] text-[var(--ink-soft)]">{{ semFoto }}</p>
      <template #acoes>
        <button type="button" class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-5 font-bold text-[var(--ink)]" @click="grade = null">
          Voltar ao laudo
        </button>
      </template>
    </GestaoFolha>
  </div>
</template>
