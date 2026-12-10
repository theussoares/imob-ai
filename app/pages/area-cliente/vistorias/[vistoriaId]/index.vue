<script setup lang="ts">
import { linhaDoItem, linhasDaComparacao, linhasDosAdendos, numeracao, resumoDaComparacao } from '~~/layers/gestao/domain/vistoria-modelo'
import type { ItemVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import type { MidiaNaTela } from '~~/layers/gestao/domain/vistoria-tela'
import { MAX_FOTOS_POR_ITEM, type MidiaVistoriaPortal, type VistoriaPortal } from '~~/shared/models/portal-vistoria'
import { classificarFalha } from '~~/shared/utils/session-error'
import { subirParaUrlAssinada } from '~~/shared/utils/upload-assinado'
import { dataDaVistoria, itensParaEnviar, ROTULO_TIPO_VISTORIA, rotuloSituacao, type ItemDoRascunho } from '~~/shared/utils/portal-vistoria'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Vistoria · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * Uma vistoria publicada: o laudo vigente (com as correções dos adendos marcadas e o «ver original» de cada
 * item corrigido) e, para o inquilino no prazo, aceitar ou contestar por item.
 *
 * É o destino do link do e-mail de publicação, que não sabe a locação nem o papel (`?l=&p=`). Sem eles, a tela
 * tenta as locações do cliente em que ele não é fiador, e ao achar fixa a seleção na URL. O servidor confere o
 * vínculo em cada tentativa, então tentar a locação errada é só um 404, não um vazamento. Alternativa
 * descartada: pôr a locação no link do e-mail. O link iria para a caixa de entrada com o código do contrato, e
 * continuaria precisando do papel.
 */
const route = useRoute()
const router = useRouter()
const { lista, carregada, selecionada } = usePortalLocacao()
const { carregar: recarregarLista } = usePortalVistorias()
const vistoriaId = computed(() => String(route.params.vistoriaId))

const v = ref<VistoriaPortal | null>(null)
const naoEncontrada = ref(false)
const erro = ref('')
const urlBase = computed(() => (v.value ? `/api/portal/locacoes/${encodeURIComponent(v.value.locacaoId)}/vistorias/${encodeURIComponent(v.value.id)}` : ''))

async function buscar(locacaoId: string, papel: string): Promise<VistoriaPortal | null> {
  try {
    return await portalFetch<VistoriaPortal>(`/api/portal/locacoes/${encodeURIComponent(locacaoId)}/vistorias/${encodeURIComponent(vistoriaId.value)}`, {
      query: { papel },
    })
  } catch (e) {
    if (classificarFalha(e) === 'nao_encontrado') return null
    throw e
  }
}

async function carregar() {
  erro.value = ''
  naoEncontrada.value = false
  const comUrl = typeof route.query.l === 'string' && route.query.l !== ''
  const sel = selecionada.value
  // Com `?l=` na URL vale só a seleção dela; sem, a selecionada primeiro e depois as outras (ver o topo).
  const candidatas = comUrl
    ? (sel && sel.papel !== 'fiador' ? [sel] : [])
    : [...(sel && sel.papel !== 'fiador' ? [sel] : []), ...lista.value.filter((x) => x.papel !== 'fiador' && !(x.id === sel?.id && x.papel === sel?.papel))]
  try {
    for (const c of candidatas) {
      const r = await buscar(c.id, c.papel)
      if (!r) continue
      v.value = r
      if (!comUrl || sel?.id !== c.id || sel?.papel !== c.papel) await router.replace({ query: { ...route.query, l: c.id, p: c.papel } })
      return
    }
    naoEncontrada.value = true
  } catch {
    erro.value = 'Não foi possível abrir a vistoria. Verifique sua conexão e tente de novo.'
  }
}
watch([carregada, vistoriaId], ([pronta]) => { if (pronta) void carregar() }, { immediate: true })

const numeros = computed(() => (v.value ? numeracao(v.value.laudo) : new Map<string, string>()))
const ordemDosItens = computed(() => v.value?.laudo.ambientes.flatMap((a) => a.itens.map((i) => i.id)) ?? [])
const original = computed(() => new Map(v.value?.original.ambientes.flatMap((a) => a.itens.map((i) => [i.id, i])) ?? []))
const entrada = computed(() => new Map(v.value?.entrada?.ambientes.flatMap((a) => a.itens.map((i) => [i.id, i])) ?? []))
// O «corrigido» marca onde; esta lista diz por quê, com as palavras que a imobiliária usou no adendo.
const adendos = computed(() => (v.value ? linhasDosAdendos(v.value.original, v.value.adendos) : []))
const corrigido = (i: ItemVigente) => Object.keys(i.origem).length > 0
const linhaOriginal = (id: string) => {
  const o = original.value.get(id)
  return o ? linhaDoItem({ ...o, origem: {} }) : ''
}
const linhaEntrada = (i: ItemVigente) => {
  const e = i.refEntradaId ? entrada.value.get(i.refEntradaId) : undefined
  return e ? linhaDoItem(e) : ''
}
/**
 * Na saída, só o que difere da entrada. A linha por item («Na entrada: …») já mostra o resto; o que só este
 * bloco mostra é o item que não está mais na saída, que lá não teria onde aparecer e é o que pesa na caução.
 */
const ROTULO_DIFERENCA = { igual: 'igual', mudou: 'mudou', novo: 'novo na saída', removido: 'não está na saída' } as const
const diferencas = computed(() => {
  if (!v.value?.entrada) return null
  const c = linhasDaComparacao(v.value.entrada, v.value.laudo)
  return { resumo: c.resumo, ambientes: c.ambientes.map((g) => ({ ...g, itens: g.itens.filter((i) => i.tipo !== 'igual') })).filter((g) => g.itens.length) }
})
const verOriginal = ref(new Set<string>())
const alternarOriginal = (id: string) => {
  const s = new Set(verOriginal.value)
  if (!s.delete(id)) s.add(id)
  verOriginal.value = s
}

const papel = computed(() => v.value?.papel ?? 'inquilino')
const situacao = computed(() => (v.value ? rotuloSituacao(v.value, v.value.papel) : ''))
const inquilino = computed(() => (v.value?.papel === 'inquilino' ? v.value : null))
/**
 * Contestada sem os itens gravados: o evento falhou depois do estado (o servidor deu 503). Só aqui o formulário
 * volta depois do prazo, porque o servidor aceita esse reenvio e mais nenhum.
 */
const reenvio = computed(() => inquilino.value?.estado === 'contestada' && !inquilino.value.contestacao)
const podeContestar = computed(() => !!inquilino.value && (inquilino.value.podeResponder || reenvio.value))

// ---- Fotos -------------------------------------------------------------------

const fotosDo = (alvoId: string, alvo: MidiaVistoriaPortal['alvoTipo'] = 'item') => v.value?.midias.filter((m) => m.alvoTipo === alvo && m.alvoId === alvoId) ?? []
/**
 * Só as fotos citadas na contestação. O servidor também devolve as que esta pessoa reservou e tirou do
 * rascunho antes de enviar; mostrá-las aqui diria que foram à imobiliária, e não foram.
 */
const fotosDaContestacao = (itemId: string, ids: readonly string[]) => fotosDo(itemId, 'contestacao').filter((m) => ids.includes(m.id))
const urls = ref<Record<string, string | null>>({})
const abrindoFotos = ref(new Set<string>())

/** URL de 60 s, pedida só ao abrir as fotos do item: o laudo tem dezenas de itens e quase ninguém abre todos. */
async function carregarUrl(midiaId: string) {
  if (!v.value) return
  try {
    const r = await portalFetch<{ url: string }>(`${urlBase.value}/midias/${encodeURIComponent(midiaId)}`, { query: { papel: v.value.papel } })
    urls.value = { ...urls.value, [midiaId]: r.url }
  } catch {
    urls.value = { ...urls.value, [midiaId]: null }
  }
}
async function abrirFotos(chave: string, midias: MidiaVistoriaPortal[]) {
  if (!v.value || abrindoFotos.value.has(chave)) return
  abrindoFotos.value = new Set(abrindoFotos.value).add(chave)
  await Promise.all(midias.map((m) => carregarUrl(m.id)))
}

/**
 * O portal não manda o mime e o payload público não ganha coluna só para isso. O servidor aceita `video/mp4` e
 * `video/quicktime` (.mov do iPhone, muitas vezes HEVC), então `video/mp4` aqui é um palpite otimista, não um
 * fato: o que cobre o `.mov` é o visualizador, que ao falhar mostra a mensagem de formato com «Baixar vídeo», e o
 * link «Baixar vídeo» ao lado do «▶ Vídeo». Alternativa descartada: expor o mime no payload público.
 */
const paraTela = (midias: MidiaVistoriaPortal[], legenda: string): MidiaNaTela[] =>
  midias.map((m, i) => ({
    id: m.id,
    tipo: m.tipo,
    mime: m.tipo === 'video' ? 'video/mp4' : 'image/jpeg',
    legenda: midias.length > 1 ? `${legenda} · ${i + 1} de ${midias.length}` : legenda,
  }))
/** Uma lista por item (e por item contestado), calculada uma vez por mudança de dados e não a cada render. */
const telaDoItem = computed(() => {
  const mapa = new Map<string, MidiaNaTela[]>()
  for (const a of v.value?.laudo.ambientes ?? []) {
    for (const i of a.itens) mapa.set(i.id, paraTela(fotosDo(i.id), `Item ${numeros.value.get(i.id)} ${i.nome}`))
  }
  return mapa
})
const telaDaContestacao = computed(() => {
  const mapa = new Map<string, MidiaNaTela[]>()
  for (const c of inquilino.value?.contestacao?.itens ?? []) {
    mapa.set(c.itemId, paraTela(fotosDaContestacao(c.itemId, c.midiaIds), 'Foto enviada na contestação'))
  }
  return mapa
})
const urlDaMidia = (id: string) => urls.value[id]
const visor = ref<{ midias: MidiaNaTela[]; inicial: number } | null>(null)
const abrirVisor = (midias: MidiaNaTela[] | undefined, inicial: number) => {
  if (midias?.length) visor.value = { midias, inicial }
}
/** O visualizador já limita a uma renovação por mídia a cada abertura; aqui só se busca a URL de novo. */
const renovarUrl = (id: string) => void carregarUrl(id)

// ---- Contestação ---------------------------------------------------------------

const rascunho = reactive<Record<string, ItemDoRascunho>>({})
const contestando = computed(() => ordemDosItens.value.filter((id) => rascunho[id]))
const enviando = ref(false)
const erroEnvio = ref('')

function contestarItem(id: string) {
  if (!rascunho[id]) rascunho[id] = { texto: '', midias: [] }
}
function desistirDoItem(id: string) {
  delete rascunho[id]
}

/**
 * Foto da contestação: reduzida no aparelho, reservada no servidor, enviada direto ao Storage e confirmada (o
 * servidor confere os bytes). O id nasce aqui, para o reenvio da mesma foto não criar outra reserva.
 */
async function adicionarFotos(itemId: string, ev: Event) {
  const input = ev.target as HTMLInputElement
  const arquivos = [...(input.files ?? [])]
  input.value = ''
  const item = rascunho[itemId]
  if (!item || !v.value) return
  for (const f of arquivos.slice(0, Math.max(0, MAX_FOTOS_POR_ITEM - item.midias.length))) {
    const midia = reactive({ id: crypto.randomUUID(), estado: 'enviando' as 'enviando' | 'confirmada' | 'falhou' })
    item.midias.push(midia)
    try {
      const img = await resizeForUpload(f, 1920, 'image/jpeg')
      const inicio = await portalFetch<{ jaConfirmada: boolean; uploadUrl?: string }>(`${urlBase.value}/midias`, {
        method: 'POST',
        body: {
          id: midia.id,
          alvoTipo: 'contestacao',
          alvoId: itemId,
          tipo: 'foto',
          mime: img.contentType,
          tamanho: img.blob.size,
          capturadaEm: f.lastModified ? new Date(f.lastModified).toISOString() : null,
        },
      })
      if (!inicio.jaConfirmada && inicio.uploadUrl) {
        await subirParaUrlAssinada(inicio.uploadUrl, img.blob, img.contentType)
        await portalFetch(`${urlBase.value}/midias/${encodeURIComponent(midia.id)}/confirmar`, { method: 'POST' })
      }
      midia.estado = 'confirmada'
    } catch {
      midia.estado = 'falhou'
    }
  }
}
function removerFoto(itemId: string, id: string) {
  const item = rascunho[itemId]
  if (item) item.midias = item.midias.filter((m) => m.id !== id)
}

async function enviarContestacao() {
  erroEnvio.value = ''
  const corpo = itensParaEnviar(ordemDosItens.value, rascunho)
  if (!corpo.ok) return void (erroEnvio.value = corpo.erro)
  enviando.value = true
  try {
    v.value = await portalFetch<VistoriaPortal>(`${urlBase.value}/contestar`, { method: 'POST', body: { itens: corpo.itens } })
    for (const id of Object.keys(rascunho)) delete rascunho[id]
    void recarregarLista()
  } catch (e) {
    erroEnvio.value = mensagemDoServidor(e) ?? 'Não foi possível enviar a contestação. Verifique sua conexão e tente de novo.'
    // O 503 deixa a vistoria contestada sem os itens: recarregar mostra o formulário de reenvio com o rascunho.
    if (statusDe(e) === 503) await recarregarSemPerderRascunho()
  } finally {
    enviando.value = false
  }
}
async function recarregarSemPerderRascunho() {
  if (!v.value) return
  const r = await buscar(v.value.locacaoId, v.value.papel).catch(() => null)
  if (r) v.value = r
}

// ---- Aceite --------------------------------------------------------------------

const confirmandoAceite = ref(false)
const aceitando = ref(false)
async function aceitar() {
  erroEnvio.value = ''
  aceitando.value = true
  try {
    v.value = await portalFetch<VistoriaPortal>(`${urlBase.value}/aceitar`, { method: 'POST' })
    confirmandoAceite.value = false
    void recarregarLista()
  } catch (e) {
    erroEnvio.value = mensagemDoServidor(e) ?? 'Não foi possível registrar o aceite. Verifique sua conexão e tente de novo.'
  } finally {
    aceitando.value = false
  }
}

const statusDe = (e: unknown) => (e as { statusCode?: number; status?: number })?.statusCode ?? (e as { status?: number })?.status
/** 409 e 422 trazem a frase do servidor («O prazo para responder terminou.»); o resto, a frase genérica. */
function mensagemDoServidor(e: unknown): string | null {
  const s = statusDe(e)
  const msg = (e as { data?: { statusMessage?: string; message?: string } })?.data
  return s === 409 || s === 422 || s === 503 ? (msg?.statusMessage ?? msg?.message ?? null) : null
}

const dataCurta = (iso: string | null) => (iso ? dataDaVistoria(iso) : '')
const nomeDo = (id: string) => original.value.get(id)?.nome ?? ''
</script>

<template>
  <PortalPagina :titulo="v ? ROTULO_TIPO_VISTORIA[v.tipo] : 'Vistoria'" :subtitulo="v?.imovel.endereco ?? ''">
    <p v-if="erro" class="vi-erro" role="alert">{{ erro }}</p>
    <PortalVazio
      v-else-if="naoEncontrada"
      titulo="Vistoria não encontrada"
      texto="Ela pode ser de outro contrato, ou ainda não ter sido publicada pela imobiliária. Confira em Vistorias."
    />
    <template v-else-if="v">
      <section class="vi-topo" aria-label="Situação">
        <p class="vi-situacao" data-testid="vistoria-situacao">{{ situacao }}</p>
        <p v-if="v.publicadaEm" class="vi-meta">Publicada em {{ dataCurta(v.publicadaEm) }}</p>
        <div class="vi-acoes">
          <NuxtLink :to="{ path: `/area-cliente/vistorias/${v.id}/laudo`, query: route.query }" class="vi-btn" data-testid="vistoria-pdf">
            <AppIcon name="download" /> Baixar PDF
          </NuxtLink>
          <button
            v-if="inquilino?.podeResponder && !confirmandoAceite"
            type="button"
            class="vi-btn vi-btn-forte"
            data-testid="vistoria-aceitar"
            @click="confirmandoAceite = true"
          >
            Aceitar vistoria
          </button>
        </div>
        <div v-if="confirmandoAceite" class="vi-confirma" role="group" aria-labelledby="vi-confirma-t">
          <p id="vi-confirma-t"><b>Aceitar o laudo como está?</b> Depois do aceite não dá para contestar nenhum item.</p>
          <div class="vi-acoes">
            <button type="button" class="vi-btn vi-btn-forte" :disabled="aceitando" data-testid="vistoria-aceitar-confirma" @click="aceitar">
              {{ aceitando ? 'Registrando…' : 'Sim, aceitar' }}
            </button>
            <button type="button" class="vi-btn" :disabled="aceitando" @click="confirmandoAceite = false">Voltar</button>
          </div>
        </div>
        <p v-if="inquilino?.podeResponder" class="vi-meta">
          Discorda de algum item? Use «Contestar este item» em cada um e envie tudo junto no fim da página.
        </p>
        <p v-if="reenvio" class="vi-erro" role="alert">
          Sua contestação não chegou completa à imobiliária. Marque os itens de novo e envie.
        </p>
        <p v-if="erroEnvio && !contestando.length" class="vi-erro" role="alert">{{ erroEnvio }}</p>
      </section>

      <section v-if="inquilino?.contestacao" class="vi-bloco" aria-labelledby="vi-cont">
        <h2 id="vi-cont">Sua contestação, enviada em {{ dataCurta(inquilino.contestacao.enviadaEm) }}</h2>
        <ul class="vi-itens">
          <li v-for="c in inquilino.contestacao.itens" :key="c.itemId" class="vi-item">
            <b>{{ numeros.get(c.itemId) }} · {{ nomeDo(c.itemId) }}</b>
            <p class="vi-texto">{{ c.texto }}</p>
            <template v-if="c.midiaIds.length">
              <button v-if="!abrindoFotos.has(`c:${c.itemId}`)" type="button" class="vi-link" @click="abrirFotos(`c:${c.itemId}`, fotosDaContestacao(c.itemId, c.midiaIds))">
                Ver {{ c.midiaIds.length }} foto(s) enviada(s)
              </button>
              <div v-else class="vi-fotos">
                <template v-for="(m, n) in telaDaContestacao.get(c.itemId)" :key="m.id">
                  <button v-if="m.tipo === 'foto' && urls[m.id]" type="button" class="vi-foto" :aria-label="`Abrir ${m.legenda}`" @click="abrirVisor(telaDaContestacao.get(c.itemId), n)">
                    <img :src="urls[m.id]!" alt="" loading="lazy" />
                  </button>
                  <template v-else-if="m.tipo === 'video'">
                    <button type="button" class="vi-video" @click="abrirVisor(telaDaContestacao.get(c.itemId), n)">▶ Vídeo</button>
                    <a v-if="urls[m.id]" class="vi-video" :href="urls[m.id]!" download>Baixar vídeo</a>
                  </template>
                </template>
              </div>
            </template>
          </li>
        </ul>
      </section>

      <section v-if="adendos.length" class="vi-bloco" aria-labelledby="vi-adendos" data-testid="vistoria-adendos">
        <h2 id="vi-adendos">O laudo foi corrigido</h2>
        <div v-for="ad in adendos" :key="ad.numero">
          <p class="vi-meta">Adendo {{ ad.numero }}, de {{ dataCurta(ad.publicadoEm) }}</p>
          <ul class="vi-itens">
            <li v-for="(i, n) in ad.itens" :key="n" class="vi-item">
              <b>{{ i.item }}</b>
              <p class="vi-texto">Passou a {{ i.mudancas }}.</p>
              <p class="vi-meta">Por quê: {{ i.justificativa }}</p>
            </li>
          </ul>
        </div>
      </section>

      <section v-if="diferencas" class="vi-bloco" aria-labelledby="vi-dif" data-testid="vistoria-comparacao">
        <h2 id="vi-dif">O que mudou desde a entrada</h2>
        <p class="vi-meta">{{ resumoDaComparacao(diferencas.resumo) }}</p>
        <div v-for="g in diferencas.ambientes" :key="g.ambiente">
          <p class="vi-meta"><b>{{ g.ambiente }}</b></p>
          <ul class="vi-itens">
            <li v-for="(i, n) in g.itens" :key="n" class="vi-item" data-testid="comparacao-item">
              <p class="vi-linha"><b>{{ i.nome }}</b> <span class="vi-tag">{{ ROTULO_DIFERENCA[i.tipo] }}</span></p>
              <p class="vi-meta">Na entrada: {{ i.entrada || '—' }}</p>
              <p class="vi-meta">Na saída: {{ i.saida || '—' }}</p>
            </li>
          </ul>
        </div>
      </section>

      <section v-for="a in v.laudo.ambientes" :key="a.id" class="vi-bloco" :aria-labelledby="`amb-${a.id}`">
        <h2 :id="`amb-${a.id}`">{{ numeros.get(a.id) }}. {{ a.nome }}</h2>
        <ul class="vi-itens">
          <li v-for="i in a.itens" :key="i.id" class="vi-item" :data-testid="`item-${i.id}`">
            <p class="vi-linha">
              <b>{{ numeros.get(i.id) }}</b> {{ linhaDoItem(i) }}
              <span v-if="corrigido(i)" class="vi-tag">corrigido</span>
            </p>
            <p v-if="linhaEntrada(i)" class="vi-meta">Na entrada: {{ linhaEntrada(i) }}</p>
            <button v-if="corrigido(i)" type="button" class="vi-link" @click="alternarOriginal(i.id)">
              {{ verOriginal.has(i.id) ? 'Esconder o original' : 'Ver original' }}
            </button>
            <p v-if="verOriginal.has(i.id)" class="vi-original">Original: {{ linhaOriginal(i.id) }}</p>

            <template v-if="fotosDo(i.id).length">
              <button v-if="!abrindoFotos.has(i.id)" type="button" class="vi-link" @click="abrirFotos(i.id, fotosDo(i.id))">
                Ver {{ fotosDo(i.id).length }} {{ fotosDo(i.id).length === 1 ? 'foto' : 'fotos' }}
              </button>
              <div v-else class="vi-fotos">
                <template v-for="(m, n) in telaDoItem.get(i.id)" :key="m.id">
                  <button v-if="m.tipo === 'foto' && urls[m.id]" type="button" class="vi-foto" :aria-label="`Abrir ${m.legenda}`" @click="abrirVisor(telaDoItem.get(i.id), n)">
                    <img :src="urls[m.id]!" :alt="`Foto do item ${i.nome}`" loading="lazy" />
                  </button>
                  <template v-else-if="m.tipo === 'video'">
                    <button type="button" class="vi-video" @click="abrirVisor(telaDoItem.get(i.id), n)">▶ Vídeo</button>
                    <a v-if="urls[m.id]" class="vi-video" :href="urls[m.id]!" download>Baixar vídeo</a>
                  </template>
                </template>
              </div>
            </template>

            <template v-if="podeContestar">
              <button v-if="!rascunho[i.id]" type="button" class="vi-link vi-contestar" :data-testid="`contestar-${i.id}`" @click="contestarItem(i.id)">
                Contestar este item
              </button>
              <div v-else class="vi-rascunho">
                <label :for="`txt-${i.id}`">O que está diferente neste item?</label>
                <textarea :id="`txt-${i.id}`" v-model="rascunho[i.id]!.texto" maxlength="2000" rows="3" />
                <ul v-if="rascunho[i.id]!.midias.length" class="vi-anexos">
                  <li v-for="m in rascunho[i.id]!.midias" :key="m.id">
                    {{ m.estado === 'enviando' ? 'Enviando foto…' : m.estado === 'confirmada' ? 'Foto anexada' : 'A foto não subiu' }}
                    <button type="button" class="vi-link" :disabled="m.estado === 'enviando'" @click="removerFoto(i.id, m.id)">Remover</button>
                  </li>
                </ul>
                <div class="vi-acoes">
                  <label v-if="rascunho[i.id]!.midias.length < MAX_FOTOS_POR_ITEM" class="vi-btn">
                    <AppIcon name="plus" /> Anexar foto
                    <input type="file" accept="image/*" multiple class="vi-escondido" @change="adicionarFotos(i.id, $event)" />
                  </label>
                  <button type="button" class="vi-btn" @click="desistirDoItem(i.id)">Não contestar este item</button>
                </div>
              </div>
            </template>
          </li>
        </ul>
      </section>

      <div v-if="contestando.length" class="vi-barra" role="region" aria-label="Enviar contestação">
        <p>{{ contestando.length }} {{ contestando.length === 1 ? 'item marcado' : 'itens marcados' }} para contestar.</p>
        <p v-if="erroEnvio" class="vi-erro" role="alert">{{ erroEnvio }}</p>
        <button type="button" class="vi-btn vi-btn-forte" :disabled="enviando" data-testid="vistoria-enviar-contestacao" @click="enviarContestacao">
          {{ enviando ? 'Enviando…' : 'Enviar contestação' }}
        </button>
      </div>

      <GestaoVisualizadorMidia
        :midias="visor?.midias ?? []"
        :inicial="visor?.inicial ?? null"
        :url="urlDaMidia"
        @fechar="visor = null"
        @renovar="renovarUrl"
      />
    </template>
  </PortalPagina>
</template>

<style scoped>
.vi-topo,
.vi-bloco {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.vi-situacao {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 800;
}
.vi-meta {
  margin: 6px 0 0;
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
.vi-bloco h2 {
  margin: 0 0 6px;
  font-size: var(--fs-body);
  font-weight: 800;
}
.vi-itens {
  margin: 0;
  padding: 0;
  list-style: none;
}
.vi-item {
  padding: 12px 0;
  border-top: 1px solid var(--line);
}
.vi-item:first-child {
  border-top: 0;
}
.vi-linha,
.vi-texto,
.vi-original {
  margin: 0;
  font-size: var(--fs-ui);
  overflow-wrap: anywhere;
}
.vi-original {
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink-soft);
}
.vi-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--brand-ghost);
  font-size: var(--fs-caption);
  font-weight: 700;
}
.vi-acoes {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.vi-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}
.vi-btn:hover {
  background: var(--brand-ghost);
}
.vi-btn-forte {
  border-color: var(--brand);
  background: var(--brand);
  color: var(--on-brand);
}
.vi-btn-forte:hover {
  background: var(--brand);
  opacity: 0.9;
}
.vi-btn:disabled {
  cursor: wait;
  opacity: 0.6;
}
.vi-btn:focus-visible,
.vi-link:focus-visible,
textarea:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.vi-link {
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  text-decoration: underline;
  cursor: pointer;
}
/* «Ver original» e «Ver N fotos» são botões inline lado a lado, e o template não deixa espaço entre eles:
   sem esta margem saíam colados como «Ver originalVer 1 foto». Margem e não um container flex porque os dois
   são condicionais e o «Original:» aberto entra entre eles; o seletor de vizinho só age quando estão juntos.
   O «Contestar» fica de fora: ele é bloco, na linha de baixo, e a margem só o desalinharia. */
