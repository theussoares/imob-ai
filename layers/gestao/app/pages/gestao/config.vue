<script setup lang="ts">
import { errosConfiguracoes, validarConfiguracoes, type CampoConfig } from '../../../domain/configuracoes'
import { layoutEfetivo, SITE_LAYOUT_LABELS, SITE_LAYOUT_PRONTO, SITE_LAYOUT_RESUMO, SITE_LAYOUTS, type SiteLayout } from '~~/shared/models/site-layout'

// Rota estática: vence `[secao].vue`. A guarda do middleware já barra quem não tem `admin`.
definePageMeta({ layout: 'gestao', middleware: 'gestao' })
useHead({ title: 'Configurações · Gestão' })

const store = useGestaoStore()
const toast = useToast()
await store.carregar(false, ['base', 'config'])

// Cópia de trabalho: o que é digitado só vira configuração ao salvar e passar na validação.
const form = reactive(structuredClone(toRaw(store.config.value)))
const erro = ref('')
// Erros junto de cada campo (todos de uma vez) e foco no primeiro; depois da 1ª tentativa, cada edição reavalia.
const erros = ref<Partial<Record<CampoConfig, string>>>({})
const tentou = ref(false)
watch(form, () => { if (tentou.value) erros.value = errosConfiguracoes(form) }, { deep: true })
const aria = (c: CampoConfig) => ({ id: `cfg-${c}`, 'aria-invalid': (erros.value[c] ? 'true' : undefined) as 'true' | undefined, 'aria-describedby': erros.value[c] ? `cfg-e-${c}` : undefined })

async function salvar() {
  tentou.value = true
  erros.value = errosConfiguracoes(form)
  const primeiro = Object.keys(erros.value)[0]
  if (primeiro) {
    erro.value = ''
    document.getElementById(`cfg-${primeiro}`)?.focus()
    return
  }
  const r = validarConfiguracoes(form)
  if (!r.ok) {
    erro.value = r.erro
    return
  }
  const g = await store.definirConfig(r.config)
  if (!g.ok) {
    erro.value = g.erro
    return
  }
  erro.value = ''
  Object.assign(form, structuredClone(g.config))
  toast.success('Configurações salvas.')
}

// Layout do site: salva à parte (`tenants.site_layout`, endpoint próprio). No mesmo botão das
// configurações, um CNPJ inválido impediria trocar o layout, e o layout não tem nada a ver com ele.
const tenant = useTenant()
const layoutsOferecidos = SITE_LAYOUTS.filter((l) => SITE_LAYOUT_PRONTO[l])
const layoutSalvo = computed(() => layoutEfetivo(tenant.value?.siteLayout))
const layout = ref<SiteLayout>(layoutSalvo.value)
const salvandoLayout = ref(false)
const erroLayout = ref('')

async function salvarLayout() {
  salvandoLayout.value = true
  const r = await store.definirLayoutSite(layout.value)
  salvandoLayout.value = false
  if (!r.ok) {
    erroLayout.value = r.erro
    return
  }
  erroLayout.value = ''
  toast.success(`Layout ${SITE_LAYOUT_LABELS[r.siteLayout]} aplicado. O site passa a abrir com ele em até 1 minuto.`)
}

// Login da Rede Busca (consulta cadastral). À parte das configurações, como o layout: endpoint
// próprio, e um CNPJ inválido no formulário de cima não pode impedir trocar a senha. Só no `http`:
// no demo a consulta é simulada e não há login a guardar.
const contaRB = ref<{ login: string; atualizadoPorNome: string | null; atualizadoEm: string } | null>(null)
const loginRB = ref('')
// A senha nunca vem do servidor: o campo começa vazio, e vazio ao salvar mantém a atual.
const senhaRB = ref('')
const erroRB = ref('')
const salvandoRB = ref(false)
if (store.http) {
  const r = await store.lerContaConsulta()
  if (r.ok) {
    contaRB.value = r.conta
    loginRB.value = r.conta?.login ?? ''
  } else erroRB.value = r.erro
}
const quandoRB = computed(() => (contaRB.value ? new Date(contaRB.value.atualizadoEm).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : ''))

