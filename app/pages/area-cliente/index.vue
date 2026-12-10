<script setup lang="ts">
import { proximoRepasse, resumoFiador, valorDoRepasse } from '~~/shared/utils/portal-financeiro'
import { acaoLegivel, linhasBoasVindas, resumoDoInicio } from '~~/shared/utils/portal-inicio'
import { acessosRapidos, primeiroNome } from '~~/shared/utils/portal-visao'
import type { LocacaoPortal, PapelPortal } from '~~/shared/models/portal-gestao'
import { CONTAGEM_MS, valorContado } from '~~/shared/utils/portal-abertura'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Início · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * Início: o «O que fazer agora» do inquilino (ou o número que importa para proprietário e fiador), os atalhos
 * com o estado de cada assunto e o que mudou por último. Tudo vem do detalhe e da lista de vistorias que o
 * layout já carregou; a única ida ao servidor daqui é a de quando um prazo de vistoria vence com a tela aberta.
 *
 * Um papel só na tela (spec 2026-12-10, D10): os botões de perfil saíram porque repetiam a folha «Trocar
 * contrato» do cabeçalho, que já diz o papel e escolhe o vínculo exato. Os botões, sem vínculo, tinham de
 * adivinhar a locação do papel novo, e o rótulo do papel nos atalhos dizia de novo o que a folha já diz.
 */
const tenant = useTenant()
const { nome, carregar } = usePortalNome()
const { selecionada, detalhe } = usePortalLocacao()
onMounted(() => carregar(tenant.value?.id))

const titulo = computed(() => {
  const primeiro = primeiroNome(nome.value)
  return primeiro ? `Olá, ${primeiro}` : 'Início'
})
const query = computed(() => (selecionada.value ? { l: selecionada.value.id, p: selecionada.value.papel } : undefined))

const { itens: vistorias, carregar: recarregarVistorias } = usePortalVistorias()
const acessos = computed(() => (detalhe.value ? acessosRapidos(detalhe.value, vistorias.value) : []))
const resumo = computed(() => (detalhe.value ? resumoDoInicio(detalhe.value, vistorias.value) : null))

/*
 * O cartão de boas-vindas vive só na URL (`?bemvindo=1`, posto ao criar a senha): nada no navegador, então
 * recarregar a página o mostra de novo e «Entendi» o encerra de verdade. Alternativa descartada: lembrar o
 * «já viu» em localStorage, que seria mais uma marca no navegador para a política de privacidade listar.
 *
 * O foco vai ao título porque o botão some ao ser tocado; sem destino o foco cairia no `body` e quem navega
 * por teclado ou leitor de tela voltaria ao topo da página sem aviso.
 */
const route = useRoute()
const router = useRouter()
const mostraBoasVindas = computed(() => route.query.bemvindo === '1' && !!detalhe.value)
const linhasBemVindo = computed(() => (detalhe.value ? linhasBoasVindas(detalhe.value.papel, vistorias.value.length > 0) : []))
async function entendi() {
  await router.replace({ query: { ...route.query, bemvindo: undefined } })
  await nextTick()
  document.getElementById('portal-titulo')?.focus()
}
const vistoriaPendente = computed(() => !!resumo.value?.pendencias.some((p) => p.tipo === 'vistoria'))

/*
 * Relógio da contagem do prazo. Um minuto basta: a contagem diz horas ou dias, nunca minutos.
 *
 * Na virada do prazo, a tela NÃO decide que a vistoria virou aceita: pede a lista de novo e mostra o estado
 * que o servidor devolver. Alternativa descartada: tirar a pendência pelo relógio do aparelho. Um celular
 * adiantado esconderia uma vistoria que ainda aceita resposta, e o inquilino perderia o prazo achando que ele
 * já tinha passado. O pedido sai uma vez por vistoria: se o servidor ainda a dá como publicada (o aparelho
 * está adiantado), repetir a cada minuto só gastaria chamadas para ouvir a mesma resposta.
 *
 * O minuto do intervalo deixaria «Conferir a vistoria» de pé até 60 s depois do prazo. Por isso, no último
 * minuto, um alarme acorda o relógio no instante do prazo. Mais 1 s porque o temporizador e o relógio do
 * aparelho não andam juntos: um disparo alguns milissegundos antes da virada não acharia nada vencido e a
 * barra esperaria o tique seguinte.
 */
