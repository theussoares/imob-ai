<script setup lang="ts">
import { brl } from '../../../../domain/acoes-processo'
import { podeAprovar, tituloDoAnuncio, type Anuncio, type AnuncioNaFila, type CamposAnuncio } from '~~/shared/models/classificados'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property-type'

// Fila de moderação. O servidor é a autoridade em tudo que importa aqui (número conferido, edição que mudou no meio
// da aprovação, tenant); a tela só evita o clique que falharia e traduz a falha. O contato do anunciante (e-mail e
// WhatsApp) só existe nesta tela: nunca em rota pública nem na do próprio anunciante.
definePageMeta({ layout: 'gestao', middleware: 'gestao' })
useHead({ title: 'Fila de moderação · Gestão' })

const api = useGestaoApi()
const toast = useToast()
const lista = ref<AnuncioNaFila[]>([])
const erro = ref('')
const carregando = ref(true)
/** Aviso por anúncio (409 de aprovação, falha de rede numa ação): fica no cartão que o causou. */
const avisos = ref<Record<string, string>>({})
const ocupado = ref<string | null>(null)
const recusando = ref<string | null>(null)
const motivo = ref('')

async function carregar() {
  carregando.value = true
  erro.value = ''
  try {
    lista.value = await api.get<AnuncioNaFila[]>('/api/gestao/classificados/fila')
  } catch (e) {
    erro.value = (e as Error).message || 'Não foi possível carregar a fila.'
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)

const URL_FILA = '/api/gestao/classificados'
const statusDe = (e: unknown) => (e as { status?: number }).status
const msgDe = (e: unknown, reserva: string) => (e as Error).message || reserva

/** Convite de assumir conta expirado ou perdido: gera outro (o anterior deixa de valer), para o e-mail gravado. */
async function reenviarConvite(anuncianteId: string) {
  ocupado.value = `convite-${anuncianteId}`
  try {
    const r = await api.post<{ emailEnviado: boolean }>(`${URL_FILA}/anunciantes/${anuncianteId}/convite`, {})
    if (r.emailEnviado) toast.success('Convite reenviado ao proprietário.')
    else toast.error('O e-mail não saiu. Tente mais tarde.')
  } catch (e) {
    toast.error(msgDe(e, 'Não foi possível reenviar o convite.'))
  } finally {
    ocupado.value = null
  }
}

/** Edição de anúncio no ar (a pendência existe) ou anúncio novo (sem pendência, ainda em análise). */
const ehEdicao = (a: AnuncioNaFila) => a.situacao === 'no_ar'
const numeroEfetivo = (a: Anuncio) => a.pendencia?.campos.whatsapp ?? a.campos.whatsapp
const conferido = (a: AnuncioNaFila) => podeAprovar(a)

/** `wa.me` pede só dígitos com DDI; o número já está normalizado (55 + DDD + número). */
const linkWhatsapp = (a: AnuncioNaFila) => `https://wa.me/${numeroEfetivo(a).replace(/\D/g, '')}`
const numeroBonito = (n: string) => {
  const d = n.replace(/\D/g, '').replace(/^55/, '')
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : n
}

type Chave = keyof CamposAnuncio
const ROTULOS: Record<Chave, string> = {
  purpose: 'Finalidade',
  type: 'Tipo',
  price: 'Preço',
  neighborhood: 'Bairro',
  bedrooms: 'Quartos',
  bathrooms: 'Banheiros',
  parking: 'Vagas',
  area: 'Área',
  description: 'Descrição',
  whatsapp: 'WhatsApp',
}
const ORDEM: Chave[] = ['purpose', 'type', 'price', 'neighborhood', 'bedrooms', 'bathrooms', 'parking', 'area', 'description', 'whatsapp']
function formatar(k: Chave, v: CamposAnuncio[Chave] | undefined): string {
  if (v === undefined || v === null || v === '') return '—'
  if (k === 'purpose') return v === 'aluguel' ? 'Aluguel' : 'Venda'
  if (k === 'type') return PROPERTY_TYPE_LABELS[v as CamposAnuncio['type']] ?? String(v)
  if (k === 'price') return brl(Number(v))
  if (k === 'area') return `${v} m²`
  if (k === 'whatsapp') return numeroBonito(String(v))
  return String(v)
}

/** Linhas do cartão: edição mostra só o que a pendência muda («antes → depois»); anúncio novo mostra tudo. */
function linhas(a: AnuncioNaFila) {
  const pend = a.pendencia?.campos
  if (!pend) return ORDEM.map((k) => ({ chave: k, rotulo: ROTULOS[k], antes: null as string | null, depois: formatar(k, a.campos[k]) }))
  return ORDEM.filter((k) => pend[k] !== undefined && pend[k] !== a.campos[k]).map((k) => ({
    chave: k,
    rotulo: ROTULOS[k],
    antes: formatar(k, a.campos[k]),
    depois: formatar(k, pend[k]),
  }))
}
const mudaFotos = (a: AnuncioNaFila) => !!a.pendencia?.fotos
const fotosAtuais = (a: AnuncioNaFila) => a.fotos
const titulo = (a: AnuncioNaFila) => tituloDoAnuncio({ ...a.campos, ...(a.pendencia?.campos ?? {}) })
const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '')

