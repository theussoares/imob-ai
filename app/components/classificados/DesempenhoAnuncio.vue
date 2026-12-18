<script setup lang="ts">
import { DIAS_DO_PAINEL, type DesempenhoAnuncio, type DiasDoPainel } from '~~/shared/models/classificados'

/**
 * Desempenho de UM anúncio para o dono: quantas vezes apareceu, foi aberto e teve clique no WhatsApp, e de onde
 * vieram as aberturas. Tudo agregado: o endpoint não devolve nenhuma linha por visitante, e esta tela não tenta
 * reconstruir quem foi. O número do WhatsApp de quem clicou nem existe aqui.
 */
const props = defineProps<{ propertyId: string }>()

const dias = ref<DiasDoPainel>(7)
const dados = ref<DesempenhoAnuncio | null>(null)
const carregando = ref(true)
const erro = ref('')
let pedido = 0

async function carregar() {
  const meu = ++pedido
  carregando.value = true
  erro.value = ''
  try {
    const r = await anuncianteFetch<DesempenhoAnuncio>(`/api/classificados/anuncios/${props.propertyId}/desempenho`, { query: { dias: dias.value } })
    if (meu === pedido) dados.value = r
  } catch (e) {
    if (meu === pedido) erro.value = mensagemDoErro(e, 'Não foi possível carregar o desempenho agora.')
  } finally {
    if (meu === pedido) carregando.value = false
  }
}

watch(dias, carregar)
onMounted(carregar)

const pct = (f: number) => `${(Math.round(f * 1000) / 10).toLocaleString('pt-BR')}%`
const vazio = computed(() => !!dados.value && dados.value.aparicoes + dados.value.aberturas + dados.value.cliques === 0)

const serieAparicoes = computed(() => (dados.value?.porDia ?? []).map((d) => ({ dia: d.dia, valores: { aparicoes: d.aparicoes } })))
const serieAcoes = computed(() => (dados.value?.porDia ?? []).map((d) => ({ dia: d.dia, valores: { aberturas: d.aberturas, cliques: d.cliques } })))
const ORIGEM_ROTULO: Record<string, string> = { direto: 'Direto (sem origem)' }
</script>

<template>
  <section class="an-card an-desemp" aria-labelledby="titulo-desemp">
    <div class="an-desemp-topo">
      <h2 id="titulo-desemp" class="an-h2">Desempenho do anúncio</h2>
      <div class="an-desemp-periodo" role="group" aria-label="Período">
        <button v-for="d in DIAS_DO_PAINEL" :key="d" type="button" :aria-pressed="dias === d" :class="{ 'an-ativo': dias === d }" @click="dias = d">
          {{ d }} dias
        </button>
      </div>
    </div>

    <p v-if="carregando && !dados" class="an-dica" role="status">Carregando…</p>
    <div v-else-if="erro" class="an-caixa an-caixa-erro" role="alert">
      <p>{{ erro }}</p>
      <button type="button" class="an-btn an-btn-contorno" style="margin-top: 10px" @click="carregar">Tentar de novo</button>
    </div>

    <template v-else-if="dados">
      <p v-if="vazio" class="an-vazio">Ainda não há dados neste período. Assim que o anúncio estiver no ar e receber visitas, os números aparecem aqui.</p>
      <template v-else>
        <dl class="an-desemp-nums" :aria-busy="carregando">
          <div><dt>Apareceu nas buscas</dt><dd>{{ dados.aparicoes.toLocaleString('pt-BR') }}</dd></div>
          <div><dt>Foi aberto</dt><dd>{{ dados.aberturas.toLocaleString('pt-BR') }}</dd><dd class="an-dica">{{ pct(dados.taxaAbertura) }} de quem viu abriu</dd></div>
          <div><dt>Cliques no WhatsApp</dt><dd>{{ dados.cliques.toLocaleString('pt-BR') }}</dd><dd class="an-dica">{{ pct(dados.taxaClique) }} de quem abriu chamou</dd></div>
        </dl>

        <h3 class="an-h3">Aparições por dia</h3>
        <ClassificadosGraficoDias :serie="serieAparicoes" :series="[{ chave: 'aparicoes', rotulo: 'Aparições' }]" :descricao="`Aparições por dia nos últimos ${dias} dias`" />

        <h3 class="an-h3">Aberturas e cliques por dia</h3>
        <ClassificadosGraficoDias :serie="serieAcoes" :series="[{ chave: 'aberturas', rotulo: 'Aberturas' }, { chave: 'cliques', rotulo: 'Cliques no WhatsApp' }]" :descricao="`Aberturas e cliques no WhatsApp por dia nos últimos ${dias} dias`" />

        <template v-if="dados.origens.length">
          <h3 class="an-h3">De onde vieram as aberturas</h3>
          <ul class="an-desemp-origens">
            <li v-for="o in dados.origens" :key="o.origem">
              <span>{{ ORIGEM_ROTULO[o.origem] ?? o.origem }}</span>
              <span class="an-desemp-barra" aria-hidden="true"><i :style="{ width: `${Math.min(o.pct, 100)}%` }" /></span>
              <b>{{ o.pct.toLocaleString('pt-BR') }}%</b>
            </li>
          </ul>
        </template>
      </template>
    </template>
  </section>
</template>

<style>
.an-desemp-topo {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.an-desemp-periodo {
  display: inline-flex;
  border: 1px solid var(--an-line2);
  border-radius: 10px;
  overflow: hidden;
}
.an-desemp-periodo button {
  min-height: 40px;
  padding: 0 14px;
  border: 0;
  background: #fff;
  color: var(--an-ink);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}
.an-desemp-periodo .an-ativo {
  background: var(--an-primary);
  color: #fff;
  font-weight: 700;
}
.an-desemp-nums {
  display: grid;
  gap: 10px;
  margin: 14px 0;
}
.an-desemp-nums > div {
  padding: 12px;
  border: 1px solid var(--an-line);
  border-radius: 10px;
}
.an-desemp-nums dt {
  font-size: 13px;
  color: var(--an-ink2);
}
.an-desemp-nums dd {
  margin: 0;
  font-size: 24px;
  font-weight: 800;
}
.an-desemp-nums dd.an-dica {
  margin: 2px 0 0;
  font-size: 13px;
  font-weight: 400;
}
.an-h3 {
  margin: 18px 0 6px;
  font-size: 15px;
  font-weight: 700;
}
.an-desemp-origens {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
  font-size: 14px;
}
.an-desemp-origens li {
  display: grid;
  grid-template-columns: minmax(80px, 1fr) 2fr auto;
  align-items: center;
  gap: 10px;
}
.an-desemp-barra {
  height: 8px;
  border-radius: 4px;
  background: var(--an-line);
  overflow: hidden;
}
.an-desemp-barra i {
  display: block;
  height: 100%;
  background: var(--an-primary);
}
@media (min-width: 720px) {
  .an-desemp-nums {
    grid-template-columns: repeat(3, 1fr);
  }
}
</style>
