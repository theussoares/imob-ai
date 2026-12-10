/**
 * Sobe o arquivo para a URL assinada do Storage. Injetável: o teste não tem rede.
 * `aoProgredir` recebe 0 a 100; sem ele o envio não informa andamento.
 */
export type Subir = (uploadUrl: string, arquivo: Blob, mime: string, aoProgredir?: (pct: number) => void) => Promise<void>

/** Inteiro para baixo, travado em 100; total desconhecido (0) dá 0 em vez de NaN ou Infinity. */
export function percentualEnviado(enviados: number, total: number): number {
  if (!(total > 0)) return 0
  return Math.min(100, Math.max(0, Math.floor((enviados / total) * 100)))
}

function montarForm(arquivo: Blob): FormData {
  const form = new FormData()
  form.append('cacheControl', '3600')
  form.append('', arquivo)
  return form
}

/**
 * Mesmo caminho do `uploadToSignedUrl` do supabase-js: PUT multipart, o arquivo no campo sem nome.
 *
 * Mora em `shared/` porque o painel (`HttpGestaoRepository`) e a Área do Cliente (comprovante, fotos do
 * problema e da vistoria) sobem pelo mesmo tipo de URL: uma cópia no portal divergiria no primeiro ajuste de
 * cabeçalho. Alternativa descartada: o portal importar do serviço do painel, que levaria a classe inteira do
 * repositório para a página do cliente.
 *
 * Com `aoProgredir` sobe por XHR: `fetch` não informa progresso de envio. Sem ele fica o `fetch`, que é o
 * caminho do painel e também das fotos do problema e da vistoria no portal; hoje só o comprovante mostra
 * o percentual.
 */
export const subirParaUrlAssinada: Subir = async (uploadUrl, arquivo, _mime, aoProgredir) => {
  if (aoProgredir && typeof XMLHttpRequest !== 'undefined') {
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('PUT', uploadUrl)
      xhr.setRequestHeader('x-upsert', 'false')
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) aoProgredir(percentualEnviado(ev.loaded, ev.total))
      }
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`upload ${xhr.status}`)))
      // Abort e timeout também têm de encerrar a promessa: sem eles ela nunca resolve e a tela fica em «Enviando…».
      const caiu = () => reject(new TypeError('Failed to fetch'))
      xhr.onerror = caiu
      xhr.onabort = caiu
      xhr.ontimeout = caiu
      xhr.send(montarForm(arquivo))
    })
    return
  }
  const r = await fetch(uploadUrl, { method: 'PUT', body: montarForm(arquivo), headers: { 'x-upsert': 'false' } })
  if (!r.ok) throw new Error(`upload ${r.status}`)
}