const agora = ref(new Date())
useIntervalFn(() => (agora.value = new Date()), 60_000)
// Se a recarga falhar, `carregar()` zera a lista e a vistoria some da tela até a próxima carga, sem nova
// tentativa daqui: o conjunto já tem o id. Com a lista vazia o layout também esconde o menu e a aba
// «Vistorias», então tudo some junto. Custo aceito: repetir o pedido a cada minuto gastaria chamadas, e o
// laudo volta na próxima carga.
const prazosRecarregados = new Set<string>()
let alarme = 0
function conferirPrazos() {
  window.clearTimeout(alarme)
  const t = agora.value.getTime()
  const pendentes = vistorias.value.filter((v) => v.estado === 'publicada' && v.prazoAte)
  const vencida = pendentes.find((v) => Date.parse(v.prazoAte!) <= t && !prazosRecarregados.has(v.id))
  if (vencida) {
    prazosRecarregados.add(vencida.id)
    void recarregarVistorias()
  }
  const falta = Math.min(...pendentes.map((v) => Date.parse(v.prazoAte!) - t).filter((ms) => ms > 0))
  if (falta <= 60_000) alarme = window.setTimeout(() => (agora.value = new Date()), falta + 1000)
}
// O `watch` pega a lista que chega e o tique do relógio; o `onMounted` pega a volta ao Início pelo menu, com
// a lista já carregada: sem mudança nada dispara o `watch`, e um prazo vencido enquanto a pessoa estava no
// Financeiro deixaria «Conferir a vistoria» no pé por até um minuto. Não `immediate`, porque no servidor não
// há `window`. O relógio é acertado antes: o `ref` guardou a hora de quando a página foi criada.
watch([vistorias, agora], conferirPrazos)
onMounted(() => {
  agora.value = new Date()
  conferirPrazos()
})
onBeforeUnmount(() => window.clearTimeout(alarme))

/**
 * O cartão do número de proprietário e fiador, e o «Tudo em dia» do inquilino sem pendência, num formato só
 * para o template não ter três ramos de marcação. O inquilino com algo em aberto vê os `PortalPendencia`.
 *
 * O link vai à mesma rota do Financeiro para os três, mas com o nome do que a pessoa acha lá: a aba do fiador
 * se chama «Situação», e o proprietário vai lá pelos repasses. «Ver Financeiro» nos três prometeria ao fiador
 * uma aba que ele não tem.
 */
const VER_CARTAO: Record<PapelPortal, string> = { inquilino: 'Ver Financeiro', proprietario: 'Ver repasses', fiador: 'Ver situação' }
const cartao = computed(() => {
  const d = detalhe.value
  return d ? { ...numeroDoPapel(d), ver: VER_CARTAO[d.papel] } : null
})
function numeroDoPapel(d: LocacaoPortal) {
  if (d.papel === 'inquilino') return { rotulo: 'Próximo aluguel', numero: null, valor: 'Tudo em dia', linha: 'Nenhum aluguel em aberto.', estado: '', alerta: false }
  if (d.papel === 'proprietario') {
    const p = proximoRepasse(d.repasses)
    if (!p) return { rotulo: 'Próximo repasse', numero: null, valor: '—', linha: 'Nenhum repasse ainda.', estado: '', alerta: false }
    return p.pendente
      ? { rotulo: 'Próximo repasse', numero: valorDoRepasse(p.repasse), valor: dinheiroBR(valorDoRepasse(p.repasse)), linha: `Aluguel de ${mesPorExtenso(p.repasse.competencia)}`, estado: 'A repassar', alerta: false }
      : { rotulo: 'Último repasse', numero: valorDoRepasse(p.repasse), valor: dinheiroBR(valorDoRepasse(p.repasse)), linha: p.repasse.data ? `Feito em ${dataBR(p.repasse.data)}` : `Aluguel de ${mesPorExtenso(p.repasse.competencia)}`, estado: 'Repassado', alerta: false }
  }
  const r = resumoFiador(d.situacao)
  return { rotulo: 'Situação da locação', numero: null, valor: r.titulo, linha: r.detalhe, estado: '', alerta: !d.situacao.emDia }
}
const mostraCartao = computed(() => !!cartao.value && !resumo.value?.pendencias.length)

