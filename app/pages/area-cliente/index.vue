<script setup lang="ts">
import { ROTULO_SITUACAO_CLIENTE, proximoRepasse, resumoFiador, valorDoRepasse } from '~~/shared/utils/portal-financeiro'
import { ROTULO_PAPEL, type PapelPortal } from '~~/shared/models/portal-gestao'
import { alvoAoTrocarPapel, papeisDaLista } from '~~/shared/utils/portal-selecao'
import { acessosRapidos, primeiroNome, proximoAluguel } from '~~/shared/utils/portal-visao'
import { CONTAGEM_MS, valorContado } from '~~/shared/utils/portal-abertura'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Visão geral · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * Visão geral: o número que importa para o papel (próximo aluguel, próximo repasse ou a situação do fiador),
 * o «Acesso rápido» com o estado de cada assunto, e o que mudou por último. Tudo vem do detalhe que o layout já carregou (`usePortalLocacao`);
 * esta tela não chama o servidor, para trocar de papel no seletor não custar uma ida a mais.
 */
const tenant = useTenant()
const { nome, carregar } = usePortalNome()
const { lista, selecionada, detalhe, trocar } = usePortalLocacao()
onMounted(() => carregar(tenant.value?.id))

const titulo = computed(() => {
  const primeiro = primeiroNome(nome.value)
  return primeiro ? `Olá, ${primeiro}` : 'Olá'
})
const query = computed(() => (selecionada.value ? { l: selecionada.value.id, p: selecionada.value.papel } : undefined))

/*
 * Perfis em botões na própria tela, como no portal de referência (spec 2026-12-02), mas só com mais de um
 * papel: um botão sozinho não é escolha. A folha «Trocar contrato» do cabeçalho também troca de papel, mas escolhe o
 * vínculo exato; aqui, sem vínculo escolhido, `alvoAoTrocarPapel` decide a locação.
 */
const papeis = computed(() => papeisDaLista(lista.value))
const ICONE_PAPEL: Record<PapelPortal, string> = { inquilino: 'home', proprietario: 'key', fiador: 'user' }
function trocarPapel(papel: PapelPortal) {
  if (papel === selecionada.value?.papel) return
  const alvo = alvoAoTrocarPapel(lista.value, papel, selecionada.value?.id)
  if (alvo) void trocar(alvo.id, alvo.papel)
}
const subtitulo = computed(() => (papeis.value.length > 1 ? 'Escolha um perfil para ver seus acessos rápidos.' : 'Que bom ter você por aqui.'))

const { itens: vistorias } = usePortalVistorias()
const acessos = computed(() => (detalhe.value ? acessosRapidos(detalhe.value, vistorias.value) : []))

/** O cartão do papel, montado aqui num formato só para o template não ter três ramos de marcação. */
const cartao = computed(() => {
  const d = detalhe.value
  if (!d) return null
  if (d.papel === 'inquilino') {
    const c = proximoAluguel(d.cobrancas)
    return c
      ? { rotulo: 'Próximo aluguel', numero: c.saldo, valor: dinheiroBR(c.saldo), linha: `Vencimento ${dataBR(c.vencimento)}`, estado: ROTULO_SITUACAO_CLIENTE[c.situacao], alerta: c.situacao === 'atrasada' }
      : { rotulo: 'Próximo aluguel', numero: null, valor: 'Tudo em dia', linha: 'Nenhum aluguel em aberto.', estado: '', alerta: false }
  }
  if (d.papel === 'proprietario') {
    const p = proximoRepasse(d.repasses)
    if (!p) return { rotulo: 'Próximo repasse', numero: null, valor: '—', linha: 'Nenhum repasse ainda.', estado: '', alerta: false }
    return p.pendente
      ? { rotulo: 'Próximo repasse', numero: valorDoRepasse(p.repasse), valor: dinheiroBR(valorDoRepasse(p.repasse)), linha: `Aluguel de ${mesPorExtenso(p.repasse.competencia)}`, estado: 'A repassar', alerta: false }
      : { rotulo: 'Último repasse', numero: valorDoRepasse(p.repasse), valor: dinheiroBR(valorDoRepasse(p.repasse)), linha: p.repasse.data ? `Feito em ${dataBR(p.repasse.data)}` : `Aluguel de ${mesPorExtenso(p.repasse.competencia)}`, estado: 'Repassado', alerta: false }
  }
  const r = resumoFiador(d.situacao)
  return { rotulo: 'Situação da locação', numero: null, valor: r.titulo, linha: r.detalhe, estado: '', alerta: !d.situacao.emDia }
})

const atividades = computed(() => detalhe.value?.atividades.slice(0, 5) ?? [])

