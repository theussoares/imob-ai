/**
 * `2027-03-08` → `08/03/2027`. Existe porque `dataBR` (app/utils/portal-format.ts) não pode ser importada
 * por `shared/`, que nunca depende de `app/`; a saída é a mesma. Mover o `dataBR` para cá obrigaria a
 * rever todos os imports da UI por um ganho de uma função de três linhas. Nome diferente de propósito:
 * `shared/utils` é auto-importado e dois `dataBR` colidiriam no Nuxt.
 */
export function dataIsoParaBR(iso: string): string {
  const [ano, mes, dia] = iso.split('-')
  return `${dia}/${mes}/${ano}`
}
