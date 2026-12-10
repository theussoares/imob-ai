<script setup lang="ts">
import type { LocacaoProprietario } from '~~/shared/models/portal-gestao'
import { extratoRepasses, mesesDoProprietario, proximoRepasse, ROTULO_SITUACAO_PROPRIETARIO, SIMBOLO_SITUACAO_PROPRIETARIO, valorDoRepasse } from '~~/shared/utils/portal-financeiro'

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
const proximo = computed(() => proximoRepasse(props.locacao.repasses))

/** «Repassado em dd/mm»: sem ano, que o mês do repasse já dá. Sem data gravada, só «Repassado». O símbolo fica no template, em `aria-hidden`. */
const rotuloFeito = (data: string | null | undefined) => (data ? `Repassado em ${dataBR(data).slice(0, 5)}` : 'Repassado')
</script>

<template>
  <div class="ext">
    <!-- Sem repasse nenhum o cartão não aparece: «Próximo repasse» sem valor nem mês seria um cartão vazio. Sem
         pendente o cartão mostra o último feito, e chamá-lo de «próximo» faria o proprietário esperar dinheiro de novo. -->
    <section v-if="proximo" class="ext-prox" aria-labelledby="ext-prox">
      <div class="ext-prox-topo">
        <h2 id="ext-prox">{{ proximo.pendente ? 'Próximo repasse' : 'Último repasse' }}</h2>
        <span :class="['sit', proximo.pendente ? 'sit-pend' : 'sit-feito']"><span aria-hidden="true">{{ proximo.pendente ? '↑' : '✓' }}</span> {{ proximo.pendente ? 'A repassar' : rotuloFeito(proximo.repasse.data) }}</span>
      </div>
      <p class="ext-prox-valor">{{ dinheiroQuebraNoCifrao(valorDoRepasse(proximo.repasse)) }}</p>
      <p class="ext-prox-mes">Aluguel de {{ mesPorExtenso(proximo.repasse.competencia) }}</p>
      <p class="ext-prox-conta">Aluguel {{ dinheiroBR(proximo.repasse.aluguel) }} − taxa de administração {{ locacao.taxaPct.toLocaleString('pt-BR') }}% ({{ dinheiroBR(proximo.repasse.taxa) }})</p>
    </section>

    <section class="ext-bloco" aria-labelledby="ext-rep">
      <h2 id="ext-rep">Repasses</h2>
      <p class="ext-sub">Aluguel menos a taxa de administração de {{ locacao.taxaPct.toLocaleString('pt-BR') }}%.</p>
      <p v-if="!repasses.length" class="ext-vazio">Nenhum repasse ainda.</p>
      <ul v-else class="ext-lista">
        <li v-for="r in repasses" :key="r.competencia" class="ext-item">
          <div class="ext-mes">
            <b>{{ tituloDoMes(r.competencia) }}</b>
            <small>Aluguel {{ dinheiroBR(r.aluguel) }} · taxa {{ dinheiroBR(r.taxa) }}</small>
          </div>
          <div class="ext-valor">
            <b>{{ dinheiroBR(valorDoRepasse(r)) }}</b>
            <span :class="['sit', r.feito ? 'sit-feito' : 'sit-pend']"><span aria-hidden="true">{{ r.feito ? '✓' : '↑' }}</span> {{ r.feito ? rotuloFeito(r.data) : 'A repassar' }}</span>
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
            <b>{{ tituloDoMes(m.competencia) }}</b>
            <small>Vencimento {{ dataBR(m.vencimento) }}</small>
          </div>
          <div class="ext-valor">
            <b>{{ dinheiroBR(m.valor) }}</b>
            <span :class="['sit', `sit-${m.situacao}`]"><span aria-hidden="true">{{ SIMBOLO_SITUACAO_PROPRIETARIO[m.situacao] }}</span> {{ ROTULO_SITUACAO_PROPRIETARIO[m.situacao] }}</span>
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
.ext-prox {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.ext-prox-topo {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
}
.ext-prox h2 {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 800;
}
.ext-prox p {
  margin: 0;
}
.ext-prox-valor {
  margin-top: 10px;
  /* Encolhe com a tela: a 188 px (fonte a 200% num celular de 375) o display não cabe. O valor quebra só depois
     do «R$» (`dinheiroQuebraNoCifrao`), nunca entre dígitos, então o número inteiro tem de caber nos 120 px do
     cartão. O piso é 20 px e não o título (22): «12.345,67» a 22 px dá uns 115 px pela medida de «2.552,50»,
     apertado demais com as fontes mais largas dos temas; a 20 px sobra folga. */
  font-size: clamp(20px, 9vw, var(--fs-display));
  font-weight: 800;
  line-height: 1.1;
}
.ext-prox-mes {
  margin-top: 4px;
  font-size: var(--fs-ui);
  font-weight: 600;
}
.ext-prox-conta {
  margin-top: 4px;
  font-size: var(--fs-label);
  color: var(--ink-soft);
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
  /* Quando a linha quebra (a 375 px já quebra), o valor continua à direita em vez de cair sob o mês. */
  margin-left: auto;
  align-items: flex-end;
  gap: 4px;
}
.ext-mes small {
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.sit {
  padding: 2px 10px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink-soft);
  font-size: var(--fs-caption);
  font-weight: 700;
}
/* Neutro com borda, nunca o amarelo da marca: ele é só da barra de ação e do «Enviar» do comprovante. */
.sit-pend,
.sit-aberta {
  border: 1px solid var(--line-2);
  background: var(--paper);
  color: var(--ink);
}
.sit-atrasada {
  background: var(--danger-ghost);
  color: var(--danger);
}
</style>
