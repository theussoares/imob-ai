/**
 * Imagens do site enviadas pelo painel de gestão (logo clara, logo escura, ícone, foto do hero).
 *
 * Por que passa pelo servidor: o `/admin/site` sobe direto para o Storage, o que só funciona para quem é
 * `tenant_members` (a policy de storage da 0012 olha esse vínculo). Quem edita o site pelo gestão é recepção ou
 * jurídico, que não têm esse vínculo. Mesma escolha das fotos de imóvel (`gestao-fotos.ts`): o navegador manda
 * a imagem já reduzida como data URL, e o servidor confere os bytes e grava na pasta do tenant DA SESSÃO.
 *
 * Tipo pelos BYTES, nunca pelo cabeçalho do data URL: `data:image/png;base64,<svg…>` é o truque clássico para
 * subir HTML/SVG num bucket público. PNG entra (logo com fundo transparente é o caso de uso), SVG não: a mesma
 * razão, e não há como higienizar um SVG aqui.
 */

export type AlvoImagemSite = 'logo' | 'logo-escura' | 'favicon' | 'hero'

export const ALVOS_IMAGEM_SITE: readonly AlvoImagemSite[] = ['logo', 'logo-escura', 'favicon', 'hero']

export const DESTINO_IMAGEM_SITE: Record<AlvoImagemSite, { bucket: 'tenant-logos' | 'tenant-hero'; prefixo: string; campo: 'logoUrl' | 'logoDarkUrl' | 'faviconUrl' | 'heroImage' }> = {
  logo: { bucket: 'tenant-logos', prefixo: 'logo', campo: 'logoUrl' },
  'logo-escura': { bucket: 'tenant-logos', prefixo: 'logo-escura', campo: 'logoDarkUrl' },
  favicon: { bucket: 'tenant-logos', prefixo: 'favicon', campo: 'faviconUrl' },
  hero: { bucket: 'tenant-hero', prefixo: 'hero', campo: 'heroImage' },
}

/** Teto do data URL (base64) por alvo. Logo e ícone reduzidos a 256 px cabem folgados; o hero é full-bleed. */
export const TETO_IMAGEM_SITE: Record<AlvoImagemSite, number> = { logo: 400_000, 'logo-escura': 400_000, favicon: 400_000, hero: 2_400_000 }

export type TipoImagemSite = 'image/png' | 'image/jpeg' | 'image/webp'
const EXTENSAO: Record<TipoImagemSite, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

export function tipoPelosBytes(b: Buffer): TipoImagemSite | null {
  if (b.length >= 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'image/png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

export type ImagemSiteLida = { ok: true; alvo: AlvoImagemSite; bytes: Buffer; tipo: TipoImagemSite; ext: string } | { ok: false; erro: string }

export function lerImagemSite(corpo: unknown): ImagemSiteLida {
  if (!corpo || typeof corpo !== 'object') return { ok: false, erro: 'Dados inválidos.' }
  const { alvo, url } = corpo as { alvo?: unknown; url?: unknown }
  if (typeof alvo !== 'string' || !(ALVOS_IMAGEM_SITE as readonly string[]).includes(alvo)) return { ok: false, erro: 'Escolha qual imagem enviar.' }
  const a = alvo as AlvoImagemSite
  if (typeof url !== 'string') return { ok: false, erro: 'O arquivo precisa ser uma imagem.' }
  const m = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url)
  if (!m) return { ok: false, erro: 'Use imagens em PNG, JPG ou WebP.' }
  if (url.length >= TETO_IMAGEM_SITE[a]) return { ok: false, erro: 'A imagem é grande demais depois de reduzida.' }
  const bytes = Buffer.from(m[1]!, 'base64')
  const tipo = tipoPelosBytes(bytes)
  if (!tipo) return { ok: false, erro: 'Use imagens em PNG, JPG ou WebP.' }
  return { ok: true, alvo: a, bytes, tipo, ext: EXTENSAO[tipo] }
}

/** Caminho no bucket: a pasta é o slug da sessão, o nome é único por instante (sem `upsert`, que pede policy de SELECT). */
export const caminhoImagemSite = (slug: string, prefixo: string, agora: number, ext: string): string => `${slug}/${prefixo}-${agora}.${ext}`
