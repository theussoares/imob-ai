/**
 * Cache de URLs assinadas de mídia, sem Vue para ser testável em Node puro (o composable só põe o mapa num
 * `ref`). A URL assinada dura poucos segundos e a revisão de um laudo tem dezenas de miniaturas: pedir todas
 * de uma vez abriria dezenas de conexões no celular e atrasaria as primeiras, então há um teto global de 4
 * buscas simultâneas. Alternativa descartada: buscar só ao abrir o visualizador — a miniatura ficaria vazia.
 */

export const MAX_BUSCAS_SIMULTANEAS = 4

/**
 * A URL assinada vale ~60 s. Uma sala de revisão aberta por minutos expira a mesma mídia várias vezes: «uma
 * renovação por id para sempre» mostrava «não foi possível abrir» na segunda expiração legítima. Passados 50 s
 * da última renovação a expiração é normal e renova; antes disso a URL recém-trocada falhou de verdade.
 */
export const IDADE_RENOVACAO_MS = 50_000

export interface UrlsDeMidia {
  /** `undefined` = ainda não pedida; `null` = pedida e sem URL utilizável. */
  url: (id: string) => string | null | undefined
  pedir: (ids: readonly string[]) => Promise<void>
  /**
   * A URL expirou. Renova de novo só se a última renovação tem mais de `IDADE_RENOVACAO_MS`; dentro disso a
   * nova URL também falhou, é falha real: grava `null` e para (sem laço de buscas).
   */
  renovar: (id: string) => Promise<void>
  /**
   * O toque no ↻ e o erro da miniatura. Sem URL, pede de novo; com URL, ela expirou antes de a imagem lazy
   * carregar e `pedir` devolveria a mesma do cache, então renova (com o mesmo freio de idade, sem laço).
   */
  repetir: (id: string) => Promise<void>
}

export function criarUrlsDeMidia(
  buscar: (midiaId: string) => Promise<string | null>,
  aoMudar: (urls: Readonly<Record<string, string | null>>) => void = () => {},
  agora: () => number = Date.now,
): UrlsDeMidia {
  let urls: Record<string, string | null> = {}
  const pedidas = new Map<string, Promise<void>>()
  const renovadaEm = new Map<string, number>()
  let ativas = 0
  const fila: Array<() => void> = []

  const gravar = (id: string, url: string | null) => {
    urls = { ...urls, [id]: url }
    aoMudar(urls)
  }

  async function comVaga<T>(tarefa: () => Promise<T>): Promise<T> {
    // A vaga passa direto para quem esperava: decrementar e deixar o acordado incrementar depois abria uma brecha
    // de um microtask em que um pedido novo também entrava, e o teto virava 5.
    if (ativas >= MAX_BUSCAS_SIMULTANEAS) await new Promise<void>((r) => fila.push(r))
    else ativas++
    try {
      return await tarefa()
    } finally {
      const proximo = fila.shift()
      if (proximo) proximo()
      else ativas--
    }
  }

  const buscarSeguro = (id: string) =>
    comVaga(async () => {
      try {
        return (await buscar(id)) ?? null
      } catch {
        return null
      }
    })

  const api: UrlsDeMidia = {
    url: (id) => urls[id],
    repetir: (id) => (urls[id] ? api.renovar(id) : api.pedir([id])),
    pedir(ids) {
      const todas = ids.map((id) => {
        let p = pedidas.get(id)
        if (!p) {
          p = buscarSeguro(id).then((u) => {
            // Falha não é definitiva (rede de celular oscila): sai de `pedidas` para o próximo pedido tentar de novo.
            if (u === null) pedidas.delete(id)
            gravar(id, u)
          })
          pedidas.set(id, p)
        }
        return p
      })
      return Promise.all(todas).then(() => {})
    },
    async renovar(id) {
      const ultima = renovadaEm.get(id)
      if (ultima !== undefined && agora() - ultima < IDADE_RENOVACAO_MS) {
        // Esquece o pedido antigo: o ↻ da miniatura chama `pedir`, que senão devolveria a promessa já resolvida.
        pedidas.delete(id)
        gravar(id, null)
        return
      }
      renovadaEm.set(id, agora())
      const u = await buscarSeguro(id)
      if (u === null) pedidas.delete(id)
      gravar(id, u)
    },
  }
  return api
}

/** Espera pela URL nova depois de `renovar`. Passou disso sem mudança, a renovação não resolveu. */
export const ESPERA_RENOVACAO_MS = 4000

/**
 * A renovação só ajuda se trouxer uma URL diferente: a mesma string faria o navegador não recarregar nada e a
 * tela ficaria em «carregando de novo» para sempre (backend idempotente, mock). `null` é a segunda falha de
 * `renovar`. Alternativa descartada: reagir só ao evento de erro do elemento, que não dispara quando a `src` não muda.
 */
export function renovacaoFalhou(antes: string | null | undefined, depois: string | null | undefined): boolean {
  return depois == null || depois === antes
}