.vi-item > .vi-link + .vi-link:not(.vi-contestar) {
  margin-left: 20px;
}
.vi-contestar {
  display: block;
}
.vi-confirma {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface);
}
.vi-confirma p {
  margin: 0;
  font-size: var(--fs-ui);
}
.vi-rascunho {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
  padding: 12px;
  border-radius: 10px;
  background: var(--surface);
}
.vi-rascunho label:first-child {
  font-size: var(--fs-label);
  font-weight: 700;
}
textarea {
  width: 100%;
  padding: 10px;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-ui);
}
.vi-anexos {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--fs-caption);
}
.vi-anexos li {
  display: flex;
  align-items: center;
  gap: 10px;
}
.vi-escondido {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.vi-fotos {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
  margin-top: 8px;
}
.vi-foto {
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
.vi-foto img {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: 8px;
}
.vi-video {
  display: inline-flex;
  align-items: center;
  text-decoration: none;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid currentColor;
  border-radius: 8px;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.vi-barra {
  position: sticky;
  /* No celular o dock fixo (z-index 30, no layout) cobre o pé da tela e o toque em «Enviar contestação» caía
     numa aba, perdendo os itens marcados. A variável vem da raiz do layout e vale 0 fora do celular. Sem
     z-index de propósito: a barra só sobe em posição, não deve ficar por cima do dock. */
  bottom: calc(12px + var(--portal-dock-h, 0px));
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--line-2);
  border-radius: 14px;
  background: var(--paper);
  box-shadow: 0 6px 20px rgb(0 0 0 / 0.12);
}
.vi-barra p {
  margin: 0;
  font-size: var(--fs-ui);
  font-weight: 700;
}
.vi-erro {
  margin: 8px 0 0;
  color: var(--danger);
  font-size: var(--fs-ui);
  font-weight: 700;
}
</style>