const atividades = computed(() => detalhe.value?.atividades.slice(0, 5) ?? [])
// Imóvel fora do catálogo chega com título e endereço iguais, os dois do texto digitado no painel
// (`recortarLocacao`): a mesma linha duas vezes só empurrava as atividades para baixo.
const mostraEndereco = computed(() => !!detalhe.value && detalhe.value.imovel.endereco !== detalhe.value.imovel.titulo)

/*
 * Entrada encadeada (spec 2026-12-02, «Abertura animada»): começa quando a luz da abertura começa a abrir a
 * tela (`saindo`), e não quando ela termina — o buraco que cresce mostra os cartões já subindo. Uma vez por
 * carga: voltar ao Início pelo menu não repete a cadeia, que na décima vez é só demora.
 *
 * Enquanto a abertura cobre a tela os cartões ficam no lugar, visíveis no HTML do servidor; a classe que os
 * esconde para animar só entra quando a cadeia começa, então quem não tem JavaScript vê a tela normal.
 */
const { fase, entrou } = usePortalAbertura()
const animar = ref(false)
const contado = ref<number | null>(null)
let quadro = 0
let rede = 0

function pararContagem() {
  cancelAnimationFrame(quadro)
  window.clearTimeout(rede)
  contado.value = null
}

function contar(alvo: number) {
  pararContagem()
  // `requestAnimationFrame` para em aba que não está pintando (o cliente entrou e foi para outra aba): sem
  // este relógio, o cartão ficaria em «R$ 0,00» até a aba voltar. O `setTimeout` roda mesmo em segundo plano.
  rede = window.setTimeout(pararContagem, CONTAGEM_MS + 400)
  contado.value = 0
  const inicio = performance.now()
  const passo = (agora: number) => {
    const progresso = (agora - inicio) / CONTAGEM_MS
    contado.value = valorContado(alvo, progresso)
    if (progresso < 1) quadro = requestAnimationFrame(passo)
    else pararContagem()
  }
  quadro = requestAnimationFrame(passo)
}

function comecarEntrada() {
  if (entrou.value || !detalhe.value) return
  entrou.value = true
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  animar.value = true
  const alvo = cartao.value?.numero
  if (typeof alvo === 'number') contar(alvo)
}

// Não `immediate`: no servidor a fase é sempre `pendente`, e é no cliente que a cadeia tem de começar.
watch([() => !!detalhe.value, fase], ([, f]) => {
  if (f === 'saindo' || f === 'feita') comecarEntrada()
}, { flush: 'post' })
// Chegou aqui com a abertura já feita e o detalhe já na mão (veio do Financeiro, por exemplo): o `watch`
// não dispara sem mudança, então a primeira visita desta carga entra por aqui.
onMounted(() => {
  if (fase.value === 'feita') comecarEntrada()
})
// Trocar de papel muda o número: a contagem em curso é do papel anterior, e o valor certo aparece já.
watch(() => cartao.value?.numero, pararContagem)
onBeforeUnmount(pararContagem)
</script>

