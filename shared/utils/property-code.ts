/**
 * Formato aceito para o código de imóvel que chega pela URL.
 *
 * Baseado em como o código nasce: o gestão gera `IM-0001` (prefixo, hífen,
 * número com zeros), o catálogo usa `NC-0231` e as importações trouxeram
 * `LC-010`, `VD-63`, `VD-055`. A coluna `properties.code` é `text` sem
 * constraint (0001), então o banco não ajuda: o limite é daqui. Letras,
 * dígitos e hífen, até 32 caracteres, cobre tudo isso com folga para código
 * legado.
 *
 * Serve para barrar antes de cache e banco: o endpoint de imóvel encerrado
 * guarda até o `null`, e sem esta checagem milhares de códigos aleatórios
 * viravam uma query e uma entrada de cache cada. Validar o formato, e não só
 * o tamanho, também mantém `%`, `_`, `/` e espaço fora da chave de cache.
 */
const CODIGO_IMOVEL = /^[A-Za-z0-9][A-Za-z0-9-]{0,31}$/

export function codigoImovelValido(code: string): boolean {
  return CODIGO_IMOVEL.test(code)
}
