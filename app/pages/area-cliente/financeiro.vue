<script setup lang="ts">
import type { LocacaoInquilino } from '~~/shared/models/portal-gestao'
import { cobrancaDaBarra, hojeNoFuso, separarCobrancas } from '~~/shared/utils/portal-financeiro'

definePageMeta({ layout: 'portal', middleware: 'portal' })

/**
 * Financeiro por papel: o inquilino paga (cobranças, boleto, comprovante, segunda via), o proprietário recebe
 * (repasses e a situação de cada mês), o fiador acompanha (em dia ou não). O papel vem do detalhe, que o
 * servidor já recortou: a página só escolhe o desenho, nunca o que pode ser visto.
 */
const tenant = useTenant()
const { carregar } = usePortalNome()
const { selecionada, detalhe, substituirDetalhe } = usePortalLocacao()
/**
 * O título da aba segue o do `h1`: o fiador não vê financeiro, vê a situação. Título, subtítulo e aba decidem
 * pelo papel da locação escolhida, que existe antes do detalhe chegar; pelo `detalhe`, o fiador via «Financeiro»
 * piscar e virar «Situação» a cada troca de locação. O corpo continua decidindo pelo `detalhe`, que é o recorte.
 */
const papel = computed(() => selecionada.value?.papel)
useHead({ title: () => (papel.value === 'fiador' ? 'Situação · Área do Cliente' : 'Financeiro · Área do Cliente'), meta: [{ name: 'robots', content: 'noindex, nofollow' }] })
// O nome entra na mensagem da segunda via; sem ele a mensagem sai sem o «Sou Fulano».
onMounted(() => carregar(tenant.value?.id))

// «Hoje» no fuso do painel, calculado uma vez por visita: é o mesmo dia que o servidor usa para dizer se a
// cobrança venceu, e a tela não oferece segunda via de boleto que ele responderia «ainda não venceu».
const hoje = hojeNoFuso()

const inquilino = computed(() => (detalhe.value?.papel === 'inquilino' ? detalhe.value : null))
const cobrancas = computed(() => (inquilino.value ? separarCobrancas(inquilino.value.cobrancas) : { emAberto: [], historico: [] }))

const barra = computed(() => (inquilino.value ? cobrancaDaBarra(cobrancas.value.emAberto, { encerrada: inquilino.value.encerrada, hoje }) : null))
const pagos = computed(() => {
  const n = cobrancas.value.historico.length
  return `${n} ${n === 1 ? 'aluguel pago' : 'aluguéis pagos'}, em «Pagos», só para consulta.`
})

const folha = ref<{ abrir: (c: LocacaoInquilino['cobrancas'][number]) => void } | null>(null)
const enviado = ref(false)
function aoEnviar(l: LocacaoInquilino) {
  substituirDetalhe(l)
  enviado.value = true
}
// O aviso é da locação em que o envio aconteceu; trocar de locação ou de papel no seletor o apaga.
watch(() => `${selecionada.value?.id}:${selecionada.value?.papel}`, () => (enviado.value = false))
</script>

<template>
  <PortalPagina :titulo="papel === 'fiador' ? 'Situação' : 'Financeiro'" :subtitulo="papel === 'proprietario' ? 'Seus repasses e o aluguel de cada mês.' : papel === 'fiador' ? 'A situação da locação que você garante.' : 'Seus aluguéis, boletos e comprovantes.'">
    <template v-if="inquilino">
      <p v-if="inquilino.encerrada" class="fin-encerrada" role="status">Locação encerrada: boleto e comprovante ficam só para consulta.</p>
      <p v-if="enviado" class="fin-ok" role="status"><span aria-hidden="true">✓</span> Comprovante enviado. A imobiliária confere e você vê o resultado aqui.</p>

      <section aria-labelledby="fin-aberto" class="fin-sec">
        <h2 id="fin-aberto" class="fin-h2">Em aberto</h2>
        <div v-if="!cobrancas.emAberto.length" class="fin-vazio">
          <span class="fin-vazio-ico" aria-hidden="true">✓</span>
          <p>
            <b>Tudo em dia</b><br />Nenhum aluguel em aberto.
            <template v-if="inquilino.encerrada && cobrancas.historico.length"><br />{{ pagos }}</template>
          </p>
        </div>
        <div v-else class="fin-lista">
          <PortalCobrancaInquilino v-for="c in cobrancas.emAberto" :key="c.id" :cobranca="c" :locacao="inquilino" :hoje="hoje" :na-barra="c.id === barra?.id" @comprovante="folha?.abrir($event)" />
        </div>
      </section>

      <section v-if="cobrancas.historico.length" aria-labelledby="fin-hist" class="fin-sec">
        <h2 id="fin-hist" class="fin-h2">Pagos</h2>
        <div class="fin-lista">
          <PortalCobrancaInquilino v-for="c in cobrancas.historico" :key="c.id" :cobranca="c" :locacao="inquilino" :hoje="hoje" compacta />
        </div>
      </section>

      <PortalComprovanteFolha v-if="!inquilino.encerrada" ref="folha" :locacao-id="inquilino.id" @enviado="aoEnviar" />
    </template>

    <PortalExtratoRepasses v-else-if="detalhe?.papel === 'proprietario'" :locacao="detalhe" />
    <PortalSituacaoFiador v-else-if="detalhe?.papel === 'fiador'" :locacao="detalhe" />
  </PortalPagina>
</template>

<style scoped>
.fin-sec {
  display: grid;
  gap: 12px;
}
.fin-h2 {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 800;
}
.fin-lista {
  display: grid;
  gap: 12px;
}
.fin-vazio {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px;
  border: 1px dashed var(--line-2);
  border-radius: 14px;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.fin-vazio p {
  margin: 0;
}
.fin-vazio-ico {
  font-weight: 800;
  color: var(--ink);
}
.fin-encerrada {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface);
  font-size: var(--fs-ui);
}
.fin-ok {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface);
  font-size: var(--fs-ui);
  font-weight: 600;
}
</style>
