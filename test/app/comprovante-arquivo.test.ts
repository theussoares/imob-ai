import { describe, expect, it, vi } from 'vitest'
import { prepararArquivoComprovante } from '../../app/utils/comprovante-arquivo'

/**
 * O arquivo do comprovante antes de subir.
 *
 * A ameaça do primeiro caso é a ordem: conferir o tamanho ANTES de reduzir recusa com «passa de 15 MB» a
 * foto de 20 MB que o celular acabou de tirar e que, reduzida, teria uns 500 KB. A pessoa não tem outra
 * foto menor para mandar, e o comprovante não chega. A redução também é o que tira a localização que a
 * câmera grava; o teste de fonte em `portal-mobile.test.ts` prende que a folha passa por aqui.
 */
const arquivo = (nome: string, type: string, bytes: number) => new File([new Uint8Array(bytes)], nome, { type })

describe('prepararArquivoComprovante', () => {
  it('foto de câmera acima de 15 MB é reduzida antes da checagem de tamanho', async () => {
    const reduzir = vi.fn(async () => ({ blob: new Blob([new Uint8Array(500_000)], { type: 'image/jpeg' }), ext: 'jpg', contentType: 'image/jpeg' }))
    const r = await prepararArquivoComprovante(arquivo('IMG_0001.jpeg', 'image/jpeg', 20 * 1024 * 1024), reduzir)
    expect(reduzir).toHaveBeenCalledOnce()
    expect(r).toMatchObject({ nome: 'IMG_0001.jpg', mime: 'image/jpeg' })
    expect(r.arquivo.size).toBe(500_000)
  })

  it('foto com `type` vazio (seletor de nuvem no Android) também passa pela redução', async () => {
    // Aceita pela extensão e decidida pelo `type`, ela subia como veio: com a localização que a câmera gravou.
    const reduzir = vi.fn(async () => ({ blob: new Blob([new Uint8Array(400_000)], { type: 'image/jpeg' }), ext: 'jpg', contentType: 'image/jpeg' }))
    const r = await prepararArquivoComprovante(arquivo('IMG.jpg', '', 3_000_000), reduzir)
    expect(reduzir).toHaveBeenCalledOnce()
    expect(r).toMatchObject({ nome: 'IMG.jpg', mime: 'image/jpeg' })
    expect(r.arquivo.size).toBe(400_000)
  })

  it.each(['application/octet-stream', 'image/jpg', 'image/gif'])('`.jpg` com `type` «%s» também passa pela redução', async (type) => {
    // O `type` vindo do seletor é o que o aplicativo de origem quis dizer; a extensão é o que a checagem aceita.
    // Pela extensão `.jpg` ela entra, então tem de entrar pela redução também, ou sobe com a localização.
    const reduzir = vi.fn(async () => ({ blob: new Blob([new Uint8Array(200_000)], { type: 'image/jpeg' }), ext: 'jpg', contentType: 'image/jpeg' }))
    const r = await prepararArquivoComprovante(arquivo('a.jpg', type, 1_000_000), reduzir)
    expect(reduzir).toHaveBeenCalledOnce()
    expect(r).toMatchObject({ nome: 'a.jpg', mime: 'image/jpeg' })
  })

  it('HEIC do iPhone vai à redução, que devolve JPEG, em vez de cair no «use JPG»', async () => {
    const reduzir = vi.fn(async () => ({ blob: new Blob([new Uint8Array(300_000)], { type: 'image/jpeg' }), ext: 'jpg', contentType: 'image/jpeg' }))
    const r = await prepararArquivoComprovante(arquivo('IMG_0002.HEIC', 'image/heic', 2_000_000), reduzir)
    expect(reduzir).toHaveBeenCalledOnce()
    expect(r).toMatchObject({ nome: 'IMG_0002.jpg', mime: 'image/jpeg' })
  })

  it('PDF segue como veio, sem passar pela redução', async () => {
    const reduzir = vi.fn()
    const r = await prepararArquivoComprovante(arquivo('comprovante.pdf', 'application/pdf', 300_000), reduzir)
    expect(reduzir).not.toHaveBeenCalled()
    expect(r).toMatchObject({ nome: 'comprovante.pdf', mime: 'application/pdf' })
  })

  it('PDF acima de 15 MB: a mensagem de sempre', async () => {
    await expect(prepararArquivoComprovante(arquivo('a.pdf', 'application/pdf', 16 * 1024 * 1024), vi.fn())).rejects.toThrow(
      'O arquivo passa de 15 MB. Envie uma foto ou um PDF menor.',
    )
  })

  it('foto que o navegador não consegue ler não sobe crua: recusa com frase legível', async () => {
    // Cair no arquivo original levaria a localização da câmera ao servidor, que a política diz não guardar.
    // E o erro do `createImageBitmap` vem em inglês técnico («The source image could not be decoded»).
    const reduzir = vi.fn(async () => {
      throw new DOMException('The source image could not be decoded.', 'InvalidStateError')
    })
    await expect(prepararArquivoComprovante(arquivo('foto.png', 'image/png', 2_000_000), reduzir)).rejects.toThrow(
      'Não foi possível ler esta foto. Escolha outra foto ou envie um PDF.',
    )
  })
})
