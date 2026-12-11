/**
 * A marca como vai no fim do `<title>` e no `og:site_name`.
 *
 * Sintoma (auditoria de 11/12): o nome da Olmi no cadastro é "OLMI Imóveis |
 * Imobiliária em Três Lagoas", e o `titleTemplate` acrescenta o nome inteiro a
 * toda página — "Casa 3 quartos no Jardim dos Ipês · OLMI Imóveis | Imobiliária
 * em Três Lagoas", cortado pelo Google antes do que importa. O nome com slogan é
 * hábito comum de quem preenche o cadastro pensando no título da home.
 *
 * O dado da Olmi é corrigido no banco (runbook `seo-olmi.md`); isto protege o
 * próximo cliente que fizer igual. Corta no primeiro separador cercado de
 * espaços (" | ", " - ", " – ", " — "). Hífen colado ("Casa-Forte Imóveis") não
 * é separador e fica.
 */
export function marcaCurta(nome: string | null | undefined): string {
  const n = (nome ?? '').trim()
  const curto = n.split(/\s+[|–—-]\s+/)[0]?.trim()
  return curto || n
}
