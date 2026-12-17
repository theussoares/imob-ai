<script setup lang="ts">
import { MOTIVO_DENUNCIA_LABELS, type DenunciaAnuncio, type DesfechoDenuncia } from '~~/shared/models/classificados'

// Denúncias abertas. «Tirar do ar» recusa o anúncio (o anunciante só volta editando, e a edição passa pela fila) e
// encerra todas as denúncias dele; «Manter» só encerra esta. Quem denuncia é anônimo: a tela mostra o motivo e o texto
// livre da denúncia, nunca dado de quem a enviou (o servidor não devolve).
definePageMeta({ layout: 'gestao', middleware: 'gestao' })
useHead({ title: 'Denúncias · Gestão' })

const api = useGestaoApi()
const toast = useToast()
const lista = ref<DenunciaAnuncio[]>([])
const erro = ref('')
const carregando = ref(true)
const ocupada = ref<string | null>(null)
const aviso = ref('')
/** Denúncia à espera da confirmação de «Tirar do ar»: derruba um anúncio e encerra todas as denúncias dele, sem volta pela tela. */
const confirmando = ref<string | null>(null)

async function carregar() {
  carregando.value = true
  erro.value = ''
  try {
    lista.value = await api.get<DenunciaAnuncio[]>('/api/gestao/classificados/denuncias')
  } catch (e) {
    erro.value = (e as Error).message || 'Não foi possível carregar as denúncias.'
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)

async function resolver(d: DenunciaAnuncio, desfecho: DesfechoDenuncia) {
  ocupada.value = d.id
  aviso.value = ''
  confirmando.value = null
  try {
    await api.post(`/api/gestao/classificados/denuncias/${d.id}/resolver`, { desfecho })
    // Tirar do ar encerra as outras denúncias do mesmo anúncio: recarrega a lista em vez de tirar só esta linha.
    if (desfecho === 'tirar_do_ar') await carregar()
    else lista.value = lista.value.filter((x) => x.id !== d.id)
    toast.success(desfecho === 'tirar_do_ar' ? 'Anúncio tirado do ar.' : 'Denúncia encerrada, anúncio mantido.')
  } catch (e) {
    aviso.value = (e as Error).message || 'Não foi possível resolver agora.'
    if ((e as { status?: number }).status === 409) await carregar()
  } finally {
    ocupada.value = null
  }
}

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
const botao = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-controle)] bg-[var(--paper)] px-4 font-bold text-[var(--ink)] no-underline hover:bg-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-50'
const botaoPerigo = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[#b91c1c] bg-[var(--paper)] px-4 font-bold text-[#7f1d1d] hover:bg-[var(--danger-ghost)] disabled:cursor-not-allowed disabled:opacity-50'
</script>

<template>
  <section class="[display:grid] gap-4">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Denúncias</h1>
        <p class="mt-1 text-[var(--ink-soft)]">Abertas, da mais antiga para a mais recente.</p>
      </div>
      <button type="button" :class="botao" :disabled="carregando" @click="carregar">{{ carregando ? 'Atualizando…' : 'Atualizar' }}</button>
    </header>

    <p v-if="aviso" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]">{{ aviso }}</p>
    <p v-if="erro" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]" data-testid="denuncias-erro">
      {{ erro }}
      <button type="button" class="ml-2 inline-flex min-h-11 cursor-pointer items-center underline" @click="carregar">Tentar de novo</button>
    </p>
    <div v-else-if="carregando && !lista.length" class="[display:grid] gap-2" aria-busy="true">
      <GestaoSkeletonCard v-for="n in 3" :key="n" />
    </div>
    <p v-else-if="!lista.length" class="m-0 rounded-[14px] border border-dashed border-[var(--line-2)] bg-[var(--paper)] p-5 text-[var(--ink-soft)]" data-testid="denuncias-vazio">Nenhuma denúncia aberta.</p>

    <ul v-else class="m-0 [display:grid] list-none gap-3 p-0">
      <li v-for="d in lista" :key="d.id" class="[display:grid] gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" :data-testid="`denuncia-${d.id}`">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <strong>{{ MOTIVO_DENUNCIA_LABELS[d.motivo] ?? d.motivo }}</strong>
          <span class="text-[14px] text-[var(--ink-soft)]">{{ quando(d.criadaEm) }}</span>
        </div>
        <p v-if="d.texto" class="m-0 [overflow-wrap:anywhere]">{{ d.texto }}</p>
        <p class="m-0 text-[14px]">
          Anúncio:
          <a v-if="d.code" :href="`/anuncio/${d.code}`" target="_blank" rel="noopener noreferrer" class="font-bold text-[var(--brand)]">{{ d.code }}</a>
          <span v-else class="text-[var(--ink-soft)]">código indisponível</span>
        </p>
        <div v-if="confirmando === d.id" class="[display:grid] gap-2 rounded-xl border border-[#b91c1c] p-3" role="alertdialog" :aria-label="`Confirmar a retirada do anúncio ${d.code ?? ''}`">
          <p class="m-0 font-bold text-[#7f1d1d]">Tirar este anúncio do ar? Ele é recusado e todas as denúncias dele são encerradas. O anunciante é avisado por e-mail.</p>
          <div class="flex flex-wrap gap-2">
            <button type="button" :class="botaoPerigo" :disabled="ocupada === d.id" data-testid="denuncia-tirar-confirmar" @click="resolver(d, 'tirar_do_ar')">Sim, tirar do ar</button>
            <button type="button" :class="botao" @click="confirmando = null">Cancelar</button>
          </div>
        </div>
        <div v-else class="flex flex-wrap gap-2">
          <button type="button" :class="botao" :disabled="ocupada === d.id" data-testid="denuncia-manter" @click="resolver(d, 'manter')">Manter e resolver</button>
          <button type="button" :class="botaoPerigo" :disabled="ocupada === d.id" data-testid="denuncia-tirar" @click="confirmando = d.id">Tirar do ar</button>
        </div>
      </li>
    </ul>
  </section>
</template>
