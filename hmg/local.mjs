/**
 * A trava que impede teste de gravar em produção.
 *
 * Até 29/12/2026 o E2E criava e apagava imobiliária no banco dos clientes, e a
 * única proteção era um comentário pedindo cuidado. Com agents rodando a suíte
 * sozinhos, instrução em texto não basta: aqui a URL errada derruba a execução
 * antes da primeira conexão.
 *
 * Lista fechada de hosts, e não "qualquer coisa que não seja supabase.co":
 * produção pode ganhar domínio próprio, e uma lista de proibidos deixaria passar.
 */
const LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]'])

export function exigirLocal(url) {
  let host = ''
  try {
    host = new URL(url ?? '').hostname
  } catch {
    // cai no erro abaixo, com a mesma saída
  }
  if (!LOCAIS.has(host)) {
    throw new Error(
      `Recusado: SUPABASE_URL aponta para "${host || 'nada'}", e isto só roda na homologação local. ` +
        'Rode `pnpm hmg subir` e confira se o terminal não exporta SUPABASE_URL de produção.',
    )
  }
  return url
}
