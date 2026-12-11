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

/**
 * Código "prefixo + número", com o número já sem zeros à esquerda.
 *
 * Existe por causa do link `VD-63` do handoff da Olmi: o imóvel é `VD-063`, o
 * corretor digitou sem o zero e o link dava 404, quando a regra da spec de SEO
 * é que nenhum imóvel ainda no banco responda 404. Só zeros à esquerda contam
 * como a mesma coisa: hífen e prefixo têm de bater. Tratar `VD63` como `VD-063`
 * foi descartado — o hífen faz parte do código que o corretor escolheu, e
 * quanto mais folga a equivalência tem, maior a chance de mandar o visitante,
 * com 301 permanente, para um imóvel que não é o do link.
 *
 * Exige prefixo de letras: só número (`63`) casaria com o fim de qualquer
 * código do tenant e a busca de candidatos deixaria de ser estreita.
 */
const CODIGO_NUMERADO = /^([A-Za-z]+)(-?)(\d+)$/

interface CodigoNumerado {
  prefixo: string
  separador: string
  numero: string
}

function codigoNumerado(code: string): CodigoNumerado | null {
  if (!codigoImovelValido(code)) return null
  const m = CODIGO_NUMERADO.exec(code)
  if (!m) return null
  return { prefixo: m[1]!.toUpperCase(), separador: m[2]!, numero: m[3]!.replace(/^0+(?=\d)/, '') }
}

/** `VD-63` e `vd-0063` são o mesmo imóvel; `VD-63` e `VD-163` ou `VD63` não. */
export function codigosEquivalentes(a: string, b: string): boolean {
  const x = codigoNumerado(a)
  const y = codigoNumerado(b)
  return !!x && !!y && x.prefixo === y.prefixo && x.separador === y.separador && x.numero === y.numero
}

/**
 * Padrão de `ilike` que traz os candidatos a equivalente: `VD-63` vira
 * `VD-%63`. Ele casa com mais do que deve (`VD-163`, `VD-A63`), e quem chama
 * filtra com `codigosEquivalentes`. Descartado: gerar a lista exata `VD-63`,
 * `VD-063`, `VD-0063`... e mandar num `in`, que é sensível a maiúsculas e
 * deixaria `vd-063` de fora; e trazer todo `VD-%`, que é metade do catálogo.
 *
 * `null` quando o código não é prefixo + número: aí não há equivalência a
 * procurar e nenhuma query deve sair. Prefixo só de letras, hífen e dígitos
 * dispensam escapar `%`/`_`, porque nenhum deles pode aparecer aqui.
 */
export function padraoCodigoEquivalente(code: string): string | null {
  const c = codigoNumerado(code)
  return c ? `${c.prefixo}${c.separador}%${c.numero}` : null
}

/**
 * Formato de código para cadastro NOVO (ou código alterado): letras e dígitos
 * em blocos separados por um hífen, como o `/gestao` gera (`IM-0001`).
 *
 * Mais estreito que `codigoImovelValido` de propósito, e só para o que nasce
 * agora: em produção há "LC 012", "VD3315" e "V.D- 0010", que viram
 * `LC%20012` na URL. Os existentes NÃO são renomeados: o código é o
 * `ListingID` do feed dos portais (`vrsync-feed.ts`), e trocar duplicaria o
 * anúncio no ZAP/OLX. "VD3315" (sem hífen) continua aceito: o formato não
 * obriga prefixo, e um código só de dígitos também serve.
 */
const CODIGO_NOVO = /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/

export function erroCodigoNovo(code: string): string | null {
  const c = code.trim()
  if (c.length > 32) return 'Código muito longo: use até 32 caracteres.'
  if (!CODIGO_NOVO.test(c)) {
    return 'Código inválido: use letras e números, com hífen entre as partes (ex.: VD-0102). Sem espaço nem ponto.'
  }
  return null
}
