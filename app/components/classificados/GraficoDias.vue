<script setup lang="ts">
/**
 * Gráfico de linhas por dia, em SVG à mão: o painel não ganha dependência por causa de uma série de 7 ou 30 pontos.
 *
 * O que torna isto legível sem cor: cada série tem traçado próprio (cheio, tracejado, pontilhado) e marcador próprio,
 * e a mesma informação vai numa tabela para leitor de tela (o SVG é decorativo, `aria-hidden`). A escala é única
 * para todas as séries; séries de ordens de grandeza muito diferentes (aparições x cliques) pedem gráficos separados,
 * e quem usa decide isso.
 */
const props = defineProps<{
  serie: { dia: string; valores: Record<string, number> }[]
  series: { chave: string; rotulo: string }[]
  /** Frase que descreve o gráfico ao leitor de tela (a legenda da tabela). */
  descricao?: string
}>()

const L = 600
const A = 200
const M = { e: 34, d: 10, t: 12, b: 24 }
// Cores por variável, com o visual do /anunciar como reserva: o mesmo gráfico vive no painel do anunciante (fundo
// creme) e no /gestao, que tem tema escuro. Com as cores fixas, no escuro a série principal saía em café sobre quase
// preto (invisível) e a grade em creme forte; quem dá as cores do /gestao é `.an-gestao` (classificados-an.css).
const ESTILOS = [
  { cor: 'var(--an-graf-1, var(--an-primary, #2b2420))', tracejado: '', marcador: 'c' },
  { cor: 'var(--an-graf-2, #8a5a00)', tracejado: '6 4', marcador: 'q' },
  { cor: 'var(--an-graf-3, #2e7d4f)', tracejado: '2 3', marcador: 't' },
] as const

const maximo = computed(() => {
  const m = Math.max(0, ...props.serie.flatMap((p) => props.series.map((s) => p.valores[s.chave] ?? 0)))
  // Teto "redondo" para o eixo não terminar em 7 ou 13: o menor de 1/2/5 x 10^n que cobre o maior valor.
  if (m <= 4) return 4
  const pot = 10 ** Math.floor(Math.log10(m))
  return [1, 2, 5, 10].map((f) => f * pot).find((v) => v >= m)!
})

const x = (i: number) => M.e + (props.serie.length <= 1 ? (L - M.e - M.d) / 2 : (i * (L - M.e - M.d)) / (props.serie.length - 1))
const y = (v: number) => A - M.b - (v / maximo.value) * (A - M.t - M.b)

const linhas = computed(() =>
  props.series.map((s, k) => ({
    ...s,
    estilo: ESTILOS[k % ESTILOS.length]!,
    pontos: props.serie.map((p, i) => ({ x: x(i), y: y(p.valores[s.chave] ?? 0), v: p.valores[s.chave] ?? 0 })),
  })),
)
const pontosEmTexto = (l: { pontos: { x: number; y: number }[] }) => l.pontos.map((p) => `${p.x},${p.y}`).join(' ')

const marcasY = computed(() => [0, 0.5, 1].map((f) => ({ v: Math.round(maximo.value * f), y: y(maximo.value * f) })))

/** AAAA-MM-DD -> dd/mm, sem passar por `Date` (que leria o dia em UTC e mostraria o anterior no fuso de Brasília). */
const curto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`
const marcasX = computed(() => {
  const n = props.serie.length
  if (!n) return []
  const idx = n === 1 ? [0] : [...new Set([0, Math.floor((n - 1) / 2), n - 1])]
  return idx.map((i) => ({ x: x(i), t: curto(props.serie[i]!.dia) }))
})
</script>

<template>
  <figure class="an-graf">
    <ul class="an-graf-leg">
      <li v-for="l in linhas" :key="l.chave">
        <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true"><line x1="0" y1="5" x2="28" y2="5" :stroke="l.estilo.cor" stroke-width="2.5" :stroke-dasharray="l.estilo.tracejado || undefined" /></svg>
        {{ l.rotulo }}
      </li>
    </ul>

    <svg :viewBox="`0 0 ${L} ${A}`" class="an-graf-svg" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid meet">
      <g>
        <line v-for="m in marcasY" :key="m.v" :x1="M.e" :x2="L - M.d" :y1="m.y" :y2="m.y" stroke="var(--an-line, #e6dccb)" stroke-width="1" />
        <text v-for="m in marcasY" :key="`t${m.v}`" :x="M.e - 6" :y="m.y + 4" text-anchor="end" class="an-graf-txt">{{ m.v }}</text>
        <text v-for="m in marcasX" :key="m.t" :x="m.x" :y="A - 6" text-anchor="middle" class="an-graf-txt">{{ m.t }}</text>
      </g>
      <g v-for="l in linhas" :key="l.chave">
        <polyline :points="pontosEmTexto(l)" fill="none" :stroke="l.estilo.cor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" :stroke-dasharray="l.estilo.tracejado || undefined" />
        <template v-if="serie.length <= 31">
          <template v-for="(p, i) in l.pontos" :key="i">
            <circle v-if="l.estilo.marcador === 'c'" :cx="p.x" :cy="p.y" r="3.2" :fill="l.estilo.cor" />
            <rect v-else-if="l.estilo.marcador === 'q'" :x="p.x - 3" :y="p.y - 3" width="6" height="6" :fill="l.estilo.cor" />
            <path v-else :d="`M${p.x} ${p.y - 4} L${p.x + 4} ${p.y + 3} L${p.x - 4} ${p.y + 3} Z`" :fill="l.estilo.cor" />
          </template>
        </template>
      </g>
    </svg>

    <table class="an-sr">
      <caption>{{ descricao || 'Valores por dia' }}</caption>
      <thead>
        <tr><th scope="col">Dia</th><th v-for="s in series" :key="s.chave" scope="col">{{ s.rotulo }}</th></tr>
      </thead>
      <tbody>
        <tr v-for="p in serie" :key="p.dia">
          <th scope="row">{{ curto(p.dia) }}</th>
          <td v-for="s in series" :key="s.chave">{{ p.valores[s.chave] ?? 0 }}</td>
        </tr>
      </tbody>
    </table>
  </figure>
</template>

<style>
.an-graf {
  position: relative; /* âncora da tabela só para leitor de tela (`.an-sr` é absoluta) */
  margin: 0;
}
.an-graf-svg {
  display: block;
  width: 100%;
  height: auto;
}
.an-graf-txt {
  font-size: 11px;
  fill: var(--an-ink3, #6b6158);
}
.an-graf-leg {
  list-style: none;
  margin: 0 0 6px;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  font-size: 13px;
  color: var(--an-ink2, #4a4039);
}
.an-graf-leg li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.an-sr {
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
</style>