/*
 * Entrada encadeada (spec 2026-12-02, «Abertura animada»): começa quando a luz da abertura começa a abrir a
 * tela (`saindo`), e não quando ela termina — o buraco que cresce mostra os cartões já subindo. Uma vez por
 * carga: voltar à Visão geral pelo menu não repete a cadeia, que na décima vez é só demora.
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
  <PortalPagina :titulo="titulo" :subtitulo="subtitulo">
    <div v-if="papeis.length > 1 && selecionada" :class="['vg-perfis', { 'vg-entra': animar }]" role="group" aria-label="Perfil">
      <button
        v-for="(p, i) in papeis"
        :key="p"
        type="button"
        class="vg-perfil"
        :style="{ '--i': i }"
        :aria-pressed="p === selecionada.papel"
        :data-testid="`perfil-${p}`"
        @click="trocarPapel(p)"
      >
        <AppIcon :name="ICONE_PAPEL[p]" />
        {{ ROTULO_PAPEL[p] }}
      </button>
    </div>

    <div v-if="detalhe" :class="['vg', { 'vg-entra': animar }]">
      <div class="vg-principal">
        <p v-if="detalhe.encerrada" class="vg-encerrada" role="status">
          Esta locação foi encerrada. Você ainda pode consultar os dados e baixar os documentos por um tempo.
        </p>

        <NuxtLink v-if="cartao" :to="{ path: '/area-cliente/financeiro', query }" :class="['vg-cartao', { 'vg-alerta': cartao.alerta }]">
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
            <span class="vg-ver">Ver financeiro <AppIcon name="arrow-right" /></span>
          </span>
        </NuxtLink>

        <section aria-labelledby="vg-rapido">
          <h2 id="vg-rapido" class="vg-h2 vg-h2-rapido">
            Acesso rápido
            <span class="vg-papel">{{ ROTULO_PAPEL[detalhe.papel] }}</span>
          </h2>
          <ul class="vg-atalhos">
            <li v-for="(a, i) in acessos" :key="a.chave" :style="{ '--i': i }">
              <NuxtLink :to="{ path: a.rota, query, hash: a.hash }" :class="['vg-atalho', { 'vg-alerta': a.alerta }]" :data-testid="`atalho-${a.chave}`">
                <span class="vg-ic" aria-hidden="true"><AppIcon :name="a.icone" /></span>
                <b>{{ a.titulo }}</b>
                <span class="vg-linha">{{ a.linha }}</span>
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
          <p class="vg-end">{{ detalhe.imovel.endereco }}</p>
        </section>

        <section class="vg-bloco" aria-labelledby="vg-ativ" :style="{ '--i': 1 }">
          <h2 id="vg-ativ" class="vg-h2">Atividades recentes</h2>
          <p v-if="!atividades.length" class="vg-end">Nada por aqui ainda.</p>
          <ol v-else class="vg-ativ">
            <li v-for="(a, i) in atividades" :key="`${a.quando}-${i}`" :style="{ '--i': i }">
              <b>{{ a.acao }}</b>
              <small>{{ a.quando }}</small>
            </li>
          </ol>
        </section>
      </aside>
    </div>
  </PortalPagina>
</template>

<style scoped>
/* Corte por `max-width`, como o layout: `portal-mobile.test.ts` lê qualquer `min-width: Npx`, até o de media query. */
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
  align-content: start;
  gap: 20px;
  min-width: 0;
}
.vg-encerrada {
  margin: 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--surface);
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.vg-perfis {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 20px;
}
.vg-perfil {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 18px;
  border: 1px solid var(--line-2);
  border-radius: 999px;
  background: var(--paper);
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  color: var(--ink);
  cursor: pointer;
}
.vg-perfil[aria-pressed='true'] {
  border-color: var(--brand);
  background: var(--brand);
  color: var(--on-brand);
}
.vg-perfil:focus-visible,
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
  min-width: 0;
}
.vg-cartao .vg-ic {
  margin: 0;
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
  overflow-wrap: anywhere;
}
.vg-linha {
  font-size: var(--fs-ui);
  color: var(--ink-soft);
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
.vg-h2 {
  margin: 0 0 12px;
  font-size: var(--fs-body);
  font-weight: 800;
}
.vg-h2-rapido {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.vg-papel {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--brand-ghost);
  font-size: var(--fs-caption);
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
/*
 * Cartão baixo e grade que se ajusta, e não quatro colunas de cartões altos como na referência: no notebook
 * dela (1366x768) a segunda linha de atalhos ficava abaixo da dobra, justamente «Solicitar serviço».
 */
.vg-atalhos {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  margin: 0;
  padding: 0;
  list-style: none;
}
@media (max-width: 479px) {
  .vg-atalhos {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
}
.vg-atalho {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  height: 100%;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
  text-decoration: none;
  transition: border-color 0.15s ease;
}
.vg-atalho .vg-ic {
  margin-bottom: 10px;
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
.vg-seta {
  position: absolute;
  top: 16px;
  right: 16px;
  color: var(--ink-soft);
  transition: transform 0.15s ease;
}
.vg-atalho:hover .vg-seta {
  transform: translateX(2px);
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
}
.vg-end {
  margin: 4px 0 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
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
/* Contagem: algarismos de largura fixa, para o número não tremer enquanto sobe. */
.vg-valor {
  font-variant-numeric: tabular-nums;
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
.vg-perfis.vg-entra .vg-perfil {
  animation: vg-sobe 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) both;
  animation-delay: calc(var(--i, 0) * 60ms);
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
  .vg-entra *,
  .vg-entra.vg-perfis .vg-perfil {
    animation: none !important;
  }
}
</style>