<template>
  <PortalPagina :titulo="titulo">
    <div v-if="detalhe && resumo" :class="['vg', { 'vg-entra': animar }]">
      <div class="vg-principal">
        <p v-if="detalhe.encerrada" class="vg-encerrada" role="status">
          <template v-if="detalhe.papel === 'inquilino'">Locação encerrada: boleto e comprovante ficam só para consulta.</template>
          <template v-else>Locação encerrada: os dados ficam só para consulta.</template>
          <template v-if="vistoriaPendente">A vistoria de saída ainda pode ser aceita ou contestada até o fim do prazo.</template>
        </p>

        <PortalBoasVindas v-if="mostraBoasVindas" :linhas="linhasBemVindo" @entendi="entendi" />

        <section class="vg-secao" aria-labelledby="vg-agora">
          <h2 id="vg-agora" class="vg-h2 vg-h2-agora">{{ resumo.titulo }}</h2>

          <ul v-if="resumo.pendencias.length" class="vg-pendencias">
            <li v-for="(p, i) in resumo.pendencias" :key="p.tipo" :style="{ '--i': i }">
              <PortalPendencia :pendencia="p" :agora="agora" />
            </li>
          </ul>

          <NuxtLink v-if="mostraCartao && cartao" :to="{ path: '/area-cliente/financeiro', query }" :class="['vg-cartao', { 'vg-alerta': cartao.alerta }]">
            <span class="vg-ic" aria-hidden="true"><AppIcon :name="detalhe.papel === 'fiador' ? (cartao.alerta ? 'alert' : 'check') : 'calendar'" /></span>
            <span class="vg-cartao-texto">
              <small>{{ cartao.rotulo }}</small>
              <b class="vg-valor">
                <template v-if="contado !== null">
                  <span aria-hidden="true">{{ dinheiroBR(contado) }}</span>
                  <span class="vg-so-leitor">{{ cartao.valor }}</span>
                </template>
                <template v-else>{{ cartao.valor }}</template>
              </b>
              <span class="vg-linha">{{ cartao.linha }}</span>
            </span>
            <span class="vg-rodape">
              <span>{{ cartao.estado }}</span>
              <span class="vg-ver">{{ cartao.ver }} <AppIcon name="arrow-right" /></span>
            </span>
          </NuxtLink>

          <PortalBarraAcao v-if="resumo.acao" :rotulo="resumo.acao.regiao">
            <NuxtLink :to="{ path: resumo.acao.rota, query }" class="vg-acao" data-testid="inicio-acao">{{ resumo.acao.rotulo }}</NuxtLink>
          </PortalBarraAcao>
        </section>

        <section aria-labelledby="vg-rapido">
          <h2 id="vg-rapido" class="vg-h2 vg-h2-rapido">Atalhos</h2>
          <ul class="vg-atalhos">
            <li v-for="(a, i) in acessos" :key="a.chave" :style="{ '--i': i }">
              <NuxtLink :to="{ path: a.rota, query, hash: a.hash }" :class="['vg-atalho', { 'vg-alerta': a.alerta }]" :data-testid="`atalho-${a.chave}`">
                <span class="vg-ic" aria-hidden="true"><AppIcon :name="a.icone" /></span>
                <span class="vg-atalho-texto">
                  <b>{{ a.titulo }}</b>
                  <span class="vg-linha"><span v-if="a.alerta" class="vg-exclama" aria-hidden="true">!</span>{{ a.linha }}</span>
                </span>
                <span class="vg-seta" aria-hidden="true"><AppIcon name="arrow-right" /></span>
              </NuxtLink>
            </li>
          </ul>
        </section>
      </div>

      <aside class="vg-lado">
        <section class="vg-bloco" aria-labelledby="vg-imovel" :style="{ '--i': 0 }">
          <h2 id="vg-imovel" class="vg-h2">Seu imóvel</h2>
          <img v-if="detalhe.imovel.foto" :src="detalhe.imovel.foto" :alt="`Foto do imóvel ${detalhe.imovel.titulo}`" class="vg-foto" loading="lazy" />
          <p v-if="detalhe.imovel.tipo" class="vg-tipo">{{ detalhe.imovel.tipo }}</p>
          <p class="vg-titulo">{{ detalhe.imovel.titulo }}</p>
          <p v-if="mostraEndereco" class="vg-end">{{ detalhe.imovel.endereco }}</p>
        </section>

        <section class="vg-bloco" aria-labelledby="vg-ativ" :style="{ '--i': 1 }">
          <h2 id="vg-ativ" class="vg-h2">Atividades recentes</h2>
          <p v-if="!atividades.length" class="vg-end">Nada por aqui ainda.</p>
          <ol v-else class="vg-ativ">
            <li v-for="(a, i) in atividades" :key="`${a.quando}-${i}`" :style="{ '--i': i }">
              <b>{{ acaoLegivel(a.acao) }}</b>
              <small>{{ a.quando }}</small>
            </li>
          </ol>
        </section>
      </aside>
    </div>
  </PortalPagina>
