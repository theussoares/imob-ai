<script setup lang="ts">
import { brl } from '../../../domain/acoes-processo'
import {
  FINALIDADES,
  PRODUTOS,
  ROTULO_PRODUTO,
  ROTULO_STATUS_CONSULTA,
  rotuloResultado,
  temResultado,
  type ConsultaFeita,
  type Finalidade,
  type Produto,
  type SituacaoConsulta,
} from '../../../domain/consulta'
import { CONSULTA_RETENCAO_MESES } from '~~/shared/models/consulta'

// Rota estática: vence `[secao].vue`. A guarda do middleware já barra quem não tem `consulta`.
definePageMeta({ layout: 'gestao', middleware: 'gestao' })
useHead({ title: 'Consulta cadastral · Gestão' })

const store = useGestaoStore()
await store.carregar(false, ['base', 'vendas', 'locacoes', 'consultas'])

const produto = ref<Produto>(28)
const documento = ref('')
const finalidade = ref<Finalidade | ''>('')
const contratoId = ref('')
const erro = ref('')
const resultado = ref<ConsultaFeita | null>(null)
/** «Já consultado»: a consulta existente, enquanto a pessoa decide entre usar ou pagar outra. */
const existente = ref<ConsultaFeita | null>(null)
// O aviso vale para o documento e o produto em que apareceu. Trocar o campo com ele aberto
// faria «nova avaliação» pagar pelo documento novo sem checá-lo, e «usar a consulta» mostrar
// o resultado do anterior — a máscara esconde o miolo, a troca passaria despercebida.
watch([documento, produto], () => {
  existente.value = null
})
// Trava o botão durante a chamada: um segundo clique seria uma segunda consulta paga.
const consultando = ref(false)

const contratos = computed(() => [
  ...store.visiveis.value.map((p) => ({ id: p.id, rotulo: `${p.id} · venda · ${p.imovel}` })),
  ...store.locacoesVisiveis.value.map((l) => ({ id: l.id, rotulo: `${l.id} · locação · ${l.imovel}` })),
])

function mostrar(c: ConsultaFeita) {
  erro.value = ''
  existente.value = null
  resultado.value = c
  // O documento digitado não fica na tela depois da consulta: só a versão mascarada do histórico.
  documento.value = ''
}

async function consultar(confirmarNova = false) {
  if (consultando.value) return
  consultando.value = true
  const r = await store.consultar({ documento: documento.value, finalidade: finalidade.value, contratoId: contratoId.value || null, produto: produto.value, confirmarNova })
  consultando.value = false
  if (r.ok) return mostrar(r.consulta)
  resultado.value = null
  if (r.consultaExistente) {
    erro.value = ''
    existente.value = r.consultaExistente
    return
  }
  erro.value = r.erro
}

async function usarExistente() {
  if (!existente.value || !finalidade.value || consultando.value) return
  consultando.value = true
  const r = await store.reutilizarConsulta(existente.value.id, { finalidade: finalidade.value, contratoId: contratoId.value || null })
  consultando.value = false
  if (r.ok) return mostrar(r.consulta)
  erro.value = r.erro
}

const showResultado = computed(() => !!resultado.value && temResultado(resultado.value))
const CLASSE_SITUACAO: Record<SituacaoConsulta, string> = { 'com-restricoes': 'text-[#7f1d1d]', 'sem-restricoes': 'text-[#064e3b]' }
// Sem situação (erro, timeout, expurgada) o rótulo é o status da chamada, na cor do texto.
const classeSituacao = computed(() => (resultado.value?.situacao ? CLASSE_SITUACAO[resultado.value.situacao] : ''))

/** `dd/mm/aaaa hh:mm` → `dd/mm/aaaa` */
const soData = (quando: string) => quando.split(' ')[0]
const dia = (iso: string) => iso.split('-').reverse().join('/')
const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const rotulo = '[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold'
const card = 'rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4 shadow-[0_1px_2px_rgba(20,22,26,0.05)] md:p-5'
const th = 'px-3 py-2 text-left text-[length:var(--fs-caption)] font-bold text-[var(--ink-soft)]'
const td = 'px-3 py-2 align-top text-[length:var(--fs-ui)]'
</script>

