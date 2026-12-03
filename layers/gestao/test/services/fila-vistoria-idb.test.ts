import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { abrirFilaIdb } from '../../app/services/filaVistoriaIdb'
import { enfileirarMidia, filaVazia } from '../../domain/fila-vistoria'

/**
 * A fila só vale se sobreviver ao app fechado: o vistoriador tira as fotos no subsolo, fecha o app, e o envio
 * acontece horas depois. A ameaça é um armazenamento que parece funcionar na sessão e volta vazio ao reabrir.
 * «Fechar» aqui é fechar a conexão e abrir outra na mesma fábrica, que é o que o navegador faz ao reabrir o app.
 */
const bytes = (n: number) => new Uint8Array(Array.from({ length: n }, (_, i) => i % 256)).buffer

describe('retomaFilaDoIndexedDB', () => {
  it('grava, fecha e relê a mesma fila, a mídia e o rascunho do laudo', async () => {
    const idb = new IDBFactory()
    const a = await abrirFilaIdb(idb)
    const estado = enfileirarMidia(filaVazia(), { midiaId: 'm-1', vistoriaId: 'v-1', dono: 'membro-a' }, 1000)
    await a.gravarEstado(estado)
    await a.gravarMidia({ midiaId: 'm-1', vistoriaId: 'v-1', alvoId: 'i-1', tipo: 'foto', mime: 'image/jpeg', capturadaEm: '2026-12-02T12:00:00Z', bytes: bytes(2048) })
    await a.gravarRascunho({ vistoriaId: 'v-1', laudo: { ambientes: [] }, versao: 3, gravadoEm: 1000 })
    a.fechar()

    const b = await abrirFilaIdb(idb)
    expect(await b.lerEstado()).toEqual(estado)
    const m = await b.lerMidia('m-1')
    expect(m).toMatchObject({ vistoriaId: 'v-1', alvoId: 'i-1', mime: 'image/jpeg', capturadaEm: '2026-12-02T12:00:00Z' })
    expect(new Uint8Array(m!.bytes)).toEqual(new Uint8Array(bytes(2048)))
    expect(await b.lerRascunho('v-1')).toMatchObject({ versao: 3, laudo: { ambientes: [] } })
    b.fechar()
  })

  it('banco novo começa com a fila vazia, não com erro', async () => {
    const f = await abrirFilaIdb(new IDBFactory())
    expect(await f.lerEstado()).toEqual(filaVazia())
    expect(await f.lerMidia('nao-existe')).toBeNull()
    expect(await f.lerRascunho('nao-existe')).toBeNull()
  })

  it('apagar a mídia tira os bytes, e só dela', async () => {
    const f = await abrirFilaIdb(new IDBFactory())
    const base = { vistoriaId: 'v-1', alvoId: 'i-1', tipo: 'foto' as const, mime: 'image/jpeg', capturadaEm: null, bytes: bytes(4) }
    await f.gravarMidia({ ...base, midiaId: 'm-1' })
    await f.gravarMidia({ ...base, midiaId: 'm-2' })
    await f.apagarMidia('m-1')
    expect(await f.lerMidia('m-1')).toBeNull()
    expect(await f.lerMidia('m-2')).not.toBeNull()
    expect((await f.midiasDaVistoria('v-1')).map((x) => x.midiaId)).toEqual(['m-2'])
  })

  // Medido no navegador: a tela grava o estado e o laudo direto do `useState`/`ref`, que são Proxy do Vue, e o
  // structured clone do IndexedDB recusa Proxy («could not be cloned»). A foto entrava na fila da tela e o
  // estado não chegava ao disco: ao reabrir o app, a fila voltava vazia com os bytes órfãos no banco.
  it('aceita estado e rascunho vindos de objeto reativo do Vue', async () => {
    const f = await abrirFilaIdb(new IDBFactory())
    const estado = reactive(enfileirarMidia(filaVazia(), { midiaId: 'm-1', vistoriaId: 'v-1', dono: 'membro-a' }, 1000))
    await f.gravarEstado({ ...estado, fila: [...estado.fila] })
    const laudo = reactive({ ambientes: [{ id: 'a1', nome: 'Sala', itens: [] }] })
    await f.gravarRascunho({ vistoriaId: 'v-1', laudo, versao: 1, gravadoEm: 1 })
    expect((await f.lerEstado()).fila).toHaveLength(1)
    expect((await f.lerRascunho('v-1'))?.laudo.ambientes[0]?.nome).toBe('Sala')
  })
})
