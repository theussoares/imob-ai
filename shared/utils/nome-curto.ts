/**
 * Nome curto da imobiliária, para o rótulo do app de vistoria na tela de início.
 *
 * O rótulo comporta uns 12 caracteres no iPhone e no Android, e o resto vira «…». O nome cadastrado quase
 * nunca cabe, e o começo dele é justamente a parte que não distingue nada: «Imobiliária Exemplo» viraria
 * «Imobiliária…», igual ao de qualquer outra. Um vistoriador que atende duas imobiliárias instala um app
 * por domínio e precisa saber qual é qual pelo rótulo.
 *
 * Por regra, e não por um campo no cadastro: o campo seria mais uma coisa a preencher antes do app servir,
 * e a regra acerta o caso comum. Se aparecer nome que a regra estrague, o campo entra por cima dela.
 */

/** Palavras genéricas do ramo, retiradas só das pontas do nome. No meio elas fazem parte dele. */
const GENERICAS = new Set([
  'imobiliaria',
  'imobiliarias',
  'imoveis',
  'imob',
  'corretora',
  'corretor',
  'negocios',
  'imobiliarios',
  'consultoria',
  'administradora',
  'ltda',
  'me',
  'eireli',
  'sa',
  's/a',
  'de',
  'e',
  '&',
  '-',
  '·',
])

/** Mesmo limite de `SHORT_NAME_MAX` do manifest do painel. */
export const NOME_CURTO_MAX = 12

const chave = (palavra: string) =>
  palavra
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[.,]$/, '')

export function nomeCurto(nome: string | null | undefined): string | null {
  const palavras = (nome ?? '').trim().split(/\s+/).filter(Boolean)
  if (!palavras.length) return null

  let ini = 0
  let fim = palavras.length
  while (ini < fim && GENERICAS.has(chave(palavras[ini]!))) ini++
  while (fim > ini && GENERICAS.has(chave(palavras[fim - 1]!))) fim--
  // Nome feito só de palavras genéricas («Imóveis & Cia» sem o Cia): o original é melhor que nada.
  const miolo = ini < fim ? palavras.slice(ini, fim) : palavras

  // Palavras inteiras enquanto couberem; a primeira sempre entra, cortada se for maior que o limite.
  let curto = miolo[0]!.slice(0, NOME_CURTO_MAX)
  for (const p of miolo.slice(1)) {
    if (curto.length + 1 + p.length > NOME_CURTO_MAX) break
    curto += ` ${p}`
  }
  return curto
}

/**
 * Letra do ícone: a primeira do nome curto, sem acento, se for A–Z ou 0–9.
 *
 * Do nome curto, e não do nome: a primeira do nome seria o «I» de toda «Imobiliária». Fora de A–Z e 0–9
 * (letra de outro alfabeto, símbolo) não há contorno desenhado, e o ícone sai sem letra.
 */
export function letraDoIcone(nome: string | null | undefined): string | null {
  const primeira = chave(nomeCurto(nome) ?? '').toUpperCase()[0] ?? ''
  return /^[A-Z0-9]$/.test(primeira) ? primeira : null
}