async function salvarRB() {
  salvandoRB.value = true
  const r = await store.salvarContaConsulta({ login: loginRB.value, ...(senhaRB.value ? { senha: senhaRB.value } : {}) })
  salvandoRB.value = false
  if (!r.ok) {
    erroRB.value = r.erro
    return
  }
  erroRB.value = ''
  senhaRB.value = ''
  contaRB.value = r.conta
  toast.success('Login da Rede Busca salvo. Ele é conferido na primeira consulta.')
}

async function removerRB() {
  salvandoRB.value = true
  const r = await store.removerContaConsulta()
  salvandoRB.value = false
  if (!r.ok) {
    erroRB.value = r.erro
    return
  }
  erroRB.value = ''
  contaRB.value = null
  loginRB.value = ''
  senhaRB.value = ''
  toast.success('Login da Rede Busca removido.')
}

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const rotulo = '[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold'
const card = 'rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4 shadow-[0_1px_2px_rgba(20,22,26,0.05)] md:p-5'
</script>

<template>
  <div class="flex flex-col gap-4">
  <form class="flex flex-col gap-4" novalidate @submit.prevent="salvar">
    <header>
      <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Configurações</h1>
      <p class="mt-1 text-[var(--ink-soft)]">Dados da imobiliária, padrões para contratos novos e o layout do site.</p>
    </header>

    <section :class="card" aria-labelledby="cfg-imob">
      <h2 id="cfg-imob" class="m-0 mb-3 text-[length:var(--fs-title-sm)] font-bold">Imobiliária</h2>
      <div class="[display:grid] gap-3 sm:grid-cols-2">
        <label :class="rotulo" class="sm:col-span-2">Nome
          <input v-model="form.imobiliaria.nome" :class="campo" autocomplete="organization" v-bind="aria('nome')" data-testid="cfg-nome" />
          <span v-if="erros.nome" id="cfg-e-nome" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.nome }}</span>
        </label>
        <label :class="rotulo">CNPJ
          <input v-model="form.imobiliaria.cnpj" :class="campo" inputmode="numeric" placeholder="00.000.000/0000-00" v-bind="aria('cnpj')" data-testid="cfg-cnpj" />
          <span v-if="erros.cnpj" id="cfg-e-cnpj" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.cnpj }}</span>
        </label>
        <label :class="rotulo">Telefone
          <input v-model="form.imobiliaria.telefone" :class="campo" inputmode="tel" placeholder="(11) 99999-9999" v-bind="aria('telefone')" data-testid="cfg-telefone" />
          <span v-if="erros.telefone" id="cfg-e-telefone" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.telefone }}</span>
        </label>
        <label :class="rotulo" class="sm:col-span-2">E-mail
          <input v-model="form.imobiliaria.email" :class="campo" type="email" inputmode="email" autocomplete="email" v-bind="aria('email')" data-testid="cfg-email" />
          <span v-if="erros.email" id="cfg-e-email" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.email }}</span>
        </label>
      </div>
    </section>

    <section :class="card" aria-labelledby="cfg-padroes">
      <h2 id="cfg-padroes" class="m-0 mb-1 text-[length:var(--fs-title-sm)] font-bold">Padrões para contratos novos</h2>
      <p class="m-0 mb-3 text-[var(--ink-soft)]">Contratos já abertos mantêm o percentual que tinham.</p>
      <div class="[display:grid] gap-3 sm:grid-cols-2">
        <label :class="rotulo">Comissão da venda (%)
          <input v-model.number="form.comissaoPct" :class="campo" type="number" min="0" max="100" step="0.1" v-bind="aria('comissaoPct')" data-testid="cfg-comissao" />
          <span v-if="erros.comissaoPct" id="cfg-e-comissaoPct" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.comissaoPct }}</span>
        </label>
        <label :class="rotulo">Taxa da imobiliária na locação (%)
          <input v-model.number="form.taxaLocacaoPct" :class="campo" type="number" min="0" max="100" step="0.1" v-bind="aria('taxaLocacaoPct')" data-testid="cfg-taxa" />
          <span v-if="erros.taxaLocacaoPct" id="cfg-e-taxaLocacaoPct" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.taxaLocacaoPct }}</span>
        </label>
      </div>
    </section>

    <section :class="card" aria-labelledby="cfg-encargos">
      <h2 id="cfg-encargos" class="m-0 mb-1 text-[length:var(--fs-title-sm)] font-bold">Atraso do aluguel</h2>
      <p class="m-0 mb-3 text-[var(--ink-soft)]">Multa e juros cobrados sobre o aluguel vencido. Os valores iniciais (2% de multa e 1% ao mês) são só um ponto de partida: <strong>ajuste conforme o contrato da imobiliária</strong>. Os juros contam por dia, a partir do dia seguinte ao vencimento.</p>
      <div class="[display:grid] gap-3 sm:grid-cols-2">
        <label :class="rotulo">Multa por atraso (%)
          <input v-model.number="form.multaAtrasoPct" :class="campo" type="number" min="0" max="100" step="0.1" v-bind="aria('multaAtrasoPct')" data-testid="cfg-multa" />
          <span v-if="erros.multaAtrasoPct" id="cfg-e-multaAtrasoPct" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.multaAtrasoPct }}</span>
        </label>
        <label :class="rotulo">Juros ao mês (%)
          <input v-model.number="form.jurosMesPct" :class="campo" type="number" min="0" max="100" step="0.1" v-bind="aria('jurosMesPct')" data-testid="cfg-juros" />
          <span v-if="erros.jurosMesPct" id="cfg-e-jurosMesPct" class="text-[length:var(--fs-caption)] font-semibold text-[var(--danger)]">{{ erros.jurosMesPct }}</span>
        </label>
      </div>
    </section>

    <p v-if="erro" role="alert" class="m-0 font-semibold text-[var(--danger)]" data-testid="cfg-erro">{{ erro }}</p>
    <div>
      <button type="submit" class="min-h-11 cursor-pointer rounded-[10px] bg-[var(--gestao-amarelo)] px-5 font-bold text-[var(--brand)] hover:opacity-90" data-testid="cfg-salvar">
        Salvar configurações
      </button>
    </div>
  </form>

  <!-- Fora do <form> das configurações, como o layout: o Enter lá não pode gravar a senha daqui. -->
  <form v-if="store.http" :class="card" class="[display:grid] gap-3 md:grid-cols-2" aria-labelledby="cfg-rede-busca" novalidate data-testid="cfg-rede-busca" @submit.prevent="salvarRB">
    <h2 id="cfg-rede-busca" class="m-0 text-[length:var(--fs-title-sm)] font-bold md:col-span-2">Consulta cadastral (Rede Busca)</h2>
    <p class="m-0 text-[var(--ink-soft)] md:col-span-2">
      O login da imobiliária na Rede Busca. Cada consulta concluída é cobrada pela Rede Busca nesta conta.
    </p>
    <label :class="rotulo">Login
      <input v-model="loginRB" :class="campo" autocomplete="off" data-testid="cfg-rb-login" />
    </label>
    <label :class="rotulo">Senha
      <input v-model="senhaRB" :class="campo" type="password" autocomplete="new-password" :placeholder="contaRB ? 'Em branco = manter a atual' : ''" data-testid="cfg-rb-senha" />
    </label>
    <p v-if="contaRB" class="m-0 text-[length:var(--fs-caption)] text-[var(--ink-soft)] md:col-span-2" data-testid="cfg-rb-status">
      Configurada em {{ quandoRB }}<template v-if="contaRB.atualizadoPorNome"> por {{ contaRB.atualizadoPorNome }}</template>.
    </p>
    <p v-if="erroRB" role="alert" class="m-0 font-semibold text-[var(--danger)] md:col-span-2" data-testid="cfg-rb-erro">{{ erroRB }}</p>
    <div class="flex flex-wrap gap-2 md:col-span-2">
      <button type="submit" class="min-h-11 cursor-pointer rounded-[10px] bg-[var(--gestao-amarelo)] px-5 font-bold text-[var(--brand)] hover:opacity-90 disabled:opacity-50" :disabled="salvandoRB || !loginRB.trim()" data-testid="cfg-rb-salvar">
        Salvar login
      </button>
      <button v-if="contaRB" type="button" class="min-h-11 cursor-pointer rounded-[10px] border border-[var(--line-2)] px-5 font-bold hover:bg-[var(--paper-2)] disabled:opacity-50" :disabled="salvandoRB" data-testid="cfg-rb-remover" @click="removerRB">
        Remover
      </button>
    </div>
  </form>

  <!-- Fora do <form>: o Enter num campo das configurações não pode trocar o layout do site. -->
  <section v-if="layoutsOferecidos.length > 1" :class="card" aria-labelledby="cfg-site" data-testid="cfg-site">
    <h2 id="cfg-site" class="m-0 mb-1 text-[length:var(--fs-title-sm)] font-bold">Layout do site</h2>
    <p class="m-0 mb-3 text-[var(--ink-soft)]">A estrutura das páginas que o visitante vê. Cores, logo e textos continuam os mesmos.</p>
    <fieldset class="m-0 border-0 p-0">
      <legend class="sr-only">Layout do site</legend>
      <div class="[display:grid] gap-3 sm:grid-cols-3">
        <!-- O link fica fora do <label>: dentro dele, abrir a prévia também marcaria o layout. -->
        <div
          v-for="l in layoutsOferecidos"
          :key="l"
          class="flex flex-col rounded-[10px] border has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-[var(--brand)]"
          :class="layout === l ? 'border-[var(--brand)] bg-[var(--paper-2)] shadow-[inset_0_0_0_1px_var(--brand)]' : 'border-[var(--line-2)]'"
          :data-testid="`cfg-layout-${l}`"
        >
          <label class="flex flex-1 cursor-pointer flex-col gap-1 p-3 pb-2">
            <input v-model="layout" type="radio" name="site-layout" class="sr-only" :value="l" />
            <span class="font-bold">
              {{ SITE_LAYOUT_LABELS[l] }}
              <span v-if="layoutSalvo === l" class="ml-1 text-[length:var(--fs-caption)] font-semibold text-[var(--ink-soft)]">(no ar)</span>
            </span>
            <span class="text-[length:var(--fs-caption)] text-[var(--ink-soft)]">{{ SITE_LAYOUT_RESUMO[l] }}</span>
          </label>
          <!--
            Aba nova com `?layout=`: o site desenha o layout pedido sem gravar nada (ver
            `layoutDaPrevia`), e a pílula "Prévia" avisa que não está publicado. Mesmo domínio
            do painel, então abre o site desta imobiliária.
          -->
          <a
            v-if="layoutSalvo !== l"
            :href="`/?layout=${l}`"
            target="_blank"
            rel="noopener"
            class="mx-3 mb-3 inline-flex min-h-9 items-center self-start rounded-[8px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-label)] font-semibold text-[var(--ink)] no-underline hover:bg-[var(--paper-2)]"
            :data-testid="`cfg-layout-previa-${l}`"
          >
            Ver prévia<span class="sr-only"> do layout {{ SITE_LAYOUT_LABELS[l] }} (abre em nova aba)</span>
          </a>
        </div>
      </div>
    </fieldset>
    <p v-if="erroLayout" role="alert" class="m-0 mt-3 font-semibold text-[var(--danger)]" data-testid="cfg-layout-erro">{{ erroLayout }}</p>
    <button
      type="button"
      class="mt-3 min-h-11 cursor-pointer rounded-[10px] bg-[var(--gestao-amarelo)] px-5 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
      :disabled="salvandoLayout || layout === layoutSalvo"
      data-testid="cfg-layout-salvar"
      @click="salvarLayout"
    >
      {{ salvandoLayout ? 'Aplicando…' : 'Aplicar layout' }}
    </button>
  </section>
  </div>
</template>
