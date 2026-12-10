<script setup lang="ts">
import { estadoEfetivo } from '~~/layers/gestao/domain/vistoria-estados'
import type { OcorrenciaPortal } from '~~/shared/models/portal-vistoria'
import {
  contagemDoPrazo,
  dataDaVistoria,
  fraseAte,
  msAtePrazo,
  ordenarParaLista,
  resumoDosRelatos,
  ROTULO_TIPO_VISTORIA,
  rotuloSituacao,
  simboloDaSituacao,
  TEXTO_VISTORIA,
} from '~~/shared/utils/portal-vistoria'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Vistorias · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * As vistorias publicadas da locação, a pendente primeiro. A lista é a mesma que decide o item do menu
 * (`usePortalVistorias`); aqui ela é buscada de novo ao entrar, para quem chega pelo atalho depois de outro
 * inquilino ter respondido não ver a situação velha.
 *
 * A data do desfecho fica no detalhe: o resumo não a traz, e «Aceita» sem data aqui é melhor que uma
 * chamada por vistoria só para completar a frase.
 *
 * O fiador não tem vistoria: a página só mostra o aviso e não chama `/vistorias` nem `/ocorrencias`.
 */
const route = useRoute()
const { selecionada, detalhe } = usePortalLocacao()
const { itens, carregar } = usePortalVistorias()
const carregando = ref(true)
const relatos = ref<OcorrenciaPortal[] | null>(null)

const fiador = computed(() => selecionada.value?.papel === 'fiador')
const papel = computed(() => (selecionada.value?.papel === 'proprietario' ? 'proprietario' : 'inquilino'))

// Relógio da contagem. Minuto a minuto basta: a contagem arredonda para baixo em horas e dias.
const agora = ref(new Date())
let intervalo: ReturnType<typeof setInterval> | undefined
let aoVencer: ReturnType<typeof setTimeout> | undefined
let desmontada = false

function limparRelogio() {
  if (intervalo) clearInterval(intervalo)
  if (aoVencer) clearTimeout(aoVencer)
  intervalo = aoVencer = undefined
}

/**
 * No instante do prazo a tela busca de novo, em vez de calcular o desfecho: quem decide se virou decurso é o
 * servidor. O teto do `setTimeout` (~24,8 dias) já vem aplicado por `msAtePrazo`; prazo mais longo só rearma.
 */
function armarRelogio() {
  limparRelogio()
  if (!import.meta.client || desmontada) return
  agora.value = new Date()
  intervalo = setInterval(() => (agora.value = new Date()), 60_000)
  const faltas = itens.value
    .filter((r) => r.estado === 'publicada')
    .map((r) => msAtePrazo(r.prazoAte, agora.value))
    .filter((ms): ms is number => ms !== null)
  if (faltas.length) aoVencer = setTimeout(() => void recarregar(chaveAtual()), Math.min(...faltas))
}

const chaveAtual = () => (selecionada.value ? `${selecionada.value.id}:${selecionada.value.papel}` : '')

/**
 * A carga pode terminar depois de a pessoa trocar de locação (ou virar fiador). Sem conferir a chave de quem a
 * começou, ela rearmaria o relógio de uma seleção que já saiu de cena.
 */
async function recarregar(chave: string) {
  limparRelogio()
  await carregar()
  if (chave === chaveAtual() && !fiador.value) armarRelogio()
}

async function carregarRelatos(id: string) {
  try {
    const r = await portalFetch<OcorrenciaPortal[]>(`/api/portal/locacoes/${encodeURIComponent(id)}/ocorrencias`)
    if (selecionada.value?.id === id) relatos.value = r
  } catch {
    // 404 com o módulo desligado: a seção some, como sempre foi. Falha atrasada de outra locação não apaga a atual.
    if (selecionada.value?.id === id) relatos.value = null
  }
}

watch(
  chaveAtual,
  async (chave) => {
    limparRelogio()
    relatos.value = null
    if (!chave || fiador.value) {
      carregando.value = false
      return
    }
    carregando.value = true
    const id = selecionada.value!.id
    await Promise.all([recarregar(chave), papel.value === 'inquilino' ? carregarRelatos(id) : Promise.resolve()])
    if (chave === chaveAtual()) carregando.value = false
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  desmontada = true
  limparRelogio()
})

// `estadoEfetivo` só por garantia de minuto: o servidor já manda efetivo, e o resumo pode ter ficado aberto.
const linhas = computed(() =>
  ordenarParaLista(itens.value).map((r) => {
    const estado = estadoEfetivo(r, agora.value)
    const comPrazo = estado === 'publicada' && !!r.prazoAte
    return {
      ...r,
      simbolo: simboloDaSituacao(estado, r.prazoAte),
      comPrazo,
      situacao: comPrazo
        ? papel.value === 'inquilino'
          ? 'Aguardando sua resposta'
          : 'Aguardando a resposta do inquilino'
        : rotuloSituacao({ estado, prazoAte: r.prazoAte, desfecho: null }, papel.value),
      ate: comPrazo ? fraseAte(r.prazoAte!) : '',
      contagem: comPrazo ? contagemDoPrazo(r.prazoAte!, agora.value) : null,
    }
  }),
)
const alvoDaBarra = computed(() => (papel.value === 'inquilino' ? linhas.value.find((r) => r.estado === 'publicada') : undefined))
</script>

