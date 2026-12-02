<script setup lang="ts">
import type { ContratoLocacao, Pessoa, TipoGarantia } from '../../domain/types'
import { rotuloImovel } from '../../domain/imoveis'
import { errosNovaLocacao, type CampoNovaLocacao } from '../../domain/novo-processo'

const TIPOS_GARANTIA: TipoGarantia[] = ['Caução', 'Seguro-fiança', 'Fiador', 'Título de capitalização', 'Outra']
const pessoaVazia = (): Pessoa => ({ nome: '', cpf: '', telefone: '', email: '' })

const store = useGestaoStore()
const { sessao } = useGestaoSessao()
const toast = useToast()

const dialog = ref<HTMLDialogElement | null>(null)
const imovelId = ref('')
// Imóvel só de venda não aparece (não faria sentido abrir locação dele); a busca é no servidor.
const busca = useBuscaImoveis('aluguel', imovelId)
const locador = ref('')
const locatario = ref('')
const corretorId = ref('')
const erro = ref('')
const erros = ref<Partial<Record<CampoNovaLocacao, string>>>({})
const tentou = ref(false)
// «Contrato já vigente»: cadastra o que já corria antes do sistema. Só com `criar` E `valores` — o contrato nasce
// Ativa, sem a análise financeira, e o servidor recusa quem só tem uma das duas.
const podeVigente = computed(() => !!store.caps()?.criar && !!store.caps()?.valores)
const vigente = ref(false)
const pLocador = ref<Pessoa>(pessoaVazia())
const pLocatario = ref<Pessoa>(pessoaVazia())
const contrato = ref<ContratoLocacao>({ valor: 0, diaVencimento: 10, inicio: '', fim: '', reajuste: 'IGP-M', taxaPct: 0 })
const garantiaTipo = ref<TipoGarantia | ''>('')
const garantiaDetalhe = ref('')
const fiadores = ref<Pessoa[]>([])
// Declarados antes de `form` e do `watch` abaixo: ambos leem estes refs, e `const` em `<script setup>` fica na zona morta até a declaração.
const form = () => ({
  imovelId: imovelId.value,
  locador: vigente.value ? pLocador.value.nome : locador.value,
  locatario: vigente.value ? pLocatario.value.nome : locatario.value,
  corretorId: corretorId.value,
})
watch([imovelId, locador, locatario, corretorId, () => pLocador.value.nome, () => pLocatario.value.nome], () => {
  if (!tentou.value) return
  erros.value = errosNovaLocacao(form())
  erro.value = ''
})
const aria = (c: CampoNovaLocacao) => ({ id: `nl-${c}`, 'aria-invalid': (erros.value[c] ? 'true' : undefined) as 'true' | undefined, 'aria-describedby': erros.value[c] ? `nl-e-${c}` : undefined })
const enviando = ref(false)

// Escolher «Fiador» sem nenhum cadastrado abre já um bloco em branco (mesmo comportamento da garantia da locação).
watch(garantiaTipo, (t) => {
  if (t === 'Fiador' && !fiadores.value.length) fiadores.value = [pessoaVazia()]
})

// Corretor logado abre locação só em nome próprio: escolher outro faria a locação
// sumir da própria lista («corretor vê só as suas»).
const travado = computed(() => sessao.value?.perfil === 'corretor')

function abrir() {
  imovelId.value = ''
  tentou.value = false
  erros.value = {}
  locador.value = locatario.value = erro.value = ''
  vigente.value = false
  pLocador.value = pessoaVazia()
  pLocatario.value = pessoaVazia()
  contrato.value = { valor: 0, diaVencimento: 10, inicio: '', fim: '', reajuste: 'IGP-M', taxaPct: store.config.value.taxaLocacaoPct }
  garantiaTipo.value = ''
  garantiaDetalhe.value = ''
  fiadores.value = []
  corretorId.value = sessao.value?.corretorId ?? store.corretores.value[0]?.id ?? ''
  dialog.value?.showModal()
}

function fechar() {
  if (dialog.value?.open) dialog.value.close()
}

async function enviar() {
  if (enviando.value) return
  erro.value = ''
  enviando.value = true
  try {
    await enviarLocacao()
  } finally {
    enviando.value = false
  }
}

