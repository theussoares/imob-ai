/** Sobe o arquivo para a URL assinada do Storage. Injetável: o teste não tem rede. */
export type Subir = (uploadUrl: string, arquivo: Blob, mime: string) => Promise<void>

/**
 * Mesmo caminho do `uploadToSignedUrl` do supabase-js: PUT multipart, o arquivo no campo sem nome.
 *
 * Mora em `shared/` porque o painel (`HttpGestaoRepository`) e a Área do Cliente (comprovante) sobem pelo
 * mesmo tipo de URL: uma cópia no portal divergiria no primeiro ajuste de cabeçalho. Alternativa descartada:
 * o portal importar do serviço do painel, que levaria a classe inteira do repositório para a página do cliente.
 */
export const subirParaUrlAssinada: Subir = async (uploadUrl, arquivo) => {
  const form = new FormData()
  form.append('cacheControl', '3600')
  form.append('', arquivo)
  const r = await fetch(uploadUrl, { method: 'PUT', body: form, headers: { 'x-upsert': 'false' } })
  if (!r.ok) throw new Error(`upload ${r.status}`)
}
