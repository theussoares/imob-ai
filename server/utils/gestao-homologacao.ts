import { exigirLocal } from '~~/hmg/local.mjs'

/**
 * O login do /gestao pode pular o código por e-mail? Só na homologação em Docker.
 *
 * Lá o envio de e-mail fica desligado, e sem isto ninguém passa da tela do código.
 * Desligar o 2º fator é abrir o painel com senha apenas, então são três
 * condições, e cada uma sozinha já barra a produção:
 *  1. servidor de desenvolvimento: `import.meta.dev` vira `false` no build, então
 *     nem produção nem preview da Vercel têm como ligar, com a variável que for;
 *  2. a variável, que só o `.env.hmg` traz;
 *  3. banco local: quem copiar a variável para o `.env` comum, que aponta para o
 *     banco dos clientes, continua tendo de digitar o código.
 *
 * Descartado: código fixo ("000000"). Seria um segredo público aceito pelo mesmo
 * caminho que confere os códigos de verdade.
 */
export function podeDispensarSegundoFator(o: { dev: boolean; variavel: string | undefined; supabaseUrl: string | undefined }): boolean {
  if (!o.dev || o.variavel !== 'true') return false
  try {
    exigirLocal(o.supabaseUrl)
    return true
  } catch {
    return false
  }
}
