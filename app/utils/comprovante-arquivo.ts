import { conferirArquivoComprovante, mimeDoArquivo } from '~~/shared/utils/portal-financeiro'

/** Injetável: em Node não há canvas, e o teste precisa ver se e quando a redução roda. */
export type Reduzir = (f: File) => Promise<{ blob: Blob; ext: string; contentType: string }>

const MSG_FOTO_ILEGIVEL = 'Não foi possível ler esta foto. Escolha outra foto ou envie um PDF.'

/**
 * Foto é o que o tipo OU a extensão dizem ser foto. A checagem de tipo (`conferirArquivoComprovante`) aceita pela
 * extensão, e o `type` que o navegador entrega não é confiável: seletor de nuvem e galeria de alguns Androids
 * mandam `foto.jpg` com `type` vazio, `application/octet-stream` ou `image/jpg`. Decidir só pelo `type` (o
 * `isResizableImage` do painel, e depois só pelo `mimeDoArquivo`, que devolve o `type` sempre que vem algum)
 * subia essas fotos cruas, com a localização da câmera. Na dúvida reduz: um arquivo que não é imagem falha no
 * canvas e vira «Não foi possível ler esta foto», nunca sobe o original.
 * HEIC entra porque o Safari o decodifica no canvas e devolve JPEG; onde o navegador não lê, a redução falha e
 * a pessoa recebe a mesma frase, em vez de um «use JPG» sobre a foto que a câmera tirou.
 */
const MIME_DE_FOTO = /^image\/(jpeg|png|webp|heic|heif)$/i
const EXTENSAO_DE_FOTO = /\.(jpe?g|png|webp|heic|heif)$/i
const ehFoto = (f: File) => MIME_DE_FOTO.test(mimeDoArquivo(f.name, f.type)) || EXTENSAO_DE_FOTO.test(f.name.trim())

/**
 * O arquivo do comprovante como ele vai subir.
 *
 * Foto passa pela redução no aparelho (na folha, `resizeForUpload` a 1920 px, a mesma das fotos do problema):
 * o canvas regrava a imagem sem os metadados, e a localização que a câmera grava não chega ao servidor, como a
 * política já afirma para as fotos da vistoria e do problema. De quebra, a foto de 20 MB do celular cabe no
 * limite de 15. Por isso a checagem de tamanho vem DEPOIS da redução: na ordem inversa, a pessoa leria «passa
 * de 15 MB» sobre uma foto que, reduzida, teria uns 500 KB, e não teria foto menor para mandar.
 *
 * Se a redução falha, recusa em vez de subir o original: cair no arquivo cru levaria a localização junto. PDF
 * (e o que não for imagem que o canvas lê) segue como veio; a checagem de tipo recusa o que não serve.
 */
export async function prepararArquivoComprovante(f: File, reduzir: Reduzir): Promise<{ arquivo: Blob; nome: string; mime: string }> {
  let pronto: { arquivo: Blob; nome: string; mime: string }
  if (ehFoto(f)) {
    let r: Awaited<ReturnType<Reduzir>>
    try {
      r = await reduzir(f)
    } catch {
      // O erro do `createImageBitmap` vem em inglês técnico; o de `encodeWithFallback` pede outro navegador,
      // que no celular a pessoa não tem. Os dois têm a mesma saída: outra foto ou um PDF.
      throw new Error(MSG_FOTO_ILEGIVEL)
    }
    const base = f.name.replace(/\.[^./]*$/, '') || 'foto'
    pronto = { arquivo: r.blob, nome: `${base}.${r.ext}`, mime: r.contentType }
  } else {
    pronto = { arquivo: f, nome: f.name, mime: mimeDoArquivo(f.name, f.type) }
  }
  const erro = conferirArquivoComprovante({ nome: pronto.nome, tamanho: pronto.arquivo.size })
  if (erro) throw new Error(erro)
  return pronto
}
