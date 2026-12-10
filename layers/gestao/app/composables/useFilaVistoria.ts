import {
  aplicarResposta,
  baseDoLaudo,
  descartarRetido as descartarNoEstado,
  enfileirarLaudo,
  enfileirarMidia,
  filaVazia,
  pendentes as pendentesNoEstado,
  podeFinalizar as podeFinalizarNoEstado,
  proximo,
  resolverConflito as resolverNoEstado,
  sinalVoltou,
  type ChaveItem,
  type EstadoFila,
  type MotivoRetencao,
} from '../../domain/fila-vistoria'
import { copiaParaAparelho } from '../../domain/campo-offline'
import type { LaudoVistoria } from '../../domain/types'
import type { VistoriaDaSessao } from '../../domain/vistoria-respostas'
import { abrirFilaIdb, type FilaIdb, type MidiaLocal, type RascunhoLocal } from '../services/filaVistoriaIdb'

/**
 * A fila do aparelho em funcionamento: IndexedDB (`filaVistoriaIdb`), regras (`domain/fila-vistoria`) e rede
 * (o repositório do store, Http ou demo). A tela grava aqui e nunca chama o servidor direto: com ou sem sinal,
 * o caminho é o mesmo, e o que não subiu continua no aparelho depois de fechar o app.
 *
 * Uma fila só por aparelho, compartilhada pelas telas (`useState` + conexão em módulo): duas instâncias
 * processando ao mesmo tempo mandariam a mesma foto duas vezes e brigariam pelo estado gravado.
 *
 * Quando tenta: ao abrir, ao voltar o sinal (`online`), ao voltar para o app (`visibilitychange`) e a cada
 * 15 s enquanto há algo vencido. Background Sync foi descartado: não existe no Safari, e no iPhone a fila
 * só anda com o app aberto de qualquer jeito — daí o aviso de não fechar até tudo subir.
 */
/** `arquivo_ausente`: a foto estava na fila, mas os bytes sumiram do aparelho (o navegador despejou a origem). */
export type AvisoFila = { vistoriaId: string; motivo: MotivoRetencao | 'arquivo_ausente'; tipo: 'midia' | 'laudo'; em: number }

const INTERVALO_MS = 15_000

let conexao: Promise<FilaIdb | null> | null = null
let processando = false
let iniciada = false

function abrir(): Promise<FilaIdb | null> {
  conexao ??= typeof indexedDB === 'undefined' ? Promise.resolve(null) : abrirFilaIdb().catch(() => null)
  return conexao
}

