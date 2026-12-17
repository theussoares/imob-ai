import type { AnuncioDoAnunciante, FotoPlanejada } from '~~/shared/models/classificados'
import { IMAGE_SIZE_LG, IMAGE_SIZE_SM, resizeForUpload } from './image'

/**
 * Foto de anúncio na tela do anunciante, em três estados:
 * - `atual`: já aprovada, está no `property-images` (tem `id`);
 * - `pendente`: já subiu para o bucket privado, ainda não foi aprovada (tem `path`/`pathSm`);
 * - `local`: só no aparelho, com os dois tamanhos já gerados, esperando o anúncio existir para subir.
 */
export interface FotoItem {
  chave: string
  estado: 'atual' | 'pendente' | 'local'
  id?: string
  path?: string
  pathSm?: string
  /** O que a tela mostra: URL pública, URL assinada (5 min) ou `blob:` local. */
  url: string
  lg?: Blob
  sm?: Blob
}

/**
 * O servidor recusa data URL de foto grande acima de 600 mil caracteres (e a pequena acima de 150 mil).
 * Foto de celular em PNG/JPEG de fallback (Safari sem WebP) passa disso a 1600 px com qualidade alta, e o
 * erro só apareceria no envio. Por isso a codificação desce de qualidade e de lado até caber, em vez de
 * mandar e torcer. Os números espelham `FOTO_URL_MAX_CHARS` em `server/utils/gestao-fotos.ts`.
 */
const LIMITE_LG_CHARS = 580_000
const LIMITE_SM_CHARS = 140_000
const TENTATIVAS_LG: [number, number][] = [[IMAGE_SIZE_LG, 0.8], [IMAGE_SIZE_LG, 0.62], [1280, 0.62], [1024, 0.55]]

/** Chars da data URL: `data:<tipo>;base64,` + 4 chars a cada 3 bytes. */
const charsEmDataUrl = (b: Blob) => 24 + Math.ceil(b.size / 3) * 4

export async function prepararFotoLocal(arquivo: File): Promise<FotoItem> {
  let lg: Blob | null = null
  for (const [lado, qualidade] of TENTATIVAS_LG) {
    const r = await resizeForUpload(arquivo, lado, 'image/jpeg', qualidade)
    lg = r.blob
    if (charsEmDataUrl(lg) <= LIMITE_LG_CHARS) break
  }
  if (!lg || charsEmDataUrl(lg) > LIMITE_LG_CHARS) throw new Error('Esta foto ficou grande demais. Tente outra.')
  let sm = (await resizeForUpload(arquivo, IMAGE_SIZE_SM, 'image/jpeg', 0.72)).blob
  if (charsEmDataUrl(sm) > LIMITE_SM_CHARS) sm = (await resizeForUpload(arquivo, 480, 'image/jpeg', 0.6)).blob
  return { chave: `local-${Math.random().toString(36).slice(2)}`, estado: 'local', url: URL.createObjectURL(sm), lg, sm }
}

function dataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader()
    leitor.onload = () => resolve(String(leitor.result))
    leitor.onerror = () => reject(new Error('Não foi possível ler a foto.'))
    leitor.readAsDataURL(b)
  })
}

/**
 * Duas por requisição, e não as quatro que o servidor aceita: 4 x ~600 mil caracteres passariam dos 4,5 MB de
 * corpo da função na Vercel, e o 413 viria sem mensagem nossa. Duas cabem com folga e custam só uma ida a mais.
 */
const FOTOS_POR_REQUISICAO = 2

/**
 * `manter`: caminhos das fotos `pendente` que a tela ainda mostra. O servidor apaga as soltas fora dela (envio
 * abandonado) antes de aplicar o teto; sem a lista, o lote 2 apagaria o que o lote 1 acabou de subir.
 */
export type EnvioDeFotos = (
  propertyId: string,
  corpo: { url: string; urlSm: string }[],
  manter: string[],
) => Promise<{ fotos: { path: string; pathSm: string; url: string }[] }>

/** Envio do anunciante: rota da sessão dele. */
const envioDoAnunciante: EnvioDeFotos = (propertyId, fotos, manter) =>
  anuncianteFetch(`/api/classificados/anuncios/${propertyId}/fotos`, { method: 'POST', body: { fotos, manter } })

