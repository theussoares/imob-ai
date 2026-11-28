<script setup lang="ts">
import type { LocacaoProprietario } from '~~/shared/models/portal-gestao'
import { extratoRepasses, mesesDoProprietario, ROTULO_SITUACAO_PROPRIETARIO, valorDoRepasse } from '~~/shared/utils/portal-financeiro'

/**
 * Financeiro do proprietário: o que ele recebeu (ou vai receber) por mês e, ao lado, se o inquilino pagou.
 *
 * Os dois ficam separados, e não numa linha só, porque o mês do aluguel pago e o mês do repasse não andam
 * juntos: o aluguel de outubro pago em 3/11 é repassado em novembro, e uma linha única diria «outubro: pago,
 * não repassado» como se fosse falha. A situação do mês mostra só pago/em aberto/em atraso, sem valores do
 * inquilino (multa, juros, o que ele pagou): isso é do inquilino, não do proprietário.
 */
const props = defineProps<{ locacao: LocacaoProprietario }>()

const repasses = computed(() => extratoRepasses(props.locacao.repasses))
const meses = computed(() => mesesDoProprietario(props.locacao.cobrancas))
</script>

<template>
  <div class="ext">
    <section class="ext-bloco" aria-labelledby="ext-rep">
      <h2 id="ext-rep">Repasses</h2>
      <p class="ext-sub">Aluguel menos a taxa de administração de {{ locacao.taxaPct.toLocaleString('pt-BR') }}%.</p>
      <p v-if="!repasses.length" class="ext-vazio">Nenhum repasse ainda.</p>
      <ul v-else class="ext-lista">
        <li v-for="r in repasses" :key="r.competencia" class="ext-item">
          <div class="ext-mes">
            <b>{{ mesPorExtenso(r.competencia) }}</b>
            <small>Aluguel {{ dinheiroBR(r.aluguel) }} · taxa {{ dinheiroBR(r.taxa) }}</small>
          </div>
          <div class="ext-valor">
            <b>{{ dinheiroBR(valorDoRepasse(r)) }}</b>
            <span :class="['sit', r.feito ? 'sit-feito' : 'sit-pend']">{{ r.feito ? `Repassado${r.data ? ` em ${dataBR(r.data)}` : ''}` : 'A repassar' }}</span>
          </div>
        </li>
      </ul>
    </section>

    <section class="ext-bloco" aria-labelledby="ext-mes">
      <h2 id="ext-mes">Aluguel do inquilino</h2>
      <p class="ext-sub">Se o aluguel de cada mês já foi pago à imobiliária.</p>
      <p v-if="!meses.length" class="ext-vazio">Nenhuma cobrança ainda.</p>
      <ul v-else class="ext-lista">
        <li v-for="m in meses" :key="m.id" class="ext-item">
          <div class="ext-mes">
            <b>{{ mesPorExtenso(m.competencia) }}</b>
            <small>Vencimento {{ dataBR(m.vencimento) }}</small>
          </div>
          <div class="ext-valor">
            <b>{{ dinheiroBR(m.valor) }}</b>
            <span :class="['sit', `sit-${m.situacao}`]">{{ ROTULO_SITUACAO_PROPRIETARIO[m.situacao] }}</span>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.ext {
  display: grid;
  gap: 20px;
}
.ext-bloco {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.ext-bloco h2 {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 800;
}
.ext-sub {
  margin: 4px 0 12px;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.ext-vazio {
  margin: 0;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.ext-lista {
  margin: 0;
  padding: 0;
  list-style: none;
}
.ext-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 16px;
  padding: 12px 0;
  border-top: 1px solid var(--line);
}
.ext-item:first-child {
  border-top: 0;
}
.ext-mes,
.ext-valor {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.ext-valor {
  align-items: flex-end;
  gap: 4px;
}
.ext-mes b {
  text-transform: capitalize;
}
.ext-mes small {
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.sit {
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink-soft);
  font-size: var(--fs-caption);
  font-weight: 700;
  white-space: nowrap;
}
.sit-pend,
.sit-aberta {
  background: var(--brand-ghost);
  color: var(--ink);
}
.sit-atrasada {
  background: var(--danger-ghost);
  color: var(--danger);
}
</style>