<template>
  <PortalPagina titulo="Vistorias" subtitulo="Os laudos de entrada e de saída do imóvel, publicados pela imobiliária.">
    <template v-if="detalhe">
      <p v-if="fiador" class="vl-fiador"><span aria-hidden="true">i</span> {{ TEXTO_VISTORIA.fiador }}</p>
      <template v-else>
        <PortalVazio
          v-if="!carregando && !linhas.length"
          titulo="Nenhuma vistoria publicada"
          texto="Quando a imobiliária publicar a vistoria deste imóvel, ela aparece aqui e você recebe um e-mail."
        />
        <ul v-else class="vl-lista">
          <li v-for="r in linhas" :key="r.id">
            <NuxtLink
              :to="{ path: `/area-cliente/vistorias/${r.id}`, query: route.query }"
              class="vl-item"
              :class="{ 'vl-item--publicada': r.estado === 'publicada' }"
              :data-testid="`vistoria-${r.id}`"
            >
              <span class="vl-ic" aria-hidden="true"><AppIcon name="eye" /></span>
              <span class="vl-texto">
                <b>{{ ROTULO_TIPO_VISTORIA[r.tipo] }}</b>
                <small><span v-if="r.simbolo" aria-hidden="true">{{ r.simbolo }}</span> {{ r.situacao }}</small>
                <template v-if="r.comPrazo">
                  <small>{{ r.ate }}</small>
                  <small v-if="r.contagem">{{ r.contagem }}</small>
                </template>
                <small v-if="r.publicadaEm">Publicada em {{ dataDaVistoria(r.publicadaEm) }}</small>
              </span>
              <span class="vl-seta" aria-hidden="true"><AppIcon name="arrow-right" /></span>
            </NuxtLink>
          </li>
        </ul>

        <section v-if="papel === 'inquilino' && relatos" class="vl-problemas" aria-labelledby="vl-problemas-titulo">
          <h2 id="vl-problemas-titulo">Problemas no imóvel</h2>
          <p>Apareceu um problema durante a locação, como uma goteira? Avise a imobiliária por aqui, com fotos.</p>
          <NuxtLink :to="{ path: '/area-cliente/vistorias/problemas', query: route.query }" class="vl-item" data-testid="vistorias-problemas">
            <span class="vl-texto">
              <b>Ver e registrar problemas</b>
              <small>{{ resumoDosRelatos(relatos) }}</small>
            </span>
            <span class="vl-seta" aria-hidden="true"><AppIcon name="arrow-right" /></span>
          </NuxtLink>
        </section>

        <PortalBarraAcao v-if="alvoDaBarra" v-slot="{ bloqueada }" :rotulo="ROTULO_TIPO_VISTORIA[alvoDaBarra.tipo]">
          <NuxtLink
            :to="{ path: `/area-cliente/vistorias/${alvoDaBarra.id}`, query: route.query }"
            :class="bloqueada ? 'vl-sec' : 'vl-pri'"
            data-testid="vistorias-conferir"
          >
            Conferir e responder
          </NuxtLink>
        </PortalBarraAcao>
      </template>
    </template>
  </PortalPagina>
</template>

<style scoped>
.vl-lista {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.vl-item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 64px;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
  text-decoration: none;
}
/* A pendente se destaca pelo traço, não pela cor: o amarelo fica para o botão da barra. */
.vl-item--publicada {
  border: 2px solid var(--ink);
}
.vl-item:hover {
  background: var(--brand-ghost);
}
.vl-item:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.vl-ic {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--surface);
}
.vl-texto {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
.vl-texto b {
  font-size: var(--fs-ui);
}
.vl-texto small {
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
.vl-seta {
  flex: none;
  color: var(--ink-soft);
}
.vl-fiador {
  margin: 0;
  color: var(--ink-soft);
  font-size: var(--fs-ui);
}
.vl-problemas {
  display: grid;
  gap: 8px;
  margin-top: 24px;
}
.vl-problemas h2 {
  margin: 0;
  font-size: var(--fs-ui);
}
.vl-problemas p {
  margin: 0;
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
.vl-pri,
.vl-sec {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 10px;
  font-size: var(--fs-ui);
  font-weight: 700;
  text-decoration: none;
}
.vl-pri {
  background: var(--gestao-amarelo);
  color: #17171a;
}
/* Sem rede a barra volta ao cartão: o amarelo é só de ação que funciona (mesma troca do Financeiro). */
.vl-sec {
  border: 1px solid var(--line-2);
  background: var(--paper);
  color: var(--ink);
}
</style>
