<script setup lang="ts">
import { linhaDoItem, linhasDaComparacao, linhasDosAdendos, numeracao, resumoDaComparacao } from '~~/layers/gestao/domain/vistoria-modelo'
import type { Ref } from 'vue'
import type { ItemVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import type { MidiaNaTela } from '~~/layers/gestao/domain/vistoria-tela'
import { MAX_FOTOS_POR_ITEM, type MidiaVistoriaPortal, type VistoriaPortal } from '~~/shared/models/portal-vistoria'
import { statusDe } from '~~/shared/utils/portal-falha'
import { classificarFalha } from '~~/shared/utils/session-error'
import { subirParaUrlAssinada } from '~~/shared/utils/upload-assinado'
import {
  ambienteParaContestar,
  contadorDeCaracteres,
  contagemDoPrazo,
  dataDaVistoria,
  falhaDaResposta,
  frasePrazo,
  itensParaEnviar,
  itensQueMudaram,
  msAtePrazo,
  ROTULO_TIPO_VISTORIA,
  rotuloDoAmbiente,
  rotuloSituacao,
  simboloDaSituacao,
  TEXTO_VISTORIA,
  type ItemDoRascunho,
  type MidiaDoRascunho,
  type SaidaResposta,
} from '~~/shared/utils/portal-vistoria'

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
const { lista, carregada, selecionada, recarregarLista: recarregarListaContratos } = usePortalLocacao()
const { carregar: recarregarLista } = usePortalVistorias()
const vistoriaId = computed(() => String(route.params.vistoriaId))

/**
 * Sem rede ou com a sessão expirada, o que responde à vistoria (contestar, aceitar, enviar) fica `aria-disabled`
 * e não `disabled`: o botão segue no foco e o motivo, ligado por `aria-describedby`, é lido. O navegador ainda
 * entrega o clique e o Enter, então cada handler confere `bloqueio`. Um objeto de atributos só, ligado com
 * `v-bind` em cada botão, em vez de repetir o par em todos. «Laudo para impressão» e as abas ficam de fora: são
 * navegação, e o laudo já carregado continua legível sem rede.
 */
const bloqueio = usePortalBloqueio('vistoria')
const attrsBloqueio = computed(() => (bloqueio.value ? { 'aria-disabled': 'true' as const, 'aria-describedby': 'vi-motivo' } : {}))
/**
 * «Tentar de novo» (da carga e de cada foto) chama o servidor de novo, mas não é «responder à vistoria»: o
 * motivo é o de `atualizar`. Cada botão aponta para o motivo ao lado dele (`idMotivo`), porque uma foto por
 * falha pode coexistir na tela e um id só ficaria duplicado. «Anexar foto» não entra: redimensionar é local.
 */
const bloqueioTentar = usePortalBloqueio('atualizar')
const attrsTentar = (idMotivo: string) =>
  bloqueioTentar.value ? { 'aria-disabled': 'true' as const, 'aria-describedby': idMotivo } : {}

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

/**
 * Fiador com `?l=` na URL: a tela só avisa. Sem esta saída, `carregar` cairia em «não encontrada» (nenhuma
 * candidata) e o fiador leria que a vistoria «pode ser de outro contrato», quando o fato é que vistoria não é
 * dele. Também garante que nenhuma chamada a `/vistorias` parta daqui.
 */
const comUrl = computed(() => typeof route.query.l === 'string' && route.query.l !== '')
const fiador = computed(() => comUrl.value && selecionada.value?.papel === 'fiador')

async function carregar() {
  erro.value = ''
  naoEncontrada.value = false
  if (fiador.value) return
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
const inquilino = computed(() => (v.value?.papel === 'inquilino' ? v.value : null))
/**
 * Contestada sem os itens gravados: o evento falhou depois do estado (o servidor deu 503). Só aqui o formulário
 * volta depois do prazo, porque o servidor aceita esse reenvio e mais nenhum.
 */
const reenvio = computed(() => inquilino.value?.estado === 'contestada' && !inquilino.value.contestacao)
const podeContestar = computed(() => !!inquilino.value && (inquilino.value.podeResponder || reenvio.value))

// ---- Relógio e caixa da situação ------------------------------------------------

/**
 * Mesma ideia da lista: `agora` anda de minuto em minuto (a contagem arredonda para baixo em horas e dias) e um
 * `setTimeout` no instante do prazo busca a vistoria de novo, porque quem decide se virou decurso é o servidor.
 * A busca do timer NÃO usa `carregar`: ela mexe em `erro`/`naoEncontrada` e trocaria a tela por um erro no meio
 * de uma contestação em edição; `recarregarSemPerderRascunho` só troca `v`.
 */
const agora = ref(new Date())
let intervalo: ReturnType<typeof setInterval> | undefined
let aoVencer: ReturnType<typeof setTimeout> | undefined
let desmontada = false
/**
 * Chave de quem armou o relógio, tirada da vistoria CARREGADA e não de `selecionada`: na entrada pelo link do
 * e-mail (sem `?l=`) `carregar` grava `v` antes do `router.replace` que fixa a locação, e o watch de `v` arma o
 * relógio ainda com a seleção antiga. Uma chave vinda da seleção mudaria logo depois e o recarregamento do
 * prazo seria descartado como se a pessoa tivesse saído da tela.
 */
const chaveDaTela = () => `${vistoriaId.value}:${v.value?.id ?? ''}:${v.value?.locacaoId ?? ''}:${v.value?.papel ?? ''}`

function limparRelogio() {
  if (intervalo) clearInterval(intervalo)
  if (aoVencer) clearTimeout(aoVencer)
  intervalo = aoVencer = undefined
}
function armarRelogio(comPrazo = true) {
  limparRelogio()
  if (!import.meta.client || desmontada || !v.value) return
  agora.value = new Date()
  intervalo = setInterval(() => (agora.value = new Date()), 60_000)
  const ms = comPrazo && v.value.estado === 'publicada' ? msAtePrazo(v.value.prazoAte, agora.value) : null
  if (ms !== null) {
    const chave = chaveDaTela()
    aoVencer = setTimeout(() => void aoPrazo(chave), ms)
  }
}
/**
 * O prazo pode vencer depois de a pessoa trocar de vistoria: com a chave diferente não se rearma o prazo da que
 * saiu, mas o intervalo de 60 s volta, para a contagem nunca congelar (o watch de `v` rearma tudo quando a nova chegar).
 * `agora` é atualizado antes da busca: no instante do prazo `contagemDoPrazo` devolve `null` e a contagem some.
 */
async function aoPrazo(chave: string) {
  limparRelogio()
  agora.value = new Date()
  await recarregarSemPerderRascunho(chave)
  // A lista (e a faixa de «locação encerrada», que lê as vistorias dela) também envelhece com o prazo: só
  // recarregar `v` deixava a faixa dizendo que a vistoria ainda podia ser respondida. Sem rede, não: a falha
  // esvazia a lista (é assim que o 404 do módulo desligado esconde o menu) e a aba «Vistorias» sumiria.
  if (!bloqueioTentar.value) void recarregarLista()
  armarRelogio(chave === chaveDaTela())
}
watch(() => [v.value?.id, v.value?.estado, v.value?.prazoAte], () => armarRelogio(), { immediate: true })
onBeforeUnmount(() => {
  desmontada = true
  limparRelogio()
})

const contagem = computed(() => (v.value?.estado === 'publicada' && v.value.prazoAte ? contagemDoPrazo(v.value.prazoAte, agora.value) : null))
const mudaram = computed(() => (v.value?.entrada ? itensQueMudaram(v.value.entrada, v.value.laudo) : new Set<string>()))

/**
 * A caixa de situação: símbolo + linhas, por estado e papel. É conteúdo da página, e não aviso (`role="status"`
 * faria o leitor de tela interromper a leitura a cada renovação da contagem).
 */
const caixa = computed(() => {
  const x = v.value
  if (!x) return null
  const simbolo = simboloDaSituacao(x.estado, x.prazoAte)
  const rotulo = rotuloSituacao(x, x.papel)
  const inq = x.papel === 'inquilino'
  const linhas: string[] = []
  let titulo = rotulo
  if (x.estado === 'publicada' && x.prazoAte) {
    if (inq) {
      titulo = 'Aguardando sua resposta'
      linhas.push(`Responda ${frasePrazo(x.prazoAte)}. ${TEXTO_VISTORIA.silencio}${x.adendos.length ? ' Novo prazo de 5 dias.' : ''}`)
    } else {
      linhas.push(`Horário de Mato Grosso do Sul. Quem responde é o inquilino. ${TEXTO_VISTORIA.silencio}`)
    }
  } else if (x.estado === 'publicada') {
    titulo = inq ? TEXTO_VISTORIA.semPrazo : 'Publicada'
  } else if (x.estado === 'contestada' && inq) {
    titulo = TEXTO_VISTORIA.contestada
  } else if (x.estado === 'aceita' && inq) {
    linhas.push(TEXTO_VISTORIA.aceitaDetalhe)
  } else if (x.estado === 'aprovada_por_decurso') {
    linhas.push(TEXTO_VISTORIA.decursoDetalhe)
  } else if (x.estado === 'substituida' && inq) {
    linhas.push(TEXTO_VISTORIA.substituidaDetalhe)
  }
  return { simbolo, titulo, linhas, comContagem: inq && x.estado === 'publicada' && !!x.prazoAte }
})

// ---- Fotos -------------------------------------------------------------------

const fotosDo = (alvoId: string, alvo: MidiaVistoriaPortal['alvoTipo'] = 'item') => v.value?.midias.filter((m) => m.alvoTipo === alvo && m.alvoId === alvoId) ?? []
/**
 * Só as fotos citadas na contestação. O servidor também devolve as que esta pessoa reservou e tirou do
 * rascunho antes de enviar; mostrá-las aqui diria que foram à imobiliária, e não foram.
 */
const fotosDaContestacao = (itemId: string, ids: readonly string[]) => fotosDo(itemId, 'contestacao').filter((m) => ids.includes(m.id))
const urls = ref<Record<string, string | null>>({})
/** Quando cada URL foi pedida. Fora da reatividade: só `garantirUrls` lê, e a tela reage a `urls`. */
const urlPedidaEm = new Map<string, number>()
/** A URL vale 60 s; refazer aos 45 s deixa folga para a pessoa abrir o visualizador sem pegar uma vencida. */
const VALIDADE_URL_MS = 45_000

/**
 * URL de 60 s, pedida só ao abrir o ambiente: o laudo tem centenas de mídias e quase ninguém abre todas.
 * Falha de uma renovação não apaga a URL anterior (ela ainda pode estar viva e a miniatura já está na tela).
 */
async function carregarUrl(midiaId: string) {
  if (!v.value) return
  try {
    const r = await portalFetch<{ url: string }>(`${urlBase.value}/midias/${encodeURIComponent(midiaId)}`, { query: { papel: v.value.papel } })
    urls.value = { ...urls.value, [midiaId]: r.url }
    urlPedidaEm.set(midiaId, Date.now())
  } catch {
    urlPedidaEm.delete(midiaId)
    if (!urls.value[midiaId]) urls.value = { ...urls.value, [midiaId]: null }
  }
}
/**
 * Abrir o mesmo ambiente de novo não refaz o que ainda vale. A marca de hora entra antes do `await` para dois
 * toggles seguidos (o do clique e o do `open` que `abrirAmbiente` põe) não pedirem as mesmas URLs duas vezes.
 */
async function garantirUrls(midias: readonly MidiaVistoriaPortal[]) {
  const t = Date.now()
  const faltam = midias.filter((m) => {
    const em = urlPedidaEm.get(m.id)
    return em === undefined || t - em > VALIDADE_URL_MS
  })
  for (const m of faltam) urlPedidaEm.set(m.id, t)
  await Promise.all(faltam.map((m) => carregarUrl(m.id)))
}

/**
 * O portal não manda o mime e o payload público não ganha coluna só para isso. O servidor aceita `video/mp4` e
 * `video/quicktime` (.mov do iPhone, muitas vezes HEVC), então `video/mp4` aqui é um palpite otimista, não um
 * fato: o que cobre o `.mov` é o visualizador, que ao falhar mostra a mensagem de formato com «Baixar vídeo».
 * Por isso a miniatura do vídeo não leva mais um link de download ao lado. Alternativa descartada: expor o mime
 * no payload público.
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
/** Erro de quem toca na barra (item sem texto, foto pendente) e o que sobra depois de uma saída por prazo. */
const erroEnvio = ref('')

/**
 * O que o «Tentar de novo» da foto precisa: o blob já reduzido e o tipo, guardados por `id` em memória. O reenvio
 * usa o MESMO `id` (o servidor trata como a mesma reserva, `jaConfirmada`); um `randomUUID` novo criaria outra
 * reserva e deixaria a primeira para trás. Fora da reatividade porque a tela só reage ao estado da foto, e
 * alguns MB de blob num `reactive` seriam proxificados à toa. Alternativa descartada: guardar o `File` original
 * e reduzir de novo, que repetiria o trabalho mais caro (a redução) a cada toque.
 */
const fotosGuardadas = new Map<string, { blob: Blob; contentType: string; capturadaEm: string | null; subiu: boolean }>()
/** Miniatura da foto anexada: `URL.createObjectURL` do blob reduzido, só em memória (nada vai ao navegador). */
const miniaturas = ref<Record<string, string>>({})

/** Revoga a URL e solta o blob: sem isto cada foto anexada ficaria presa na memória até a aba fechar. */
function esquecerFoto(id: string) {
  const url = miniaturas.value[id]
  if (url) {
    URL.revokeObjectURL(url)
    const resto = { ...miniaturas.value }
    delete resto[id]
    miniaturas.value = resto
  }
  fotosGuardadas.delete(id)
}
function descartarRascunho() {
  for (const id of Object.keys(rascunho)) {
    for (const m of rascunho[id]!.midias) esquecerFoto(m.id)
    delete rascunho[id]
  }
}
onBeforeUnmount(descartarRascunho)

function contestarItem(id: string) {
  if (bloqueio.value) return
  if (!rascunho[id]) rascunho[id] = { texto: '', midias: [] }
}
function desistirDoItem(id: string) {
  for (const m of rascunho[id]?.midias ?? []) esquecerFoto(m.id)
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
    const midia = reactive<MidiaDoRascunho>({ id: crypto.randomUUID(), estado: 'enviando' })
    item.midias.push(midia)
    try {
      const img = await resizeForUpload(f, 1920, 'image/jpeg')
      // A pessoa pode ter desistido do item (ou removido a foto) enquanto ela era reduzida: nada a guardar.
      if (!rascunho[itemId]?.midias.some((m) => m.id === midia.id)) continue
      fotosGuardadas.set(midia.id, { blob: img.blob, contentType: img.contentType, capturadaEm: f.lastModified ? new Date(f.lastModified).toISOString() : null, subiu: false })
      miniaturas.value = { ...miniaturas.value, [midia.id]: URL.createObjectURL(img.blob) }
    } catch {
      midia.estado = 'falhou'
      continue
    }
    await subirFoto(itemId, midia)
  }
}
async function subirFoto(itemId: string, midia: MidiaDoRascunho) {
  const g = fotosGuardadas.get(midia.id)
  if (!g) {
    midia.estado = 'falhou'
    return
  }
  midia.estado = 'enviando'
  const confirmar = () => portalFetch(`${urlBase.value}/midias/${encodeURIComponent(midia.id)}/confirmar`, { method: 'POST' })
  try {
    let jaConfirmada = false
    // `subiu` pula a reserva e o PUT no reenvio: o envio assinado não regrava (`x-upsert: false`, e o servidor
    // evita o upsert de propósito), então repetir o PUT depois de os bytes chegarem falharia para sempre.
    if (!g.subiu) {
      const inicio = await portalFetch<{ jaConfirmada: boolean; uploadUrl?: string }>(`${urlBase.value}/midias`, {
        method: 'POST',
        body: { id: midia.id, alvoTipo: 'contestacao', alvoId: itemId, tipo: 'foto', mime: g.contentType, tamanho: g.blob.size, capturadaEm: g.capturadaEm },
      })
      jaConfirmada = inicio.jaConfirmada || !inicio.uploadUrl
      if (!jaConfirmada) {
        try {
          await subirParaUrlAssinada(inicio.uploadUrl!, g.blob, g.contentType)
        } catch {
          // A resposta do PUT pode ter se perdido com os bytes já no Storage; o servidor confere os bytes no
          // `confirmar`, então vale tentar uma vez antes de dar a foto por perdida.
          await confirmar()
          g.subiu = true
          midia.estado = 'confirmada'
          return
        }
      }
      g.subiu = true
    }
    if (!jaConfirmada) await confirmar()
    midia.estado = 'confirmada'
  } catch {
    midia.estado = 'falhou'
  }
}
/** Só há o que reenviar se a redução chegou a terminar; sem o blob guardado a foto só pode ser removida. */
function tentarFotoDeNovo(itemId: string, id: string) {
  if (bloqueioTentar.value) return
  const m = rascunho[itemId]?.midias.find((x) => x.id === id)
  if (m?.estado === 'falhou' && fotosGuardadas.has(id)) {
    void subirFoto(itemId, m)
    focoNoAnexo(itemId)
  }
}
/** O botão que tinha o foco (o «Tentar de novo», o «×») sai do DOM: sem isto o foco cai no `body`. */
function focoNoAnexo(itemId: string) {
  void nextTick(() => (document.getElementById(`anexar-${itemId}`) ?? document.getElementById(`txt-${itemId}`))?.focus())
}
function removerFoto(itemId: string, id: string) {
  const item = rascunho[itemId]
  if (!item) return
  esquecerFoto(id)
  item.midias = item.midias.filter((m) => m.id !== id)
  focoNoAnexo(itemId)
}

/** Onde cada item vive no laudo, para a folha de envio dizer «3.2 Chuveiro · Banheiro» e não só o texto. */
const itemNoLaudo = computed(() => new Map(v.value?.laudo.ambientes.flatMap((a) => a.itens.map((i) => [i.id, { nome: i.nome, ambiente: a.nome }] as const)) ?? []))

const envioAberto = ref(false)
const itensDoEnvio = ref<{ itemId: string; numero: string; nome: string; ambiente: string; texto: string; fotos: number }[]>([])
const erroFolhaEnvio = ref('')
const saidaFolhaEnvio = ref<SaidaResposta | null>(null)

/**
 * O toque na barra só valida e abre a folha: quem envia é o «Enviar contestação» de dentro dela. Foto ainda
 * subindo ou que falhou barra aqui, com a frase na própria barra, em vez de abrir uma folha que não pode enviar.
 */
function abrirEnvio() {
  if (bloqueio.value) return
  erroEnvio.value = ''
  const corpo = itensParaEnviar(ordemDosItens.value, rascunho)
  if (!corpo.ok) return void (erroEnvio.value = corpo.erro)
  itensDoEnvio.value = corpo.itens.map((i) => ({
    itemId: i.itemId,
    numero: numeros.value.get(i.itemId) ?? '',
    nome: itemNoLaudo.value.get(i.itemId)?.nome ?? '',
    ambiente: itemNoLaudo.value.get(i.itemId)?.ambiente ?? '',
    texto: i.texto,
    fotos: i.midiaIds.length,
  }))
  erroFolhaEnvio.value = ''
  saidaFolhaEnvio.value = null
  envioAberto.value = true
}
function fecharEnvio() {
  if (!enviando.value) envioAberto.value = false
}
async function enviarContestacao() {
  if (enviando.value || bloqueio.value) return
  const corpo = itensParaEnviar(ordemDosItens.value, rascunho)
  if (!corpo.ok) {
    erroFolhaEnvio.value = corpo.erro
    saidaFolhaEnvio.value = 'reenviar'
    return
  }
  erroFolhaEnvio.value = ''
  saidaFolhaEnvio.value = null
  enviando.value = true
  try {
    v.value = await portalFetch<VistoriaPortal>(`${urlBase.value}/contestar`, { method: 'POST', body: { itens: corpo.itens } })
    descartarRascunho()
    envioAberto.value = false
    void recarregarLista()
    // A lista de contratos (a «Trocar contrato» mostra a pendência de cada um) não espera o próximo carregamento.
    void recarregarListaContratos()
  } catch (e) {
    const f = falhaDaResposta(e)
    if (f.saida === 'prazo') {
      // Passou do prazo: reenviar não adianta e o rascunho não tem mais para onde ir. A frase fica na caixa da situação.
      envioAberto.value = false
      descartarRascunho()
      erroEnvio.value = f.mensagem
      await recarregarSemPerderRascunho()
      // No servidor a vistoria virou aprovada por decurso: sem isto a marca «Vistoria para conferir» fica velha.
      void recarregarListaContratos()
    } else {
      erroFolhaEnvio.value = f.mensagem
      saidaFolhaEnvio.value = f.saida
      // O 503 deixa a vistoria contestada sem os itens: recarregar mostra o formulário de reenvio com o rascunho.
      if (statusDe(e) === 503) await recarregarSemPerderRascunho()
    }
  } finally {
    enviando.value = false
  }
}
async function recarregarPelaFolhaDeEnvio() {
  await recarregarSemPerderRascunho()
  // Durante a busca a pessoa pode ter tocado em enviar: fechar agora esconderia a falha desse envio.
  if (!enviando.value) envioAberto.value = false
}
/**
 * Troca só `v`: o rascunho e as fotos em memória são estados à parte e sobrevivem. A resposta é descartada se,
 * enquanto a busca corria, a pessoa foi para outra vistoria ou locação (a chave mudou).
 */
async function recarregarSemPerderRascunho(chave = chaveDaTela()) {
  const atual = v.value
  if (!atual || chave !== chaveDaTela()) return
  const r = await buscar(atual.locacaoId, atual.papel).catch(() => null)
  if (r && chave === chaveDaTela() && v.value?.id === atual.id) v.value = r
}

// ---- Aceite --------------------------------------------------------------------

const aceiteAberto = ref(false)
const aceitando = ref(false)
const erroAceite = ref('')
const saidaAceite = ref<SaidaResposta | null>(null)
/** Os mesmos N do resumo da comparação, só na saída: na entrada não há com o que comparar. */
const diferencasDoAceite = computed(() => (v.value?.tipo === 'saida' && diferencas.value ? itensDiferentes.value : null))

function abrirAceite() {
  if (bloqueio.value) return
  erroEnvio.value = ''
  erroAceite.value = ''
  saidaAceite.value = null
  aceiteAberto.value = true
}
function fecharAceite() {
  if (!aceitando.value) aceiteAberto.value = false
}
async function aceitar() {
  if (aceitando.value || bloqueio.value) return
  erroAceite.value = ''
  saidaAceite.value = null
  aceitando.value = true
  try {
    v.value = await portalFetch<VistoriaPortal>(`${urlBase.value}/aceitar`, { method: 'POST' })
    aceiteAberto.value = false
    void recarregarLista()
    // A lista de contratos (a «Trocar contrato» mostra a pendência de cada um) não espera o próximo carregamento.
    void recarregarListaContratos()
  } catch (e) {
    const f = falhaDaResposta(e)
    if (f.saida === 'prazo') {
      aceiteAberto.value = false
      erroEnvio.value = f.mensagem
      await recarregarSemPerderRascunho()
      void recarregarListaContratos()
    } else {
      erroAceite.value = f.mensagem
      saidaAceite.value = f.saida
    }
  } finally {
    aceitando.value = false
  }
}
async function recarregarPelaFolhaDeAceite() {
  await recarregarSemPerderRascunho()
  if (!aceitando.value) aceiteAberto.value = false
}
/** A folha fecha e a comparação abre no lugar: o foco vai ao `<summary>`, para o leitor de tela dizer onde chegou. */
let indoParaComparacao = false
function verComparacao() {
  if (aceitando.value) return
  indoParaComparacao = true
  aceiteAberto.value = false
  comparacaoAberta.value = true
  void nextTick(() => {
    const resumo = document.getElementById('vi-comparacao-resumo')
    const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    resumo?.scrollIntoView({ block: 'start', behavior: reduzido ? 'auto' : 'smooth' })
    resumo?.focus()
    indoParaComparacao = false
  })
}

// ---- Foco depois das folhas ----------------------------------------------------

const botaoEnviar = ref<HTMLButtonElement | null>(null)
const botaoAceitar = ref<HTMLButtonElement | null>(null)
/**
 * Ao fechar a folha, o foco volta ao botão que a abriu. Se a barra mudou (depois de enviar, a barra deixa de
 * ter o botão), vai ao título da página: sem isto o foco cai no `body` e quem navega por teclado ou leitor de
 * tela recomeça do topo sem saber o que aconteceu.
 */
function devolverFoco(botao: Ref<HTMLButtonElement | null>) {
  void nextTick(() => {
    const b = botao.value
    if (b?.isConnected) b.focus()
    else document.getElementById('portal-titulo')?.focus()
  })
}
watch(envioAberto, (aberta) => {
  if (!aberta) devolverFoco(botaoEnviar)
})
watch(aceiteAberto, (aberta) => {
  if (!aberta && !indoParaComparacao) devolverFoco(botaoAceitar)
})

// ---- Ambientes, comparação e miniaturas ------------------------------------------

const abertos = ref(new Set<string>())
const comparacaoAberta = ref(false)
const midiasDoAmbiente = (id: string) => (v.value?.laudo.ambientes.find((a) => a.id === id)?.itens ?? []).flatMap((i) => fotosDo(i.id))

/** `open` vem do navegador (clique no `<summary>`); o Set só espelha, para `abrirAmbiente` poder abrir por código. */
async function aoAlternarAmbiente(id: string, ev: Event) {
  const aberto = (ev.target as HTMLDetailsElement).open
  const s = new Set(abertos.value)
  if (aberto) s.add(id)
  else s.delete(id)
  abertos.value = s
  if (aberto) await garantirUrls(midiasDoAmbiente(id))
}
/**
 * Abre o ambiente, rola até o título e leva o foco para ele, para o leitor de tela anunciar onde chegou. Sem
 * animação para quem pede menos movimento.
 */
function abrirAmbiente(id: string | null) {
  if (!id) return
  abertos.value = new Set(abertos.value).add(id)
  void garantirUrls(midiasDoAmbiente(id))
  void nextTick(() => {
    const resumo = document.getElementById(`amb-${id}`)
    const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    resumo?.scrollIntoView({ block: 'start', behavior: reduzido ? 'auto' : 'smooth' })
    resumo?.focus()
  })
}
const contestarItens = () => {
  if (bloqueio.value) return
  abrirAmbiente(v.value ? ambienteParaContestar(v.value.laudo, mudaram.value) : null)
}

const totalDeItens = computed(() => v.value?.laudo.ambientes.reduce((n, a) => n + a.itens.length, 0) ?? 0)
const resumoDoLaudo = computed(() => {
  const a = v.value?.laudo.ambientes.length ?? 0
  const i = totalDeItens.value
  return `${a} ${a === 1 ? 'ambiente' : 'ambientes'} · ${i} ${i === 1 ? 'item' : 'itens'}`
})
const itensDiferentes = computed(() => (diferencas.value ? diferencas.value.resumo.mudou + diferencas.value.resumo.novo + diferencas.value.resumo.removido : 0))

// As miniaturas da contestação saem ao montar o bloco, não ao clique: são poucas e é a prova que a pessoa enviou.
watch(
  () => inquilino.value?.contestacao,
  (c) => {
    if (c) void garantirUrls(c.itens.flatMap((i) => fotosDaContestacao(i.itemId, i.midiaIds)))
  },
  { immediate: true },
)

async function tentarCarregar() {
  if (bloqueioTentar.value) return
  await carregar()
}

/**
 * O motivo mora dentro da barra, ao lado dos botões que o citam: bloqueada ela volta ao cartão, e um motivo
 * no topo da página ficaria longe deles. O do topo só sobra para quem não tem barra (reenvio depois do prazo,
 * com os «Contestar este item» nos ambientes). Um id só, sempre em um lugar só.
 */
const motivoNaBarra = computed(() => !!bloqueio.value && (barra.value === 'enviar' || barra.value === 'responder'))

/** A barra: o que cabe nela agora. Marcar item troca os dois botões pelo envio, que é o próximo passo. */
const barra = computed<'enviar' | 'responder' | 'contestada' | 'proprietario' | null>(() => {
  const x = v.value
  if (!x) return null
  if (contestando.value.length) return 'enviar'
  if (x.papel === 'proprietario') return x.estado === 'publicada' ? 'proprietario' : null
  if (x.podeResponder) return 'responder'
  return x.estado === 'contestada' && x.contestacao ? 'contestada' : null
})

const dataCurta = (iso: string | null) => (iso ? dataDaVistoria(iso) : '')
const nomeDo = (id: string) => original.value.get(id)?.nome ?? ''
</script>

<template>
  <PortalPagina :titulo="v ? ROTULO_TIPO_VISTORIA[v.tipo] : 'Vistoria'" :subtitulo="v?.imovel.endereco ?? ''">
    <p v-if="fiador" class="vi-fiador"><span aria-hidden="true">i</span> {{ TEXTO_VISTORIA.fiador }}</p>
    <div v-else-if="erro" class="vi-falha">
      <p class="vi-erro" role="alert"><span aria-hidden="true">!</span> {{ erro }}</p>
      <button type="button" class="vi-btn" v-bind="attrsTentar('vi-falha-motivo')" @click="tentarCarregar">Tentar de novo</button>
      <p v-if="bloqueioTentar" id="vi-falha-motivo" class="vi-meta">{{ bloqueioTentar }}</p>
    </div>
    <div v-else-if="!v && !naoEncontrada" class="vi-esqueleto" aria-busy="true">
      <span class="sr">Carregando a vistoria</span>
      <span class="vi-bloco-cinza vi-sk-titulo" />
      <span class="vi-bloco-cinza vi-sk-caixa" />
      <span class="vi-bloco-cinza vi-sk-comparacao" />
      <span v-for="n in 3" :key="n" class="vi-bloco-cinza vi-sk-ambiente" />
      <span class="vi-bloco-cinza vi-sk-barra" />
    </div>
    <template v-else-if="naoEncontrada">
      <PortalVazio
        titulo="Vistoria não encontrada"
        texto="Ela pode ser de outro contrato, ou ainda não ter sido publicada pela imobiliária. Confira em Vistorias."
      />
      <NuxtLink :to="{ path: '/area-cliente/vistorias', query: route.query }" class="vi-link vi-voltar">Ir para Vistorias</NuxtLink>
    </template>
    <template v-else-if="v && caixa">
      <section class="vi-topo" aria-label="Sobre o laudo">
        <NuxtLink :to="{ path: `/area-cliente/vistorias/${v.id}/laudo`, query: route.query }" class="vi-link" data-testid="vistoria-pdf">
          Laudo para impressão
        </NuxtLink>
        <p v-if="v.publicadaEm" class="vi-meta">Publicada em {{ dataCurta(v.publicadaEm).slice(0, 5) }}</p>
        <p v-if="inquilino" class="vi-meta vi-ciencia">{{ TEXTO_VISTORIA.ciencia }}</p>
      </section>

      <section class="vi-caixa" aria-label="Situação" data-testid="vistoria-situacao">
        <p class="vi-situacao">
          <span v-if="caixa.simbolo" class="vi-simbolo" aria-hidden="true">{{ caixa.simbolo }}</span>
          <span>{{ caixa.titulo }}</span>
        </p>
        <p v-if="caixa.comContagem && contagem" class="vi-contagem">{{ contagem }}</p>
        <p v-for="l in caixa.linhas" :key="l" class="vi-meta">{{ l }}</p>
        <p v-if="inquilino?.podeResponder" class="vi-meta">
          Discorda de algum item? Use «Contestar itens» ou «Contestar este item» e envie tudo junto.
        </p>
        <p v-if="reenvio" class="vi-erro" role="alert">
          <span aria-hidden="true">!</span> Sua contestação não chegou completa à imobiliária. Marque os itens de novo e envie.
        </p>
        <p v-if="erroEnvio && !barra" class="vi-erro" role="alert"><span aria-hidden="true">!</span> {{ erroEnvio }}</p>
        <p v-if="bloqueio && podeContestar && !motivoNaBarra" id="vi-motivo" class="vi-meta">{{ bloqueio }}</p>
      </section>

      <section v-if="inquilino?.contestacao" class="vi-bloco" aria-labelledby="vi-cont">
        <h2 id="vi-cont">Sua contestação, enviada em {{ dataCurta(inquilino.contestacao.enviadaEm) }}</h2>
        <ul class="vi-itens">
          <li v-for="c in inquilino.contestacao.itens" :key="c.itemId" class="vi-item">
            <b>{{ numeros.get(c.itemId) }} · {{ nomeDo(c.itemId) }}</b>
            <p class="vi-texto">{{ c.texto }}</p>
            <div v-if="c.midiaIds.length" class="vi-fotos">
              <button
                v-for="(m, n) in telaDaContestacao.get(c.itemId)"
                :key="m.id"
                type="button"
                class="vi-mini"
                :aria-label="`Abrir ${m.legenda}`"
                @click="abrirVisor(telaDaContestacao.get(c.itemId), n)"
              >
                <img v-if="urls[m.id]" :src="urls[m.id]!" alt="" loading="lazy" />
                <span v-else-if="urls[m.id] === null" class="vi-mini-txt">Foto</span>
                <span v-else class="vi-mini-ph" />
              </button>
            </div>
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

      <details
        v-if="diferencas"
        class="vi-bloco vi-det"
        :open="comparacaoAberta"
        data-testid="vistoria-comparacao"
        @toggle="comparacaoAberta = ($event.target as HTMLDetailsElement).open"
      >
        <summary id="vi-comparacao-resumo">
          <span>O que mudou desde a entrada: {{ itensDiferentes }} {{ itensDiferentes === 1 ? 'item' : 'itens' }}</span>
          <span class="vi-seta" aria-hidden="true">▾</span>
        </summary>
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
      </details>

      <p class="vi-meta vi-resumo">{{ resumoDoLaudo }}</p>
      <details
        v-for="a in v.laudo.ambientes"
        :key="a.id"
        class="vi-bloco vi-det"
        :open="abertos.has(a.id)"
        @toggle="aoAlternarAmbiente(a.id, $event)"
      >
        <summary :id="`amb-${a.id}`">
          <span class="vi-amb-nome">{{ numeros.get(a.id) }} · {{ a.nome }}</span>
          <small>{{ rotuloDoAmbiente(a, v.midias, v.entrada ? mudaram : null) }}</small>
          <span class="vi-seta" aria-hidden="true">▾</span>
        </summary>
        <ul class="vi-itens">
          <li v-for="i in a.itens" :key="i.id" class="vi-item" :class="{ 'vi-item--mudou': mudaram.has(i.id) }" :data-testid="`item-${i.id}`">
            <p class="vi-linha">
              <b>{{ numeros.get(i.id) }}</b> {{ linhaDoItem(i) }}
              <span v-if="mudaram.has(i.id)" class="vi-tag">mudou</span>
              <span v-if="corrigido(i)" class="vi-tag">corrigido</span>
            </p>
            <p v-if="linhaEntrada(i)" class="vi-meta">Na entrada: {{ linhaEntrada(i) }}</p>
            <button v-if="corrigido(i)" type="button" class="vi-link" @click="alternarOriginal(i.id)">
              {{ verOriginal.has(i.id) ? 'Esconder o original' : 'Ver original' }}
            </button>
            <p v-if="verOriginal.has(i.id)" class="vi-original">Original: {{ linhaOriginal(i.id) }}</p>

            <div v-if="fotosDo(i.id).length" class="vi-fotos">
              <button
                v-for="(m, n) in telaDoItem.get(i.id)"
                :key="m.id"
                type="button"
                class="vi-mini"
                :aria-label="m.tipo === 'video' ? `Abrir vídeo ${m.legenda}` : `Abrir ${m.legenda}`"
                @click="abrirVisor(telaDoItem.get(i.id), n)"
              >
                <span v-if="m.tipo === 'video'" class="vi-mini-txt" aria-hidden="true">▶</span>
                <img v-else-if="urls[m.id]" :src="urls[m.id]!" alt="" loading="lazy" />
                <span v-else-if="urls[m.id] === null" class="vi-mini-txt">Foto</span>
                <span v-else class="vi-mini-ph" />
              </button>
            </div>

            <template v-if="podeContestar">
              <button v-if="!rascunho[i.id]" type="button" class="vi-link vi-contestar" :data-testid="`contestar-${i.id}`" v-bind="attrsBloqueio" @click="contestarItem(i.id)">
                Contestar este item
              </button>
              <div v-else class="vi-rascunho">
                <label :for="`txt-${i.id}`">O que está diferente neste item?</label>
                <textarea
                  :id="`txt-${i.id}`"
                  v-model="rascunho[i.id]!.texto"
                  maxlength="2000"
                  rows="3"
                  :aria-describedby="`cont-${i.id}`"
                />
                <p :id="`cont-${i.id}`" class="vi-meta vi-contador">{{ contadorDeCaracteres(rascunho[i.id]!.texto.length, 2000) }}</p>
                <ul v-if="rascunho[i.id]!.midias.length" class="vi-anexos">
                  <li v-for="(m, n) in rascunho[i.id]!.midias" :key="m.id" class="vi-anexo">
                    <span class="vi-anexo-foto" :class="{ 'vi-anexo-foto--falhou': m.estado === 'falhou' }">
                      <img v-if="miniaturas[m.id]" :src="miniaturas[m.id]" alt="" />
                      <span v-if="m.estado === 'enviando'" class="vi-anexo-gira" aria-hidden="true">↻</span>
                    </span>
                    <span v-if="m.estado === 'enviando'" class="sr">Enviando foto…</span>
                    <span v-else-if="m.estado === 'confirmada'" class="sr">Foto anexada</span>
                    <button
                      type="button"
                      class="vi-anexo-x"
                      :aria-label="`Remover foto ${n + 1}`"
                      :disabled="m.estado === 'enviando'"
                      @click="removerFoto(i.id, m.id)"
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                    <template v-if="m.estado === 'falhou'">
                      <p class="vi-anexo-erro"><span aria-hidden="true">!</span> A foto não subiu</p>
                      <template v-if="fotosGuardadas.has(m.id)">
                        <button type="button" class="vi-btn" v-bind="attrsTentar(`vi-foto-motivo-${m.id}`)" @click="tentarFotoDeNovo(i.id, m.id)">Tentar de novo</button>
                        <p v-if="bloqueioTentar" :id="`vi-foto-motivo-${m.id}`" class="vi-meta">{{ bloqueioTentar }}</p>
                      </template>
                    </template>
                  </li>
                </ul>
                <div class="vi-acoes">
                  <label v-if="rascunho[i.id]!.midias.length < MAX_FOTOS_POR_ITEM" class="vi-btn">
                    <AppIcon name="plus" /> Anexar foto
                    <input :id="`anexar-${i.id}`" type="file" accept="image/*" multiple class="vi-escondido" @change="adicionarFotos(i.id, $event)" />
                  </label>
                  <span class="vi-meta vi-limite">{{ rascunho[i.id]!.midias.length }} de {{ MAX_FOTOS_POR_ITEM }} fotos</span>
                  <button type="button" class="vi-btn" @click="desistirDoItem(i.id)">Não contestar este item</button>
                </div>
              </div>
            </template>
          </li>
        </ul>
      </details>

      <PortalBarraAcao v-if="barra" v-slot="{ bloqueada }" :rotulo="ROTULO_TIPO_VISTORIA[v.tipo]">
        <div v-if="barra === 'enviar'" class="vi-barra-conteudo">
          <p>{{ contestando.length }} {{ contestando.length === 1 ? 'item marcado' : 'itens marcados' }} para contestar.</p>
          <p v-if="erroEnvio" class="vi-erro" role="alert"><span aria-hidden="true">!</span> {{ erroEnvio }}</p>
          <!-- Bloqueada, a barra volta ao cartão e o botão perde o amarelo: ação bloqueada nunca é amarela. -->
          <button ref="botaoEnviar" type="button" :class="bloqueada ? 'vi-btn' : 'vi-btn vi-btn-forte'" data-testid="vistoria-enviar-contestacao" v-bind="attrsBloqueio" @click="abrirEnvio">
            Enviar contestação
          </button>
          <p v-if="bloqueio" id="vi-motivo" class="vi-meta">{{ bloqueio }}</p>
        </div>
        <div v-else-if="barra === 'responder'" class="vi-barra-conteudo">
          <p>{{ v.prazoAte ? `Leu tudo? Responda ${frasePrazo(v.prazoAte)}.` : 'Leu tudo? Você já pode responder.' }}</p>
          <p v-if="erroEnvio" class="vi-erro" role="alert"><span aria-hidden="true">!</span> {{ erroEnvio }}</p>
          <div class="vi-par">
            <button type="button" class="vi-btn" data-testid="vistoria-contestar-itens" v-bind="attrsBloqueio" @click="contestarItens">Contestar itens</button>
            <button ref="botaoAceitar" type="button" class="vi-btn" data-testid="vistoria-aceitar" v-bind="attrsBloqueio" @click="abrirAceite">Aceitar vistoria</button>
          </div>
          <p v-if="bloqueio" id="vi-motivo" class="vi-meta">{{ bloqueio }}</p>
        </div>
        <div v-else class="vi-barra-conteudo">
          <p>{{ barra === 'contestada' ? TEXTO_VISTORIA.nadaContestada : TEXTO_VISTORIA.nadaProprietario }}</p>
        </div>
      </PortalBarraAcao>

      <PortalVistoriaEnvio
        :aberta="envioAberto"
        :enviando="enviando"
        :erro="erroFolhaEnvio"
        :saida="saidaFolhaEnvio"
        :itens="itensDoEnvio"
        @fechar="fecharEnvio"
        @confirmar="enviarContestacao"
        @recarregar="recarregarPelaFolhaDeEnvio"
      />
      <PortalVistoriaAceite
        :aberta="aceiteAberto"
        :registrando="aceitando"
        :erro="erroAceite"
        :saida="saidaAceite"
        :diferencas="diferencasDoAceite"
        @fechar="fecharAceite"
        @confirmar="aceitar"
        @recarregar="recarregarPelaFolhaDeAceite"
        @ver-comparacao="verComparacao"
      />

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
.vi-caixa,
.vi-bloco {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.vi-caixa {
  margin-top: 12px;
  border-width: 2px;
  border-color: var(--ink);
}
.vi-bloco,
.vi-resumo {
  margin-top: 12px;
}
.vi-situacao {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 800;
}
.vi-contagem {
  margin: 6px 0 0;
  font-size: var(--fs-ui);
  font-weight: 700;
}
.vi-ciencia {
  font-size: var(--fs-caption);
}
.vi-fiador {
  margin: 0;
  color: var(--ink-soft);
  font-size: var(--fs-ui);
}
.vi-falha {
  display: grid;
  gap: 8px;
  justify-items: start;
}
.vi-voltar {
  display: inline-flex;
  align-items: center;
  margin-top: 12px;
}
/* O `display: flex` tira o marcador nativo do <summary>; a seta é o único sinal de que a linha abre. */
.vi-det > summary {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 44px;
  justify-content: center;
  padding-right: 28px;
  cursor: pointer;
  font-weight: 800;
  font-size: var(--fs-body);
}
.vi-seta {
  position: absolute;
  right: 4px;
  top: 50%;
  margin-top: -0.5em;
  line-height: 1;
  color: var(--ink-soft);
  transition: transform 0.15s;
}
.vi-det[open] > summary > .vi-seta {
  transform: rotate(180deg);
}
@media (prefers-reduced-motion: reduce) {
  .vi-seta {
    transition: none;
  }
}
.vi-det > summary small {
  font-size: var(--fs-caption);
  font-weight: 400;
  color: var(--ink-soft);
}
.vi-det > summary:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.vi-item--mudou {
  padding-left: 10px;
  border-left: 3px solid var(--ink);
}
/* O esqueleto copia a forma da tela (título, prazo, comparação, três ambientes, barra) para nada pular quando o laudo chega. */
.vi-esqueleto {
  display: grid;
  gap: 12px;
}
.vi-bloco-cinza {
  display: block;
  border-radius: 14px;
  background: var(--surface);
  animation: vi-pulso 1.4s ease-in-out infinite;
}
.vi-sk-titulo { height: 28px; width: 60%; }
.vi-sk-caixa { height: 96px; }
.vi-sk-comparacao { height: 56px; }
.vi-sk-ambiente { height: 64px; }
.vi-sk-barra { height: 56px; }
@keyframes vi-pulso {
  50% { opacity: 0.5; }
}
@media (prefers-reduced-motion: reduce) {
  .vi-bloco-cinza {
    animation: none;
  }
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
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
/* Amarelo fixo: dentro de `.gestao-tema` o `--brand` é preto no claro e branco no escuro, então não serve de fundo amarelo. */
.vi-btn-forte {
  border-color: var(--gestao-amarelo);
  background: var(--gestao-amarelo);
  color: #17171a;
}
.vi-btn-forte:hover {
  background: var(--gestao-amarelo);
  opacity: 0.9;
}
.vi-btn[aria-disabled='true'],
.vi-link[aria-disabled='true'] {
  cursor: not-allowed;
  opacity: 0.6;
}
.vi-btn:disabled {
  cursor: wait;
  opacity: 0.6;
}
.vi-btn:focus-visible,
.vi-btn:has(:focus-visible),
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
/* O `<a>` do NuxtLink é inline, e o `min-height` acima não vale para inline: «Laudo para impressão» ficava
   com 17 px de altura de toque enquanto os botões irmãos tinham 44. */
a.vi-link {
  display: inline-flex;
  align-items: center;
}
.vi-contestar {
  display: block;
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
  /* 16 px e não `--fs-ui`: abaixo disso o iOS dá zoom na página ao focar o campo. */
  font-size: 16px;
}
.vi-contador,
.vi-limite {
  margin: 0;
}
.vi-anexos {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--fs-caption);
}
.vi-anexo {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}
.vi-anexo-foto {
  position: relative;
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  overflow: hidden;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--surface);
}
.vi-anexo-foto--falhou {
  border: 2px solid var(--danger);
}
.vi-anexo-foto img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.vi-anexo-gira {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--paper) 70%, transparent);
  color: var(--ink);
  font-size: 22px;
  font-weight: 700;
}
/* O alvo de toque de 44 px fica ao lado da miniatura, e não sobre ela: sobre 56 px ele cobriria a foto toda. */
.vi-anexo-x {
  min-width: 44px;
  min-height: 44px;
  border: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: 22px;
  cursor: pointer;
}
.vi-anexo-x:disabled {
  cursor: wait;
  opacity: 0.5;
}
.vi-anexo-x:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.vi-anexo-erro {
  margin: 0;
  color: var(--danger);
  font-weight: 700;
}
.vi-escondido {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.vi-fotos {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
/* 44 px é o alvo de toque mínimo; a miniatura é o próprio botão, sem moldura extra. */
.vi-mini {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-caption);
  cursor: pointer;
}
.vi-mini:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.vi-mini img {
  display: block;
  width: 44px;
  height: 44px;
  object-fit: cover;
}
.vi-mini-ph {
  width: 100%;
  height: 100%;
  background: var(--line);
}
.vi-barra-conteudo {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.vi-barra-conteudo p {
  margin: 0;
  font-size: var(--fs-ui);
  font-weight: 700;
}
.vi-par {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.vi-par .vi-btn {
  flex: 1 1 120px;
  justify-content: center;
}
.vi-erro {
  margin: 8px 0 0;
  color: var(--danger);
  font-size: var(--fs-ui);
  font-weight: 700;
}
</style>