async function enviarLocacao() {
  tentou.value = true
  erros.value = errosNovaLocacao(form())
  const primeiro = Object.keys(erros.value)[0]
  if (primeiro) {
    document.getElementById(`nl-${primeiro}`)?.focus()
    return
  }
  const imovel = busca.achar(imovelId.value)
  if (vigente.value) {
    // Frases de contrato, CPF e fiador são do domínio (as mesmas do servidor): chegam no topo do modal.
    const r = await store.abrirLocacaoVigente({
      locador: pLocador.value,
      locatario: pLocatario.value,
      imovelId: imovelId.value,
      imovel: imovel ? rotuloImovel(imovel) : '',
      corretorId: corretorId.value,
      contrato: { ...contrato.value },
      ...(garantiaTipo.value && {
        garantia: { tipo: garantiaTipo.value, detalhe: garantiaDetalhe.value, ...(garantiaTipo.value === 'Fiador' && { fiadores: fiadores.value }) },
      }),
    })
    if (!r.ok) {
      erro.value = r.erro
      dialog.value?.querySelector('[data-testid="erro-modal"]')?.scrollIntoView({ block: 'nearest' })
      return
    }
    fechar()
    toast.success(`Locação ${r.id} cadastrada como contrato vigente.`)
    await navigateTo(`/gestao/locacao/${r.id}`)
    return
  }
  const r = await store.abrirLocacao({
    locador: locador.value,
    locatario: locatario.value,
    imovelId: imovelId.value,
    imovel: imovel ? rotuloImovel(imovel) : '',
    corretorId: corretorId.value,
  })
  if (!r.ok) {
    erro.value = r.erro
    return
  }
  const nova = r.locacao!
  fechar()
  toast.success(`Locação ${nova.id} aberta.`)
  await navigateTo(`/gestao/locacao/${nova.id}`)
}