export function useFilaVistoria() {
  const store = useGestaoStore()
  const { membroAtual } = useGestaoSessao()
  const estado = useState<EstadoFila>('gestao:fila-vistoria', filaVazia)
  const avisos = useState<AvisoFila[]>('gestao:fila-avisos', () => [])
  /** `false` quando o navegador não deu IndexedDB (aba privada antiga, cota negada): a tela avisa e não captura. */
  const disponivel = useState<boolean | null>('gestao:fila-disponivel', () => null)

  async function db(): Promise<FilaIdb> {
    const f = await abrir()
    disponivel.value = !!f
    if (!f) throw new Error('Este navegador não deixou guardar a vistoria no aparelho.')
    return f
  }

  /** Grava o estado ANTES de seguir: se o app morrer aqui, ao reabrir a fila é a mesma que a tela mostrou. */
  async function mudar(novo: EstadoFila) {
    estado.value = novo
    await (await db()).gravarEstado(novo)
  }

  async function iniciar() {
    if (!import.meta.client) return
    const f = await abrir()
    disponivel.value = !!f
    if (!f) return
    if (!iniciada) {
      iniciada = true
      estado.value = await f.lerEstado()
      // Pede ao navegador para não despejar esta origem por falta de espaço. Não é garantia (o iOS decide
      // sozinho), por isso o aviso na tela continua: não desinstalar nem limpar dados até tudo subir.
      void navigator.storage?.persist?.().catch(() => false)
      window.addEventListener('online', () => void aoVoltarSinal())
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void processar())
      setInterval(() => void processar(), INTERVALO_MS)
    }
    await processar()
  }

  /** Sem sessão não se grava na fila: o item precisa de dono (ver `Agenda` em `domain/fila-vistoria`). */
  function dono(): string {
    const d = membroAtual()
    if (!d) throw new Error('Entre de novo para guardar a vistoria no aparelho.')
    return d
  }

  /** A fila vista pela sessão atual: o que outro membro deixou neste aparelho não conta nem aparece. */
  const doMembro = (): EstadoFila => {
    const d = membroAtual()
    return { fila: estado.value.fila.filter((i) => i.dono === d), retidos: estado.value.retidos.filter((r) => r.item.dono === d) }
  }

  /**
   * Tira a espera de quem está nela e envia já. Exposto como `tentarAgora` para o botão da folha de envio:
   * `processar` sozinho só manda o que já venceu a espera, e um item a 5 min do próximo intervalo não saía.
   */
  async function aoVoltarSinal() {
    if (estado.value.fila.some((i) => i.proximaEm > Date.now())) await mudar(sinalVoltou(estado.value, Date.now()))
    await processar()
  }

  async function adicionarMidia(m: MidiaLocal) {
    const d = dono()
    const f = await db()
    await f.gravarMidia(m)
    await mudar(enfileirarMidia(estado.value, { midiaId: m.midiaId, vistoriaId: m.vistoriaId, dono: d }, Date.now()))
    void processar()
  }

  /** O laudo como está na tela, sobre a versão do servidor que a tela leu. Enfileira só se mudou. */
  async function salvarLaudo(vistoriaId: string, laudo: LaudoVistoria, versaoBase: number) {
    const d = dono()
    const f = await db()
    const anterior = await f.lerRascunho(vistoriaId)
    const pendente = doMembro().fila.some((i) => i.tipo === 'laudo' && i.vistoriaId === vistoriaId)
    const versao = baseDoLaudo(anterior, pendente, versaoBase)
    await f.gravarRascunho({ ...anterior, vistoriaId, laudo, versao, gravadoEm: Date.now() })
    await mudar(enfileirarLaudo(estado.value, { vistoriaId, versaoBase: versao, dono: d }, Date.now()))
    void processar()
  }

  const rascunho = async (vistoriaId: string): Promise<RascunhoLocal | null> => (await abrir())?.lerRascunho(vistoriaId) ?? null

  /**
   * Guarda a vistoria (só a visão do vistoriador, `copiaParaAparelho`) para abrir sem rede, sem enfileirar nada. Com edição pendente ou retida (de
   * qualquer membro), o laudo e a versão do aparelho ficam: só o cabeçalho é atualizado.
   */
  async function guardarCopia(v: VistoriaDaSessao) {
    const f = await abrir()
    if (!f) return
    const anterior = await f.lerRascunho(v.id)
    const livre = podeFinalizarNoEstado(estado.value, v.id)
    await f.gravarRascunho(
      livre || !anterior
        ? { vistoriaId: v.id, laudo: v.laudo, versao: v.versao, gravadoEm: Date.now(), vistoria: copiaParaAparelho(v) }
        : { ...anterior, vistoria: copiaParaAparelho(v) },
    )
  }

  async function processar() {
    if (processando || !import.meta.client) return
    const f = await abrir()
    const d = membroAtual()
    // Sessão vinda da marca do aparelho, sem token: enviar daria 401, que derruba a sessão (`useCampoOffline`).
    if (!f || !d || useState<boolean>('gestao:sem-rede').value) return
    processando = true
    try {
      for (let item = proximo(estado.value, Date.now(), d); item; item = proximo(estado.value, Date.now(), d)) {
        let r
        if (item.tipo === 'midia') {
          const m = await f.lerMidia(item.midiaId)
          if (!m) {
            // Sem os bytes não há o que enviar nem o que reter (o navegador despejou a origem). Sai da fila para
            // não travar o resto, e o vistoriador fica sabendo.
            await mudar({ ...estado.value, fila: estado.value.fila.filter((i) => i !== item) })
            avisos.value = [...avisos.value, { vistoriaId: item.vistoriaId, motivo: 'arquivo_ausente', tipo: 'midia', em: Date.now() }]
            continue
          }
          r = await store.vistorias.enviarMidia(m)
        } else {
          const l = await f.lerRascunho(item.vistoriaId)
          if (!l) {
            await mudar({ ...estado.value, fila: estado.value.fila.filter((i) => i !== item) })
            continue
          }
          r = await store.vistorias.sincronizarLaudo(item.vistoriaId, l.laudo, item.versaoBase)
          if (r.ok && r.versao !== undefined) await f.gravarRascunho({ ...l, versao: r.versao })
        }
        const { estado: novo, aviso } = aplicarResposta(estado.value, item, r, Date.now())
        await mudar(novo)
        // Os bytes saem do aparelho só depois do «ok» gravado: antes disso, cair aqui reenviaria pelo id.
        if (r.ok && item.tipo === 'midia') await f.apagarMidia(item.midiaId)
        if (aviso) avisos.value = [...avisos.value, { vistoriaId: item.vistoriaId, motivo: aviso, tipo: item.tipo, em: Date.now() }]
      }
    } finally {
      processando = false
    }
  }

  /**
   * Resolve o conflito do laudo. A versão e o laudo do servidor são relidos AGORA (o vistoriador decide vendo
   * as duas cópias, mas a do servidor pode ter mudado de novo enquanto ele olhava).
   */
  async function resolverConflito(vistoriaId: string, escolha: 'minha' | 'servidor'): Promise<{ ok: true } | { ok: false; erro: string }> {
    const atual = await store.vistorias.obter(vistoriaId)
    if (!atual.ok) return { ok: false, erro: atual.erro }
    const f = await db()
    if (escolha === 'servidor') {
      await f.gravarRascunho({ vistoriaId, laudo: atual.vistoria.laudo, versao: atual.vistoria.versao, gravadoEm: Date.now(), vistoria: copiaParaAparelho(atual.vistoria) })
      await mudar(resolverNoEstado(estado.value, vistoriaId, { escolha: 'servidor' }, Date.now()))
    } else {
      await mudar(resolverNoEstado(estado.value, vistoriaId, { escolha: 'minha', versaoServidor: atual.vistoria.versao, dono: dono() }, Date.now()))
      void processar()
    }
    return { ok: true }
  }

  /** Só depois de o vistoriador confirmar na tela: é o único caminho que apaga uma foto que não subiu. */
  async function descartarRetido(chave: ChaveItem) {
    const f = await db()
    await mudar(descartarNoEstado(estado.value, chave))
    if (chave.tipo === 'midia') await f.apagarMidia(chave.midiaId)
  }

  return {
    estado,
    avisos,
    disponivel,
    iniciar,
    processar,
    tentarAgora: aoVoltarSinal,
    adicionarMidia,
    salvarLaudo,
    rascunho,
    guardarCopia,
    resolverConflito,
    descartarRetido,
    pendentes: (vistoriaId: string) => pendentesNoEstado(doMembro(), vistoriaId),
    podeFinalizar: (vistoriaId: string) => podeFinalizarNoEstado(doMembro(), vistoriaId),
    retidos: (vistoriaId: string) => doMembro().retidos.filter((r) => r.item.vistoriaId === vistoriaId),
    /**
     * Fotos e vídeos deste membro que ainda estão no aparelho (na fila), para o campo mostrá-los no item. Sem os
     * bytes: a lista é relida a cada envio, e copiar dezenas de fotos da IndexedDB para a memória só para contar
     * pesaria no celular. Quem precisa da imagem pede `blobDaMidia`.
     */
    midiasNoAparelho: async (vistoriaId: string): Promise<{ midiaId: string; alvoId: string; tipo: 'foto' | 'video'; mime: string }[]> => {
      const ids = new Set(doMembro().fila.flatMap((i) => (i.tipo === 'midia' && i.vistoriaId === vistoriaId ? [i.midiaId] : [])))
      return ((await (await abrir())?.midiasDaVistoria(vistoriaId)) ?? [])
        .filter((m) => ids.has(m.midiaId))
        .map((m) => ({ midiaId: m.midiaId, alvoId: m.alvoId, tipo: m.tipo, mime: m.mime }))
    },
    /**
     * A mídia do aparelho como `Blob`, para a tela criar uma object URL (miniatura, visualizador). O `Blob` nasce
     * aqui, na leitura, e não fica guardado: a IndexedDB guarda `ArrayBuffer` porque o WebKit já perdeu Blob
     * gravado nela. `null` se os bytes já saíram (subiu, ou o navegador despejou a origem).
     */
    blobDaMidia: async (midiaId: string): Promise<Blob | null> => {
      const m = await (await abrir())?.lerMidia(midiaId)
      return m ? new Blob([m.bytes], { type: m.mime }) : null
    },
    midiasRetidas: async (vistoriaId: string) => {
      const ids = new Set(doMembro().retidos.flatMap((r) => (r.item.tipo === 'midia' && r.item.vistoriaId === vistoriaId ? [r.item.midiaId] : [])))
      return ((await (await abrir())?.midiasDaVistoria(vistoriaId)) ?? []).filter((m) => ids.has(m.midiaId))
    },
  }
}
