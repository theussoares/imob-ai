import { luminanciaMedia } from '../../domain/vistoria-tela'

/** Lado do canvas da medida. A média de luz não precisa de detalhe, e ler 1920 px de pixels travaria o celular. */
const LADO = 64

/**
 * Luz média (0 a 1) de uma foto, medida no aparelho antes de a foto entrar na fila: «Refazer» precisa descartar
 * antes, porque o que entra na fila só sai por recusa (`descartarRetido`). A conta mora em `luminanciaMedia`,
 * testada em Node; aqui só se decodifica e se reduz, o que exige canvas de navegador.
 *
 * `null` quando o navegador não decodifica (HEIC fora do Safari, canvas negado): sem medida, a tela não pergunta
 * nada e a foto segue para a fila como sempre. Perguntar «escura?» sem saber seria um toque a mais em toda foto.
 */
export async function medirLuminancia(blob: Blob): Promise<number | null> {
  if (typeof document === 'undefined') return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = LADO
    canvas.height = LADO
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    // `createImageBitmap` sem as opções de redimensionar: o Safari as recusa. O `drawImage` já reduz para 64 px.
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob)
      ctx.drawImage(bmp, 0, 0, LADO, LADO)
      bmp.close()
    } else {
      const url = URL.createObjectURL(blob)
      try {
        const img = new Image()
        img.src = url
        await img.decode()
        ctx.drawImage(img, 0, 0, LADO, LADO)
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    return luminanciaMedia(ctx.getImageData(0, 0, LADO, LADO).data)
  } catch {
    return null
  }
}