function trocar(a: AnuncioNaFila, nova: Anuncio) {
  // A resposta é o anúncio sem o anunciante e as fotos assinadas: mescla em cima do item da fila, para o contato não sumir.
  lista.value = lista.value.map((x) => (x.propertyId === a.propertyId ? { ...x, ...nova } : x))
}
const tirar = (a: AnuncioNaFila) => (lista.value = lista.value.filter((x) => x.propertyId !== a.propertyId))

/**
 * 409 de conferir ou aprovar: o anunciante mexeu depois que a fila foi lida. Recarrega para o moderador ver o que
 * mudou e conferir de novo, em vez de repetir um clique que o servidor já recusou.
 */
async function mudouNoMeio(a: AnuncioNaFila) {
  await carregar()
  avisos.value = { ...avisos.value, [a.propertyId]: 'O anunciante alterou o anúncio enquanto você analisava. Veja o que mudou e confira o número de novo antes de aprovar.' }
}

async function conferir(a: AnuncioNaFila) {
  ocupado.value = a.propertyId
  avisos.value = { ...avisos.value, [a.propertyId]: '' }
  try {
    // A assinatura é a do que está na tela: o servidor só grava o número se o anúncio ainda for este.
    trocar(a, await api.post<Anuncio>(`${URL_FILA}/${a.propertyId}/conferir-numero`, { assinatura: a.assinatura }))
  } catch (e) {
    if (statusDe(e) === 409) await mudouNoMeio(a)
    else avisos.value = { ...avisos.value, [a.propertyId]: msgDe(e, 'Não foi possível registrar a conferência.') }
  } finally {
    ocupado.value = null
  }
}

async function aprovar(a: AnuncioNaFila) {
  if (!conferido(a)) return
  ocupado.value = a.propertyId
  avisos.value = { ...avisos.value, [a.propertyId]: '' }
  try {
    await api.post(`${URL_FILA}/${a.propertyId}/aprovar`, { assinatura: a.assinatura })
    tirar(a)
    toast.success('Anúncio aprovado.')
  } catch (e) {
    if (statusDe(e) === 409) {
      await mudouNoMeio(a)
    } else {
      avisos.value = { ...avisos.value, [a.propertyId]: msgDe(e, 'Não foi possível aprovar agora.') }
    }
  } finally {
    ocupado.value = null
  }
}

function abrirRecusa(a: AnuncioNaFila) {
  recusando.value = a.propertyId
  motivo.value = ''
}
async function recusar(a: AnuncioNaFila) {
  const texto = motivo.value.trim()
  if (!texto) return
  ocupado.value = a.propertyId
  avisos.value = { ...avisos.value, [a.propertyId]: '' }
  try {
    await api.post(`${URL_FILA}/${a.propertyId}/recusar`, { motivo: texto })
    tirar(a)
    recusando.value = null
    toast.success(ehEdicao(a) ? 'Edição recusada. O anúncio segue no ar como estava.' : 'Anúncio recusado.')
  } catch (e) {
    if (statusDe(e) === 409) {
      // O item já mudou (decidido por outra pessoa, ou o anunciante mexeu): o motivo digitado era para a versão antiga.
      recusando.value = null
      motivo.value = ''
      await carregar()
    }
    avisos.value = { ...avisos.value, [a.propertyId]: msgDe(e, 'Não foi possível recusar agora.') }
  } finally {
    ocupado.value = null
  }
}

