<script setup lang="ts">
import { DIAS_DO_PAINEL, type DiasDoPainel, type PainelClassificados, type SituacaoAnuncio } from '~~/shared/models/classificados'
import { ROTULO_SITUACAO_ANUNCIO } from '~~/shared/utils/classificados-painel'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property-type'

// Painel de metas e tráfego dos classificados. Só agregados: o servidor não devolve visitante nem IP, e a tela
// não tem de onde tirar. Cada bloco aceita faltar (`?.`): uma resposta parcial não derruba a tela inteira.
definePageMeta({ layout: 'gestao', middleware: 'gestao' })
useHead({ title: 'Painel dos classificados · Gestão' })

const api = useGestaoApi()
const dias = ref<DiasDoPainel>(7)
const painel = ref<PainelClassificados | null>(null)
const erro = ref('')
const carregando = ref(true)

let seq = 0
async function carregar() {
  const minha = ++seq
  carregando.value = true
  erro.value = ''
  try {
    const r = await api.get<PainelClassificados>('/api/gestao/classificados/painel', { dias: dias.value })
    if (minha === seq) painel.value = r
  } catch (e) {
    if (minha === seq) erro.value = (e as Error).message || 'Não foi possível carregar o painel.'
  } finally {
    if (minha === seq) carregando.value = false
  }
}
onMounted(carregar)
watch(dias, carregar)

const metas = computed(() => painel.value?.metas ?? null)
const dataLancamento = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
// Sem `lancadoEm` as metas não têm de onde contar: o alerta diz isso em vez de mostrar «0 de 30» como se fosse resultado.
const semLancamento = computed(() => !!metas.value && !metas.value.lancadoEm)
const detalheMeta = computed(() => (metas.value?.lancadoEm ? `Desde ${dataLancamento(metas.value.lancadoEm)}` : 'Data de lançamento não definida: as metas ainda não contam.'))

const indicadores = computed(() =>
  metas.value
    ? [
        { chave: 'ativos', rotulo: 'Anúncios ativos', valor: `${metas.value.anunciosAtivos} de ${metas.value.alvo.anunciosAtivos}` },
        { chave: 'sozinhos', rotulo: 'Anunciantes que se cadastraram sozinhos', valor: `${metas.value.anunciantesSozinhos} de ${metas.value.alvo.anunciantesSozinhos}` },
        { chave: 'cliques', rotulo: 'Cliques no WhatsApp', valor: `${metas.value.cliquesWhatsapp} de ${metas.value.alvo.cliquesWhatsapp}` },
      ]
    : [],
)

const SERIES = [
  { chave: 'visitantes', rotulo: 'Visitantes' },
  { chave: 'buscas', rotulo: 'Buscas' },
  { chave: 'cliques', rotulo: 'Cliques no WhatsApp' },
]
const serie = computed(() => (painel.value?.porDia ?? []).map((p) => ({ dia: p.dia, valores: { visitantes: p.visitantes, buscas: p.buscas, cliques: p.cliques } })))

const SITUACOES: SituacaoAnuncio[] = ['em_analise', 'no_ar', 'fora_do_ar', 'recusado', 'encerrado']

/** Filtro de busca sem resultado em uma frase («aluguel · Casa · Centro · até R$ …»). */
function descreverFiltros(f: PainelClassificados['semResultado'][number]['filtros']): string {
  const partes = [
    f.purpose === 'aluguel' ? 'Aluguel' : f.purpose === 'venda' ? 'Venda' : '',
    f.type ? PROPERTY_TYPE_LABELS[f.type] : '',
    f.neighborhood ?? '',
    f.precoMax ? `até R$ ${f.precoMax.toLocaleString('pt-BR')}` : '',
    f.quartosMin ? `${f.quartosMin}+ quartos` : '',
  ].filter(Boolean)
  return partes.join(' · ') || 'Sem filtro'
}

const th = 'px-3 py-2 text-left text-[13px] font-bold text-[var(--ink-soft)]'
const td = 'px-3 py-2 text-[length:var(--fs-ui)]'
const quadro = 'overflow-x-auto rounded-[14px] border border-[var(--line)] bg-[var(--paper)]'
const botaoPeriodo = 'inline-flex min-h-11 cursor-pointer items-center rounded-xl border px-4 font-bold'
</script>