const pendentesDe = (itens: FotoItem[]): string[] =>
  itens.flatMap((f) => (f.estado === 'pendente' ? [f.path!, f.pathSm!] : []))

/**
 * Sobe as fotos `local` de `itens` e devolve a lista com elas já `pendente`; as demais passam intactas, na mesma ordem.
 * `enviar` troca só a rota: a /gestao sobe pela rota do moderador (`.../anunciantes/[id]/anuncios/[propertyId]/fotos`),
 * e copiar o lote, o limite por requisição e a troca do `blob:` só para mudar a URL faria as duas divergirem.
 */
export async function enviarFotosLocais(
  propertyId: string,
  itens: FotoItem[],
  enviar: EnvioDeFotos = envioDoAnunciante,
  onLote?: (parcial: FotoItem[]) => void,
): Promise<FotoItem[]> {
  const saida = [...itens]
  const indices = itens.flatMap((f, i) => (f.estado === 'local' ? [i] : []))
  for (let i = 0; i < indices.length; i += FOTOS_POR_REQUISICAO) {
    const lote = indices.slice(i, i + FOTOS_POR_REQUISICAO)
    const corpo = await Promise.all(
      lote.map(async (idx) => ({ url: await dataUrl(itens[idx]!.lg!), urlSm: await dataUrl(itens[idx]!.sm!) })),
    )
    const r = await enviar(propertyId, corpo, pendentesDe(saida))
    lote.forEach((idx, k) => {
      const enviada = r.fotos[k]
      if (!enviada) throw new Error('O envio da foto não foi confirmado.')
      const antiga = itens[idx]!
      if (antiga.url.startsWith('blob:')) URL.revokeObjectURL(antiga.url)
      saida[idx] = { chave: antiga.chave, estado: 'pendente', path: enviada.path, pathSm: enviada.pathSm, url: enviada.url }
    })
    // A cada lote, e não só no fim: o que já está no bucket privado precisa chegar à tela mesmo que o lote seguinte
    // caia. Devolver a lista só no `return` perdia o progresso no `throw`, e a nova tentativa subia tudo de novo,
    // deixando os arquivos do 1o lote órfãos num bucket que ninguém lista.
    onLote?.([...saida])
  }
  return saida
}

export function planoDeFotos(itens: FotoItem[]): FotoPlanejada[] {
  return itens.map((f): FotoPlanejada => {
    if (f.estado === 'atual') return { origem: 'atual', id: f.id! }
    if (f.estado === 'pendente') return { origem: 'pendente', path: f.path!, pathSm: f.pathSm! }
    throw new Error('Há foto que ainda não foi enviada.')
  })
}

/** Assinatura da lista para saber se o dono mexeu nas fotos (ordem inclusa) sem comparar arquivos. */
export function assinaturaDasFotos(itens: FotoItem[]): string {
  return itens.map((f) => (f.estado === 'atual' ? `a:${f.id}` : f.estado === 'pendente' ? `p:${f.path}` : `l:${f.chave}`)).join('|')
}

/**
 * As fotos que o dono vê ao abrir: o plano pendente, quando há (é a versão mais recente que ele mesmo enviou), ou
 * as aprovadas. Foto pendente sem URL assinada (o servidor deixa de fora a que não assina) some da lista em vez de
 * quebrar a tela; o salvamento seguinte, sem ela no plano, a descarta.
 */
export function fotosIniciais(a: AnuncioDoAnunciante): FotoItem[] {
  const plano = a.pendencia?.fotos
  if (!plano) return a.fotos.map((f) => ({ chave: `a-${f.id}`, estado: 'atual', id: f.id, url: f.urlSm || f.url }))
  const saida: FotoItem[] = []
  for (const p of plano) {
    if (p.origem === 'atual') {
      const f = a.fotos.find((x) => x.id === p.id)
      if (f) saida.push({ chave: `a-${f.id}`, estado: 'atual', id: f.id, url: f.urlSm || f.url })
    } else {
      const f = a.fotosPendentes.find((x) => x.path === p.path)
      if (f) saida.push({ chave: `p-${p.path}`, estado: 'pendente', path: p.path, pathSm: p.pathSm, url: f.urlSm || f.url || '' })
    }
  }
  return saida
}