const botao = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] no-underline hover:bg-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-50'
const botaoPrincipal = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--ink)] bg-[var(--ink)] px-4 font-bold text-[var(--paper)] disabled:cursor-not-allowed disabled:opacity-50'
</script>

<template>
  <section class="[display:grid] gap-4">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Fila de moderação</h1>
        <p class="mt-1 text-[var(--ink-soft)]">Anúncios novos e edições de anúncios no ar. Confira o número do anunciante antes de aprovar.</p>
      </div>
      <button type="button" :class="botao" :disabled="carregando" data-testid="fila-atualizar" @click="carregar">{{ carregando ? 'Atualizando…' : 'Atualizar' }}</button>
    </header>

    <p v-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]" data-testid="fila-erro">
      {{ erro }}
      <button type="button" class="ml-2 inline-flex min-h-11 cursor-pointer items-center underline" @click="carregar">Tentar de novo</button>
    </p>
    <div v-else-if="carregando && !lista.length" class="[display:grid] gap-2" aria-busy="true">
      <GestaoSkeletonCard v-for="n in 3" :key="n" />
    </div>
    <p v-else-if="!lista.length" class="m-0 rounded-[14px] border border-dashed border-[var(--line-2)] bg-[var(--paper)] p-5 text-[var(--ink-soft)]" data-testid="fila-vazia">
      Nada esperando moderação.
    </p>

    <ul v-else class="m-0 [display:grid] list-none gap-4 p-0">
      <li v-for="a in lista" :key="a.propertyId" class="[display:grid] gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" :data-testid="`fila-item-${a.propertyId}`">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 class="m-0 text-[length:var(--fs-title-sm)] font-bold">{{ titulo(a) }}</h2>
            <p class="m-0 text-[14px] text-[var(--ink-soft)]">{{ a.code }} · {{ ehEdicao(a) ? 'Edição de anúncio no ar' : 'Anúncio novo' }}<template v-if="a.pendencia"> · enviada em {{ quando(a.pendencia.enviadaEm) }}</template></p>
          </div>
        </div>

        <!-- Reincidência: um golpe retirado por denúncia que volta editado chega aqui como «em análise» comum; sem a
             marca o moderador aprovaria de novo sem saber. Texto, não só cor. -->
        <p v-if="a.removidoPorAbusoEm" role="note" class="m-0 rounded-lg border border-[#b91c1c] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[#7f1d1d]" data-testid="fila-removido-abuso">
          Atenção: removido por denúncia antes ({{ quando(a.removidoPorAbusoEm) }}). Confira com cuidado antes de aprovar de novo.
        </p>

        <div class="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-[14px]" data-testid="fila-anunciante">
          <strong>Anunciante</strong>
          <template v-if="a.anunciante">
            · {{ a.anunciante.nome }} · {{ a.anunciante.email }} · WhatsApp do anunciante: {{ numeroBonito(a.anunciante.whatsapp) }}
            <template v-if="a.anunciante.aguardaAssumir">
              · conta ainda não assumida pelo proprietário
              <button type="button" class="min-h-11 cursor-pointer font-bold underline disabled:cursor-wait disabled:opacity-60" :disabled="ocupado === `convite-${a.anunciante.id}`" data-testid="fila-reenviar-convite" @click="reenviarConvite(a.anunciante.id)">
                Reenviar convite
              </button>
            </template>
          </template>
          <template v-else> · não encontrado</template>
        </div>

        <dl class="m-0 [display:grid] gap-x-4 gap-y-1 text-[length:var(--fs-ui)] sm:grid-cols-[10rem_1fr]">
          <template v-for="l in linhas(a)" :key="l.chave">
            <dt class="font-semibold text-[var(--ink-soft)]">{{ l.rotulo }}</dt>
            <dd class="m-0 [overflow-wrap:anywhere]">
              <template v-if="l.antes !== null"><span class="text-[var(--ink-soft)] line-through">{{ l.antes }}</span> → <strong>{{ l.depois }}</strong></template>
              <template v-else>{{ l.depois }}</template>
            </dd>
          </template>
        </dl>
        <p v-if="a.pendencia && !linhas(a).length && !mudaFotos(a)" class="m-0 text-[var(--ink-soft)]">A edição não muda nenhum campo.</p>

        <div v-if="fotosAtuais(a).length" class="[display:grid] gap-1">
          <span class="text-[13px] font-bold text-[var(--ink-soft)]">{{ a.pendencia ? 'Fotos no ar agora' : 'Fotos' }} ({{ fotosAtuais(a).length }})</span>
          <ul class="m-0 flex list-none flex-wrap gap-2 p-0">
            <li v-for="f in fotosAtuais(a)" :key="f.id"><img :src="f.urlSm || f.url" :alt="`Foto ${f.position + 1} do anúncio ${a.code}`" width="120" height="90" loading="lazy" class="h-[90px] w-[120px] rounded-lg border border-[var(--line)] object-cover"></li>
          </ul>
        </div>
        <div v-if="a.fotosPendentes.length" class="[display:grid] gap-1" data-testid="fila-fotos-pendentes">
          <span class="text-[13px] font-bold text-[var(--ink-soft)]">Fotos aguardando aprovação ({{ a.fotosPendentes.length }})</span>
          <ul class="m-0 flex list-none flex-wrap gap-2 p-0">
            <li v-for="(f, i) in a.fotosPendentes" :key="f.path">
              <a :href="f.url || f.urlSm" target="_blank" rel="noopener noreferrer"><img :src="f.urlSm" :alt="`Foto pendente ${i + 1} do anúncio ${a.code}`" width="120" height="90" loading="lazy" class="h-[90px] w-[120px] rounded-lg border border-[var(--line)] object-cover"></a>
            </li>
          </ul>
        </div>
        <p v-if="!fotosAtuais(a).length && !a.fotosPendentes.length" class="m-0 text-[14px] text-[var(--ink-soft)]">Sem fotos.</p>

        <p v-if="avisos[a.propertyId]" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]" data-testid="fila-aviso">{{ avisos[a.propertyId] }}</p>

        <div class="[display:grid] gap-2 rounded-xl border border-[var(--line)] p-3">
          <p class="m-0 text-[14px]">
            Número a conferir: <strong>{{ numeroBonito(numeroEfetivo(a)) }}</strong>
            <span v-if="conferido(a)" class="ml-2 font-bold text-[var(--ink)]" data-testid="fila-conferido">Número conferido</span>
          </p>
          <div class="flex flex-wrap gap-2">
            <a :href="linkWhatsapp(a)" target="_blank" rel="noopener noreferrer" :class="botao" data-testid="fila-whatsapp">Abrir conversa no WhatsApp</a>
            <button type="button" :class="botao" :disabled="ocupado === a.propertyId || conferido(a)" data-testid="fila-conferir" @click="conferir(a)">Número conferido</button>
          </div>
        </div>

        <div v-if="recusando === a.propertyId" class="[display:grid] gap-2">
          <label :for="`motivo-${a.propertyId}`" class="font-semibold">Motivo da recusa (o anunciante recebe por e-mail)</label>
          <textarea :id="`motivo-${a.propertyId}`" v-model="motivo" maxlength="500" rows="3" required class="min-h-11 rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] p-3 text-[length:var(--fs-ui)] text-[var(--ink)]" data-testid="fila-motivo" />
          <p class="m-0 text-[13px] text-[var(--ink-soft)]">{{ motivo.length }} de 500 caracteres</p>
          <div class="flex flex-wrap gap-2">
            <button type="button" :class="botaoPrincipal" :disabled="!motivo.trim() || ocupado === a.propertyId" data-testid="fila-recusar-confirmar" @click="recusar(a)">Confirmar recusa</button>
            <button type="button" :class="botao" @click="recusando = null">Cancelar</button>
          </div>
        </div>
        <div v-else class="flex flex-wrap gap-2">
          <button type="button" :class="botaoPrincipal" :disabled="!conferido(a) || ocupado === a.propertyId" :title="conferido(a) ? undefined : 'Confira o número antes de aprovar'" data-testid="fila-aprovar" @click="aprovar(a)">Aprovar</button>
          <button type="button" :class="botao" :disabled="ocupado === a.propertyId" data-testid="fila-recusar" @click="abrirRecusa(a)">Recusar</button>
        </div>
        <p v-if="!conferido(a) && recusando !== a.propertyId" class="m-0 text-[13px] text-[var(--ink-soft)]">«Aprovar» libera depois de «Número conferido».</p>
      </li>
    </ul>
  </section>
</template>