<template>
  <div class="flex flex-col gap-4">
    <header>
      <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Consulta cadastral</h1>
      <p class="mt-1 text-[var(--ink-soft)]">Verifique restrições de crédito de locatário, comprador ou fiador.</p>
    </header>

    <p v-if="!store.http" class="m-0 rounded-xl border-2 border-dashed border-[var(--accent)] p-3 text-[length:var(--fs-label)]" data-testid="consulta-aviso-simulada">
      <strong class="text-[var(--accent)]">Demonstração:</strong> o resultado é simulado, com dados de exemplo. No painel da
      imobiliária a consulta é feita na Rede Busca e é cobrada por ela.
    </p>

    <form :class="card" class="[display:grid] gap-3 md:grid-cols-[1fr_14rem]" novalidate @submit.prevent="consultar()">
      <fieldset class="m-0 border-0 p-0 md:col-span-2">
        <legend :class="rotulo">Produto</legend>
        <div class="flex flex-wrap gap-4">
          <label v-for="p in PRODUTOS" :key="p" class="flex min-h-11 cursor-pointer items-center gap-2" :data-testid="`consulta-produto-${p}`">
            <input v-model="produto" type="radio" name="produto" :value="p" />
            {{ ROTULO_PRODUTO[p] }}
          </label>
        </div>
      </fieldset>
      <label :class="rotulo">CPF ou CNPJ
        <input v-model="documento" :class="campo" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" data-testid="consulta-documento" />
      </label>
      <label :class="rotulo">Finalidade
        <select v-model="finalidade" :class="campo" data-testid="consulta-finalidade">
          <option value="" disabled>Escolha…</option>
          <option v-for="f in FINALIDADES" :key="f" :value="f">{{ f }}</option>
        </select>
      </label>
      <label :class="rotulo" class="md:col-span-2">Contrato relacionado (opcional)
        <select v-model="contratoId" :class="campo" data-testid="consulta-contrato">
          <option value="">Nenhum</option>
          <option v-for="c in contratos" :key="c.id" :value="c.id">{{ c.rotulo }}</option>
        </select>
      </label>
      <p v-if="erro" role="alert" class="m-0 font-semibold text-[var(--danger)] md:col-span-2" data-testid="consulta-erro">{{ erro }}</p>

      <div v-if="existente" role="alertdialog" aria-labelledby="ja-consultado" class="rounded-xl border-2 border-[var(--accent)] p-3 md:col-span-2" data-testid="consulta-ja-feita">
        <p id="ja-consultado" class="m-0 font-semibold">
          Este documento já foi consultado em {{ soData(existente.quando) }} por {{ existente.quem }}
          <template v-if="existente.produto">({{ ROTULO_PRODUTO[existente.produto] }})</template>.
        </p>
        <p class="m-0 mt-1 text-[var(--ink-soft)]">Uma nova consulta é cobrada pela Rede Busca.</p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button type="button" class="min-h-11 cursor-pointer rounded-[10px] bg-[var(--gestao-amarelo)] px-4 font-bold text-[var(--brand)] hover:opacity-90 disabled:opacity-50" :disabled="consultando || !finalidade" data-testid="consulta-usar-existente" @click="usarExistente">
            Usar a consulta de {{ soData(existente.quando) }}
          </button>
          <button type="button" class="min-h-11 cursor-pointer rounded-[10px] border border-[var(--line-2)] px-4 font-bold hover:bg-[var(--paper-2)] disabled:opacity-50" :disabled="consultando" data-testid="consulta-nova-paga" @click="consultar(true)">
            Fazer nova avaliação (paga)
          </button>
        </div>
      </div>

      <div v-else class="md:col-span-2">
        <button type="submit" class="min-h-11 cursor-pointer rounded-[10px] bg-[var(--gestao-amarelo)] px-5 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50" :disabled="consultando" data-testid="consulta-enviar">
          {{ consultando ? 'Consultando…' : 'Consultar' }}
        </button>
      </div>
    </form>

    <section v-if="resultado" :class="card" class="[display:grid] gap-3" aria-labelledby="res-titulo" data-testid="consulta-resultado">
      <h2 id="res-titulo" class="m-0 text-[length:var(--fs-title-sm)] font-bold">
        {{ resultado.documentoMascarado }}<template v-if="resultado.produto"> · {{ ROTULO_PRODUTO[resultado.produto] }}</template> ·
        <span :class="classeSituacao" data-testid="consulta-situacao">
          {{ rotuloResultado(resultado) }}
        </span>
      </h2>
      <template v-if="showResultado">
        <p v-if="resultado.score !== null" class="m-0 text-[var(--ink-soft)]">
          Pontuação<template v-if="resultado.simulada"> de exemplo</template>: <strong class="text-[var(--ink)]" data-testid="consulta-score">{{ resultado.score }}</strong> de 1000.
        </p>
        <ul v-if="resultado.restricoes.length" class="m-0 flex list-none flex-col gap-2 p-0" data-testid="consulta-restricoes">
          <!-- Sem a fonte (SPC/Serasa): a Rede Busca ainda não informou a origem dos dados. -->
          <li v-for="(r, i) in resultado.restricoes" :key="i" class="rounded-xl border border-[var(--line)] p-3">
            {{ r.credor }} · {{ brl(r.valor) }} · desde {{ dia(r.desde) }}
          </li>
        </ul>
        <p v-else class="m-0 text-[var(--ink-soft)]">Nenhuma restrição encontrada.</p>
      </template>
      <p v-else-if="resultado.expurgada" class="m-0 text-[var(--ink-soft)]">Resultado apagado após {{ CONSULTA_RETENCAO_MESES }} meses (LGPD).</p>
      <p v-else class="m-0 font-semibold" data-testid="consulta-mensagem">{{ resultado.mensagem ?? ROTULO_STATUS_CONSULTA[resultado.status] }}</p>
    </section>

    <section :class="card" aria-labelledby="hist-consultas">
      <h2 id="hist-consultas" class="m-0 mb-3 text-[length:var(--fs-title-sm)] font-bold">Consultas feitas ({{ store.consultas.value.length }})</h2>
      <p v-if="!store.consultas.value.length" class="m-0 text-[var(--ink-soft)]" data-testid="consulta-vazio">Nenhuma consulta feita ainda.</p>
      <div v-else class="overflow-x-auto">
        <table class="w-full border-collapse" data-testid="consulta-historico">
          <caption class="sr-only">Histórico de consultas, da mais recente à mais antiga</caption>
          <thead>
            <tr>
              <th :class="th">Quando</th>
              <th :class="th">Documento</th>
              <th :class="th">Produto</th>
              <th :class="th">Finalidade</th>
              <th :class="th">Resultado</th>
              <th :class="th">Quem</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in store.consultas.value" :key="c.id" class="border-t border-[var(--line)]" data-testid="consulta-linha">
              <td :class="td" class="whitespace-nowrap">{{ c.quando }}</td>
              <td :class="td">{{ c.documentoMascarado }}<div v-if="c.contratoId" class="text-[length:var(--fs-caption)] text-[var(--ink-soft)]">{{ c.contratoId }}</div></td>
              <td :class="td">{{ c.produto ? ROTULO_PRODUTO[c.produto] : '—' }}</td>
              <td :class="td">{{ c.finalidade }}</td>
              <td :class="td" class="font-bold">
                {{ rotuloResultado(c) }}
                <div v-if="c.expurgada" class="text-[length:var(--fs-caption)] font-normal text-[var(--ink-soft)]">resultado apagado após {{ CONSULTA_RETENCAO_MESES }} meses (LGPD)</div>
                <div v-else-if="c.faturavel === 'indefinido'" class="text-[length:var(--fs-caption)] font-normal text-[var(--ink-soft)]">pode ter sido cobrada: conferir</div>
              </td>
              <td :class="td">{{ c.quem }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
