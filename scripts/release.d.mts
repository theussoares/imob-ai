export function motivoParaNaoPublicar(entrada: {
  tag: string | undefined
  versao: string
  naMain: boolean
  conteudo: string
  noAr: { versao: string; conteudo: string }
}): string | null