</template>

<style scoped>
/*
 * Corte por `max-width`, como o layout: `portal-mobile.test.ts` reprova `min-width` em px acima de 360, até o
 * de media query (e até neste comentário: ele lê o `<style>` cru). Onde um filho precisa encolher, a coluna é
 * `minmax(0, 1fr)` no lugar de `min-width` zerado, para a conferência da pasta continuar simples.
 */
.vg {
  display: grid;
  gap: 20px;
  grid-template-columns: minmax(0, 1fr) 300px;
}
@media (max-width: 1023px) {
  .vg {
    grid-template-columns: minmax(0, 1fr);
  }
}
.vg-principal,
.vg-lado {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 20px;
}
.vg-encerrada {
  margin: 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--surface);
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.vg-secao {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.vg-secao .vg-h2 {
  margin: 0;
}
.vg-pendencias {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.vg-cartao:focus-visible,
.vg-atalho:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.vg-cartao {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  column-gap: 16px;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
  text-decoration: none;
  transition: border-color 0.15s ease;
}
.vg-cartao-texto {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.vg-cartao small {
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.vg-cartao:hover,
.vg-atalho:hover {
  border-color: var(--line-2);
}
.vg-alerta {
  border-color: var(--danger-line);
}
.vg-ic {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--brand-ghost);
  font-size: 20px;
}
.vg-alerta .vg-ic {
  background: var(--danger-ghost);
  color: var(--danger);
}
.vg-valor {
  font-size: var(--fs-title);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.vg-linha {
  font-size: var(--fs-ui);
  color: var(--ink-soft);
  overflow-wrap: anywhere;
}
.vg-rodape {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.vg-ver {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 700;
  color: var(--ink);
}
/* O único fundo amarelo da tela: no celular a barra é teleportada para o pé, no desktop fecha a seção. */
.vg-acao {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 48px;
  padding: 10px 20px;
  border-radius: 10px;
  background: var(--brand);
  color: var(--on-brand);
  font-size: var(--fs-ui);
  font-weight: 700;
  text-align: center;
  text-decoration: none;
  overflow-wrap: anywhere;
}
.vg-acao:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}
.vg-h2 {
  margin: 0 0 12px;
  font-size: var(--fs-body);
  font-weight: 800;
}
/*
 * Uma coluna de linhas baixas, e não a grade de cartões de antes: em duas colunas de ~160 px no celular, com
 * fonte 200%, título e estado quebram palavra a palavra. Em linha o texto tem a largura toda, e 56 px de
 * altura mínima é alvo de toque com folga.
 */
.vg-atalhos {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.vg-atalho {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 14px;
  min-height: 56px;
  padding: 8px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--paper);
  color: var(--ink);
  text-decoration: none;
  transition: border-color 0.15s ease;
}
.vg-atalho-texto {
  display: flex;
  flex-direction: column;
}
.vg-atalho b {
  font-size: var(--fs-ui);
  overflow-wrap: anywhere;
}
.vg-atalho .vg-linha {
  font-size: var(--fs-label);
}
.vg-atalho.vg-alerta .vg-linha {
  font-weight: 700;
  color: var(--danger);
}
.vg-exclama {
  margin-right: 6px;
  font-weight: 800;
}
.vg-seta {
  color: var(--ink-soft);
  transition: transform 0.15s ease;
}
.vg-atalho:hover .vg-seta {
  transform: translateX(2px);
}
/* No celular o amarelo é só da barra do pé; o ícone dos cartões perde o fundo da marca. */
@media (max-width: 767px) {
  .vg-ic {
    background: var(--surface);
  }
}
@media (prefers-reduced-motion: reduce) {
  .vg-cartao,
  .vg-atalho,
  .vg-seta {
    transition: none;
  }
}
.vg-bloco {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.vg-foto {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  margin-bottom: 12px;
  border-radius: 10px;
  object-fit: cover;
}
.vg-tipo {
  margin: 0;
  font-size: var(--fs-caption);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ink-soft);
}
.vg-titulo {
  margin: 2px 0 0;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.vg-end {
  margin: 4px 0 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
  overflow-wrap: anywhere;
}
.vg-ativ {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.vg-ativ li {
  display: flex;
  flex-direction: column;
  padding-left: 12px;
  border-left: 3px solid var(--gestao-amarelo);
}
.vg-ativ b {
  font-size: var(--fs-ui);
}
.vg-ativ small {
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
.vg-so-leitor {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

/*
 * Entrada encadeada (spec 2026-12-02, «Abertura animada»). `--i` é a posição do item na sua fila, posta no
 * template; o atraso cresce 60 ms por item, o bastante para o olho seguir a ordem sem a última peça demorar.
 * `both` segura o primeiro quadro durante o atraso: sem ele os itens do fim apareceriam, sumiriam e subiriam.
 */
.vg-entra .vg-h2-agora {
  animation: vg-sobe 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}
.vg-entra .vg-pendencias li {
  animation: vg-sobe 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) both;
  animation-delay: calc(0.05s + var(--i, 0) * 60ms);
}
.vg-entra .vg-cartao {
  animation: vg-sobe 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) 0.05s both;
}
/* O atraso ganha uma pulsação depois de chegar: é a única coisa na tela que pede ação. */
.vg-entra .vg-cartao.vg-alerta {
  animation:
    vg-sobe 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) 0.05s both,
    vg-pulso 1.1s ease-out 0.75s 1;
}
.vg-entra .vg-cartao .vg-ic {
  animation: vg-salta 0.55s cubic-bezier(0.34, 1.56, 0.64, 1) 0.25s both;
}
.vg-entra .vg-h2-rapido {
  animation: vg-sobe 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) 0.15s both;
}
.vg-entra .vg-atalhos li {
  animation: vg-sobe 0.55s cubic-bezier(0.2, 0.8, 0.2, 1) both;
  animation-delay: calc(0.22s + var(--i, 0) * 60ms);
}
.vg-entra .vg-atalhos .vg-ic {
  animation: vg-salta 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) both;
  animation-delay: calc(0.36s + var(--i, 0) * 60ms);
}
.vg-entra .vg-lado > .vg-bloco {
  animation: vg-desliza 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) both;
  animation-delay: calc(0.3s + var(--i, 0) * 100ms);
}
/* A barra amarela de cada atividade se desenha de cima para baixo, uma depois da outra. */
.vg-entra .vg-ativ li {
  animation: vg-surge 0.4s ease-out both;
  animation-delay: calc(0.55s + var(--i, 0) * 70ms);
}
@keyframes vg-sobe {
  from { opacity: 0; transform: translateY(14px) scale(0.98); }
  to { opacity: 1; transform: none; }
}
@keyframes vg-salta {
  from { opacity: 0; transform: scale(0.5) rotate(-8deg); }
  to { opacity: 1; transform: none; }
}
@keyframes vg-desliza {
  from { opacity: 0; transform: translateX(18px); }
  to { opacity: 1; transform: none; }
}
@keyframes vg-surge {
  from { opacity: 0; border-left-color: transparent; transform: translateX(-6px); }
  to { opacity: 1; transform: none; }
}
@keyframes vg-pulso {
  from { box-shadow: 0 0 0 0 var(--danger-line); }
  to { box-shadow: 0 0 0 10px transparent; }
}
/* O JavaScript já não liga a cadeia com movimento reduzido; isto cobre a preferência trocada no meio. */
@media (prefers-reduced-motion: reduce) {
  .vg-entra * {
    animation: none !important;
  }
}
</style>