<template>
  <section class="[display:grid] gap-4">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Painel dos classificados</h1>
        <p class="mt-1 text-[var(--ink-soft)]">Metas do lançamento e tráfego do site de anúncios de proprietários.</p>
      </div>
      <div class="flex flex-wrap gap-2" role="group" aria-label="Período">
        <button
          v-for="d in DIAS_DO_PAINEL"
          :key="d"
          type="button"
          :class="[botaoPeriodo, dias === d ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]' : 'border-[var(--line-controle)] bg-[var(--paper)] text-[var(--ink)]']"
          :aria-pressed="dias === d"
          :data-testid="`painel-dias-${d}`"
          @click="dias = d"
        >
          {{ d }} dias
        </button>
      </div>
    </header>

    <p v-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]" data-testid="painel-erro">
      {{ erro }}
      <button type="button" class="ml-2 inline-flex min-h-11 cursor-pointer items-center underline" @click="carregar">Tentar de novo</button>
    </p>
    <div v-else-if="carregando && !painel" class="[display:grid] gap-2" aria-busy="true">
      <GestaoSkeletonCard v-for="n in 3" :key="n" />
    </div>

    <template v-else-if="painel">
      <div class="[display:grid] gap-3 md:grid-cols-3" data-testid="painel-metas">
        <GestaoIndicador v-for="i in indicadores" :key="i.chave" :rotulo="i.rotulo" :valor="i.valor" :detalhe="detalheMeta" :alerta="semLancamento" :testid="`painel-meta-${i.chave}`" />
      </div>

      <section class="[display:grid] gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" aria-labelledby="painel-grafico">
        <h2 id="painel-grafico" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Por dia, nos últimos {{ dias }} dias</h2>
        <p v-if="!serie.length" class="m-0 text-[var(--ink-soft)]">Sem movimento no período.</p>
        <!-- `EstiloGestao` dá ao gráfico as cores do tema do painel (claro e escuro); sem ele valiam as do /anunciar. -->
        <ClassificadosEstiloGestao v-else>
          <ClassificadosGraficoDias :serie="serie" :series="SERIES" :descricao="`Visitantes, buscas e cliques no WhatsApp por dia, nos últimos ${dias} dias`" />
        </ClassificadosEstiloGestao>
      </section>

      <div class="[display:grid] gap-4 lg:grid-cols-2">
        <section aria-labelledby="painel-origens" class="[display:grid] content-start gap-2">
          <h2 id="painel-origens" class="m-0 text-[length:var(--fs-title-sm)] font-bold">De onde vem o tráfego</h2>
          <p v-if="!painel.origens?.length" class="m-0 rounded-[14px] border border-dashed border-[var(--line-2)] bg-[var(--paper)] p-4 text-[var(--ink-soft)]">Nenhuma origem registrada no período.</p>
          <div v-else :class="quadro">
            <table class="w-full border-collapse" data-testid="painel-origens">
              <thead><tr><th :class="th">Origem</th><th :class="[th, 'text-right']">Visitantes</th><th :class="[th, 'text-right']">Cliques</th></tr></thead>
              <tbody>
                <tr v-for="o in painel.origens" :key="o.origem" class="border-t border-[var(--line)]">
                  <td :class="td">{{ o.origem }}</td><td :class="[td, 'text-right']">{{ o.visitantes }}</td><td :class="[td, 'text-right']">{{ o.cliques }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="painel-sem-resultado" class="[display:grid] content-start gap-2">
          <h2 id="painel-sem-resultado" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Buscas sem resultado</h2>
          <p v-if="!painel.semResultado?.length" class="m-0 rounded-[14px] border border-dashed border-[var(--line-2)] bg-[var(--paper)] p-4 text-[var(--ink-soft)]">Toda busca do período achou algum anúncio.</p>
          <div v-else :class="quadro">
            <table class="w-full border-collapse" data-testid="painel-sem-resultado">
              <thead><tr><th :class="th">O que procuraram</th><th :class="[th, 'text-right']">Vezes</th></tr></thead>
              <tbody>
                <tr v-for="(b, i) in painel.semResultado" :key="i" class="border-t border-[var(--line)]">
                  <td :class="td">{{ descreverFiltros(b.filtros) }}</td><td :class="[td, 'text-right']">{{ b.vezes }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div class="[display:grid] gap-4 lg:grid-cols-2">
        <section aria-labelledby="painel-funil" class="[display:grid] content-start gap-2">
          <h2 id="painel-funil" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Funil de cadastro</h2>
          <div :class="quadro">
            <table class="w-full border-collapse" data-testid="painel-funil">
              <tbody>
                <tr><th scope="row" :class="[td, 'text-left font-semibold']">Começaram o cadastro</th><td :class="[td, 'text-right']">{{ painel.funilCadastro?.inicio ?? 0 }}</td></tr>
                <tr class="border-t border-[var(--line)]"><th scope="row" :class="[td, 'text-left font-semibold']">Chegaram às fotos</th><td :class="[td, 'text-right']">{{ painel.funilCadastro?.fotos ?? 0 }}</td></tr>
                <tr class="border-t border-[var(--line)]"><th scope="row" :class="[td, 'text-left font-semibold']">Enviaram o anúncio</th><td :class="[td, 'text-right']">{{ painel.funilCadastro?.concluido ?? 0 }}</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="painel-situacoes" class="[display:grid] content-start gap-2">
          <h2 id="painel-situacoes" class="m-0 text-[length:var(--fs-title-sm)] font-bold">Anúncios por situação</h2>
          <div :class="quadro">
            <table class="w-full border-collapse" data-testid="painel-situacoes">
              <tbody>
                <tr v-for="(s, i) in SITUACOES" :key="s" :class="i ? 'border-t border-[var(--line)]' : ''">
                  <th scope="row" :class="[td, 'text-left font-semibold']">{{ ROTULO_SITUACAO_ANUNCIO[s] }}</th><td :class="[td, 'text-right']">{{ painel.situacoes?.[s] ?? 0 }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </template>
  </section>
</template>
