export function motivoParaNaoPublicar(entrada: {
  tag: string | undefined
  versao: string
  naMain: boolean
  sha: string
  noAr: { versao: string; sha: string }
}): string | null
