import { filaVazia, type EstadoFila } from '../../domain/fila-vistoria'
import type { LaudoVistoria } from '../../domain/types'

/**
 * Onde a fila do vistoriador mora no aparelho: IndexedDB nativo, sem biblioteca (o plano descartou `idb` e
 * afins: são 3 lojas e meia dúzia de operações, e cada dependência no shell vai para o precache do app).
 *
 * Não é o localStorage do resto do /gestao: ele guarda só texto, uns 5 MB por origem, e uma vistoria leva
 * dezenas de fotos e vídeos de até 60 s. Os bytes vão como `ArrayBuffer`, e não como `Blob`: o WebKit já
 * perdeu Blob guardado em IndexedDB em versões do iOS, e o ArrayBuffer é o formato que todo motor clona igual.
 *
 * No iPhone o app instalado e o Safari têm IndexedDB SEPARADOS (spike da Task 12): esta fila só existe na
 * janela onde foi gravada. O que é comum aos dois é o rascunho do servidor.
 */
export type MidiaLocal = {
  midiaId: string
  vistoriaId: string
  alvoId: string
  tipo: 'foto' | 'video'
  mime: string
  /** Hora do aparelho na captura (`File.lastModified`), lida antes de reduzir a foto. */
  capturadaEm: string | null
  bytes: ArrayBuffer
}

/** O laudo como o vistoriador deixou no aparelho, e a versão do servidor sobre a qual ele foi editado. */
export type RascunhoLocal = { vistoriaId: string; laudo: LaudoVistoria; versao: number; gravadoEm: number }

export interface FilaIdb {
  lerEstado(): Promise<EstadoFila>
  gravarEstado(e: EstadoFila): Promise<void>
  gravarMidia(m: MidiaLocal): Promise<void>
  lerMidia(midiaId: string): Promise<MidiaLocal | null>
  midiasDaVistoria(vistoriaId: string): Promise<MidiaLocal[]>
  apagarMidia(midiaId: string): Promise<void>
  gravarRascunho(r: RascunhoLocal): Promise<void>
  lerRascunho(vistoriaId: string): Promise<RascunhoLocal | null>
  apagarRascunho(vistoriaId: string): Promise<void>
  fechar(): void
}

const NOME = 'gestao-vistorias'
const VERSAO = 1
const ESTADO = 'estado'
const MIDIAS = 'midias'
const RASCUNHOS = 'rascunhos'
const CHAVE_ESTADO = 'fila'

const pedido = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, falha) => {
    r.onsuccess = () => ok(r.result)
    r.onerror = () => falha(r.error)
  })

/** `fabrica` entra por parâmetro para o teste usar o `fake-indexeddb`; no navegador é o `indexedDB` global. */
export function abrirFilaIdb(fabrica: IDBFactory = indexedDB): Promise<FilaIdb> {
  return new Promise((ok, falha) => {
    const req = fabrica.open(NOME, VERSAO)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(ESTADO)) db.createObjectStore(ESTADO)
      if (!db.objectStoreNames.contains(MIDIAS)) db.createObjectStore(MIDIAS, { keyPath: 'midiaId' }).createIndex('vistoriaId', 'vistoriaId')
      if (!db.objectStoreNames.contains(RASCUNHOS)) db.createObjectStore(RASCUNHOS, { keyPath: 'vistoriaId' })
    }
    req.onerror = () => falha(req.error)
    req.onsuccess = () => ok(envolver(req.result))
  })
}

function envolver(db: IDBDatabase): FilaIdb {
  const loja = (nome: string, modo: IDBTransactionMode) => db.transaction(nome, modo).objectStore(nome)
  /** Escrita só conta quando a transação termina: o `onsuccess` do pedido ainda pode ser desfeito. */
  const gravar = (nome: string, faz: (s: IDBObjectStore) => IDBRequest) =>
    new Promise<void>((ok, falha) => {
      const tx = db.transaction(nome, 'readwrite')
      faz(tx.objectStore(nome))
      tx.oncomplete = () => ok()
      tx.onerror = () => falha(tx.error)
      tx.onabort = () => falha(tx.error)
    })

  return {
    async lerEstado() {
      return ((await pedido(loja(ESTADO, 'readonly').get(CHAVE_ESTADO))) as EstadoFila | undefined) ?? filaVazia()
    },
    gravarEstado: (e) => gravar(ESTADO, (s) => s.put(e, CHAVE_ESTADO)),
    gravarMidia: (m) => gravar(MIDIAS, (s) => s.put(m)),
    async lerMidia(id) {
      return ((await pedido(loja(MIDIAS, 'readonly').get(id))) as MidiaLocal | undefined) ?? null
    },
    async midiasDaVistoria(vistoriaId) {
      return (await pedido(loja(MIDIAS, 'readonly').index('vistoriaId').getAll(vistoriaId))) as MidiaLocal[]
    },
    apagarMidia: (id) => gravar(MIDIAS, (s) => s.delete(id)),
    gravarRascunho: (r) => gravar(RASCUNHOS, (s) => s.put(r)),
    async lerRascunho(vistoriaId) {
      return ((await pedido(loja(RASCUNHOS, 'readonly').get(vistoriaId))) as RascunhoLocal | undefined) ?? null
    },
    apagarRascunho: (vistoriaId) => gravar(RASCUNHOS, (s) => s.delete(vistoriaId)),
    fechar: () => db.close(),
  }
}