defineExpose({ abrir })

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] disabled:cursor-not-allowed disabled:bg-[var(--surface)] disabled:text-[var(--ink-soft)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const rotulo = '[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold'
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(480px,calc(100vw-32px))] max-h-[calc(100dvh-32px)] overflow-y-auto rounded-[14px] border-0 bg-[var(--paper)] p-0 text-[var(--ink)] shadow-[var(--shadow-lg)] backdrop:bg-black/45"
    aria-labelledby="nova-locacao-titulo"
    data-testid="modal-nova-locacao"
    @click.self="fechar"
  >
    <form class="[display:grid] gap-3 p-5" novalidate @submit.prevent="enviar">
      <h2 id="nova-locacao-titulo" class="text-[length:var(--fs-title-sm)] leading-snug font-bold">Nova locação</h2>
      <p v-if="erro" role="alert" class="rounded-lg bg-[#fee2e2] px-3 py-2 text-[length:var(--fs-label)] font-bold text-[#7f1d1d]" data-testid="erro-modal">
        {{ erro }}
      </p>
      <label v-if="podeVigente" class="flex min-h-11 cursor-pointer items-center gap-2 text-[length:var(--fs-label)] font-semibold">
        <input v-model="vigente" type="checkbox" class="size-5" data-testid="contrato-vigente" />
        <span>Contrato já vigente <span class="font-normal text-[var(--ink-soft)]">(já existia antes do sistema)</span></span>
      </label>
      <p v-if="vigente" class="m-0 text-[length:var(--fs-caption)] text-[var(--ink-soft)]" data-testid="vigente-aviso">
        A locação nasce Ativa, em «Acompanhamento»; as etapas 2 a 6 ficam dispensadas, mas você ainda pode anexar os documentos.
      </p>
      <label :class="rotulo">
        <span>Buscar imóvel</span>
        <input v-model="busca.q" type="search" :class="campo" autocomplete="off" placeholder="Título, bairro, código ou proprietário" data-testid="imovel-busca-opcoes" />
        <span v-if="busca.falhou" role="alert" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">Não foi possível buscar os imóveis. <button type="button" class="cursor-pointer border-0 bg-transparent p-0 font-bold underline" @click="busca.buscar()">Tentar de novo</button></span>
        <span v-else-if="busca.restantes" class="text-[length:var(--fs-caption)] font-normal text-[var(--ink-soft)]" data-testid="imovel-busca-restantes">Mostrando os mais recentes; mais {{ busca.restantes }} — digite para refinar.</span>
      </label>
      <label :class="rotulo">
        <span>Imóvel<span class="text-[var(--danger)]" aria-hidden="true"> *</span></span>
        <select v-model="imovelId" :class="campo" v-bind="aria('imovelId')" required data-testid="imovel">
          <option value="" disabled>Escolha…</option>
          <option v-for="i in busca.opcoes" :key="i.id" :value="i.id">{{ rotuloImovel(i) }}</option>
        </select>
        <span v-if="erros.imovelId" id="nl-e-imovelId" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.imovelId }}</span>
      </label>
      <template v-if="!vigente">
        <label :class="rotulo">
          <span>Locador (proprietário)<span class="text-[var(--danger)]" aria-hidden="true"> *</span></span>
          <input v-model="locador" :class="campo" v-bind="aria('locador')" type="text" autocomplete="off" data-testid="locador" />
          <span v-if="erros.locador" id="nl-e-locador" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.locador }}</span>
        </label>
        <label :class="rotulo">
          <span>Locatário (inquilino)<span class="text-[var(--danger)]" aria-hidden="true"> *</span></span>
          <input v-model="locatario" :class="campo" v-bind="aria('locatario')" type="text" autocomplete="off" data-testid="locatario" />
          <span v-if="erros.locatario" id="nl-e-locatario" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.locatario }}</span>
        </label>
      </template>
      <label :class="rotulo">
        <span>Corretor<span class="text-[var(--danger)]" aria-hidden="true"> *</span></span>
        <select v-model="corretorId" :class="campo" v-bind="aria('corretorId')" :disabled="travado">
          <option v-for="c in store.corretores.value" :key="c.id" :value="c.id">{{ c.nome }}</option>
        </select>
      </label>
      <template v-if="vigente">
        <fieldset v-for="(p, quem) in { locador: pLocador, locatario: pLocatario }" :key="quem" class="[display:grid] gap-3 rounded-[10px] border border-[var(--line)] p-3">
          <legend class="px-1 text-[length:var(--fs-label)] font-bold">{{ quem === 'locador' ? 'Locador (proprietário)' : 'Locatário (inquilino)' }}</legend>
          <label :class="rotulo">
            <span>Nome<span class="text-[var(--danger)]" aria-hidden="true"> *</span></span>
            <input v-model="p.nome" :class="campo" v-bind="aria(quem)" type="text" autocomplete="off" :data-testid="quem" />
            <span v-if="erros[quem]" :id="`nl-e-${quem}`" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros[quem] }}</span>
          </label>
          <label :class="rotulo">CPF ou CNPJ<input v-model="p.cpf" :class="campo" inputmode="numeric" autocomplete="off" :data-testid="`${quem}-cpf`" /></label>
          <label :class="rotulo">Telefone<GestaoCampoTelefone :model-value="p.telefone ?? ''" @update:model-value="p.telefone = $event" :classe="campo" :data-testid="`${quem}-telefone`" /></label>
          <label :class="rotulo">E-mail<input v-model="p.email" :class="campo" type="email" autocomplete="off" :data-testid="`${quem}-email`" /></label>
        </fieldset>
      </template>
      <template v-if="vigente">
        <fieldset class="[display:grid] gap-3 rounded-[10px] border border-[var(--line)] p-3 sm:grid-cols-2">
          <legend class="px-1 text-[length:var(--fs-label)] font-bold">Contrato e aluguel</legend>
          <label :class="rotulo">Valor do aluguel<GestaoCampoMoeda v-model="contrato.valor" data-testid="vigente-valor" /></label>
          <label :class="rotulo">Dia de vencimento (1 a 28)<input v-model.number="contrato.diaVencimento" type="number" min="1" max="28" :class="campo" data-testid="vigente-dia" /></label>
          <label :class="rotulo">Início<input v-model="contrato.inicio" type="date" :class="campo" data-testid="vigente-inicio" /></label>
          <label :class="rotulo">Fim<input v-model="contrato.fim" type="date" :class="campo" data-testid="vigente-fim" /></label>
          <label :class="rotulo">
            Reajuste
            <select v-model="contrato.reajuste" :class="campo" data-testid="vigente-reajuste">
              <option>IGP-M</option>
              <option>IPCA</option>
              <option>Outro</option>
            </select>
          </label>
          <label :class="rotulo">Taxa da imobiliária (%)<input v-model.number="contrato.taxaPct" type="number" min="0" max="100" step="0.1" :class="campo" data-testid="vigente-taxa" /></label>
        </fieldset>
        <fieldset class="[display:grid] gap-3 rounded-[10px] border border-[var(--line)] p-3">
          <legend class="px-1 text-[length:var(--fs-label)] font-bold">Garantia</legend>
          <label :class="rotulo">
            Tipo
            <select v-model="garantiaTipo" :class="campo" data-testid="vigente-garantia-tipo">
              <option value="">Sem garantia cadastrada</option>
              <option v-for="t in TIPOS_GARANTIA" :key="t" :value="t">{{ t }}</option>
            </select>
          </label>
          <label v-if="garantiaTipo" :class="rotulo">Detalhes (valor, apólice…)<input v-model="garantiaDetalhe" :class="campo" autocomplete="off" data-testid="vigente-garantia-detalhe" /></label>
          <GestaoFiadores v-if="garantiaTipo === 'Fiador'" v-model="fiadores" :pode-editar="true" />
        </fieldset>
      </template>
      <p class="m-0 text-[length:var(--fs-caption)] text-[var(--ink-soft)]"><span class="text-[var(--danger)]" aria-hidden="true">*</span> campo obrigatório</p>
      <div class="mt-1 flex justify-end gap-2">
        <button type="button" class="min-h-11 cursor-pointer rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 font-bold hover:bg-[var(--brand-ghost)]" @click="fechar">
          Cancelar
        </button>
        <button type="submit" :disabled="enviando" :aria-busy="enviando" class="min-h-11 cursor-pointer rounded-[10px] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-wait disabled:opacity-60">
          {{ enviando ? 'Abrindo…' : vigente ? 'Cadastrar contrato vigente' : 'Abrir locação' }}
        </button>
      </div>
    </form>
  </dialog>
</template>
