<script setup lang="ts">
import { hojeNoFuso, ROTULO_SITUACAO_CLIENTE } from '~~/shared/utils/portal-financeiro'
import { tituloDaPendencia, type PendenciaInicio } from '~~/shared/utils/portal-inicio'
import { contagemDoPrazo, frasePrazo } from '~~/shared/utils/portal-vistoria'

/**
 * Um item do «O que fazer agora» do Início: a vistoria esperando resposta ou o aluguel em aberto.
 *
 * O cartão só informa; a ação (conferir a vistoria, ver o boleto) é uma só por tela e mora na barra do pé.
 * Alternativa descartada: um botão em cada cartão, como no Financeiro. Com vistoria e atraso juntos seriam dois
 * botões amarelos disputando o primeiro toque, e a ordem que `resumoDoInicio` decide (o prazo da vistoria corre
 * sozinho, o boleto espera) deixaria de valer na tela.
 *
 * O estado vai em símbolo e texto no selo, nunca só na cor: «em atraso» em vermelho some para quem não
 * distingue o vermelho, e é justamente o estado que custa multa.
 *
 * `agora` vem da página: é o mesmo relógio que, na virada do prazo, pede ao servidor o estado novo das
 * vistorias. Um relógio próprio no cartão poderia tirar a contagem antes de a página fazer esse pedido.
 */
const props = defineProps<{ pendencia: PendenciaInicio; agora: Date }>()

const titulo = computed(() => tituloDaPendencia(props.pendencia))

const prazo = computed(() => {
  const p = props.pendencia
  if (p.tipo !== 'vistoria' || !p.vistoria.prazoAte) return null
  // Depois do prazo a contagem é null e fica só a data: quem diz que a vistoria virou aceita é o servidor, que
  // a página consulta de novo nessa hora. Dizer «vencido» aqui seria adivinhar o estado que ele ainda não deu.
  const contagem = contagemDoPrazo(p.vistoria.prazoAte, props.agora)
  const frase = frasePrazo(p.vistoria.prazoAte)
  return contagem ? `${contagem} · ${frase}` : frase
})

const selo = computed(() => {
  const p = props.pendencia
  if (p.tipo === 'vistoria') return { simbolo: '↑', texto: 'Aguardando sua resposta', alerta: false }
  const c = p.cobranca
  if (c.situacao === 'atrasada') return { simbolo: '!', texto: `Em atraso desde ${dataBR(c.vencimento).slice(0, 5)}`, alerta: true }
  if (c.situacao === 'em-conferencia') return { simbolo: '', texto: 'Em conferência', alerta: false }
  // `aberta` dá «Em aberto»; `parcial` leva o rótulo do Financeiro («Parcial») com o mesmo símbolo, porque
  // continua a ser paga, pelo saldo. `paga` não chega aqui: `separarCobrancas` a tira do em aberto.
  return { simbolo: '○', texto: ROTULO_SITUACAO_CLIENTE[c.situacao], alerta: false }
})

/*
 * A `parcial` vencida segue `parcial` no domínio e não cai no selo de atraso; «Vence em» com data passada seria
 * falso. O texto diz «Venceu em», e o selo continua a dizer «Parcial»: o estado não depende de cor.
 */
const vencimento = computed(() => {
  const p = props.pendencia
  if (p.tipo !== 'cobranca') return ''
  const hoje = hojeNoFuso(props.agora)
  const data = dataBR(p.cobranca.vencimento)
  return p.cobranca.vencimento < hoje ? `Venceu em ${data.slice(0, 5)}` : `Vence em ${data}`
})

/*
 * «Ainda não anexou o boleto» só para o que se paga: em conferência a pessoa já mandou o comprovante, e
 * prometer um boleto a quem já pagou a faria esperar um e-mail que não vem.
 */
const semBoleto = computed(() => {
  const p = props.pendencia
  return p.tipo === 'cobranca' && p.cobranca.boleto === null && p.cobranca.situacao !== 'em-conferencia'
})
</script>

<template>
  <article :class="['pend', { 'pend-alerta': selo.alerta }]">
    <p :class="['pend-selo', { 'pend-selo-alerta': selo.alerta }]">
      <span v-if="selo.simbolo" aria-hidden="true">{{ selo.simbolo }}</span>
      {{ selo.texto }}
    </p>
    <h3 class="pend-titulo">{{ titulo }}</h3>

    <template v-if="pendencia.tipo === 'vistoria'">
      <template v-if="prazo">
        <p class="pend-linha">{{ prazo }}</p>
        <p class="pend-nota">Sem resposta no prazo, a vistoria vale como aceita.</p>
      </template>
      <p v-else class="pend-nota">Publicada. O prazo de 5 dias não está correndo. Você já pode conferir e responder.</p>
    </template>

    <template v-else>
      <p class="pend-valor">{{ dinheiroBR(pendencia.cobranca.saldo) }}</p>
      <p v-if="pendencia.cobranca.situacao !== 'atrasada'" class="pend-linha">{{ vencimento }}</p>
      <p v-if="semBoleto" class="pend-nota">A imobiliária ainda não anexou o boleto deste aluguel. Você recebe um e-mail quando anexar.</p>
    </template>
  </article>
</template>

<style scoped>
.pend {
  display: grid;
  gap: 4px;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
}
.pend-alerta {
  border-color: var(--danger-line);
}
/* Selo sem o amarelo da marca: no celular ele é só da barra do pé, a única coisa amarela que pede toque. */
.pend-selo {
  justify-self: start;
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0 0 6px;
  padding: 3px 10px;
  border: 1px solid var(--line-2);
  border-radius: 999px;
  background: var(--surface);
  font-size: var(--fs-label);
  font-weight: 700;
  overflow-wrap: anywhere;
}
.pend-selo-alerta {
  border-color: var(--danger-line);
  background: var(--danger-ghost);
  color: var(--danger);
}
.pend-titulo {
  margin: 0;
  font-size: var(--fs-ui);
  font-weight: 800;
  overflow-wrap: anywhere;
}
.pend-valor {
  margin: 0;
  font-size: var(--fs-title);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.pend-linha {
  margin: 0;
  font-size: var(--fs-ui);
  overflow-wrap: anywhere;
}
.pend-nota {
  margin: 4px 0 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
</style>
