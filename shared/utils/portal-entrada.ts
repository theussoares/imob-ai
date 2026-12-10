import { destinoDepoisDoLogin } from './portal-vistoria'

/**
 * O que a Área do Cliente oferece, na frase curta das telas de entrada. Só o que o portal entrega a TODO cliente
 * de TODA imobiliária: o boleto entra como documento (existe sem a cobrança integrada), e «pagar com Pix» só vale
 * onde a flag `cobranca` está ligada, coisa que a tela de entrada não sabe antes do login. Mora aqui, e não no `PortalAuthShell`,
 * porque definir senha no celular mostra a mesma lista: duas cópias divergiriam na primeira edição de texto.
 */
export const RECURSOS_DO_PORTAL = [
  { icone: 'contract', t: 'Seus contratos', d: 'Situação, início, término, aluguel e vencimento' },
  { icone: 'notes', t: '2ª via de boleto', d: 'Baixe os boletos que a imobiliária publicou' },
  { icone: 'check', t: 'Vistorias e recibos', d: 'Contrato assinado, vistoria e comprovantes' },
  { icone: 'calendar', t: 'Extrato de repasse', d: 'Para o proprietário acompanhar o mês' },
] as const

/**
 * Intervalo mínimo entre dois e-mails de redefinição para a mesma conta. O endpoint
 * (`server/api/portal/recuperar-senha.post.ts`) importa ESTA constante, e não tem número próprio: dentro do
 * intervalo ele responde `{ ok: true }` em silêncio (nunca 429, para não revelar quem é cliente). Se os dois
 * divergissem, o botão reabriria antes da hora e a tela diria «Pedimos outro link» sobre um e-mail que o
 * servidor ignorou: confirmação falsa, sem nenhum erro para denunciá-la.
 */
export const ESPERA_NOVO_LINK_MS = 5 * 60 * 1000

/**
 * Formato mínimo de e-mail que o endpoint de recuperação aceita. A tela usa a mesma regra para recusar antes de
 * enviar: com duas cópias, um e-mail que só o servidor recusasse ganharia «Confira seu e-mail» sem e-mail nenhum,
 * porque ele ignora em silêncio o que não passa (resposta única, para não revelar quem é cliente).
 */
export const FORMATO_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** Contagem regressiva `m:ss`, arredondada para cima (nunca mostra `0:00` com tempo ainda a correr); `null` ao fim. */
export function relogioDaEspera(ms: number): string | null {
  if (!(ms > 0)) return null
  const total = Math.ceil(ms / 1000)
  const min = Math.floor(total / 60)
  const seg = total % 60
  return `${min}:${String(seg).padStart(2, '0')}`
}

/**
 * Login para onde a sessão vencida manda. Leva o caminho atual em `volta` para a pessoa não perder o lugar, mas
 * só quando `destinoDepoisDoLogin` o aceita: o mesmo filtro do login, para o que sai daqui não ser recusado lá.
 */
export function loginDaSessaoExpirada(caminhoAtual: string): string {
  const base = '/area-cliente/login?erro=sessao'
  // `destinoDepoisDoLogin` devolve a Início quando recusa; igual ao próprio caminho só se ele já era válido.
  if (destinoDepoisDoLogin(caminhoAtual) !== caminhoAtual) return base
  return `${base}&volta=${encodeURIComponent(caminhoAtual)}`
}

/**
 * Nome da tela para a frase «Você volta para …» do login. Escrito aqui, e não importado de
 * `portal-navegacao.ts`: lá os rótulos levam hífen suave (`­`) para quebrar dentro da aba estreita, o que
 * numa frase corrida apareceria como hífen solto. Os dois lugares precisam andar juntos.
 */
export function rotuloDaVolta(volta: unknown): string | null {
  if (typeof volta !== 'string') return null
  if (destinoDepoisDoLogin(volta) !== volta) return null

  const [caminho = '', query = ''] = volta.split('?')
  if (caminho === '/area-cliente') return 'Início'
  if (caminho === '/area-cliente/financeiro') {
    return new URLSearchParams(query).get('p') === 'fiador' ? 'Situação' : 'Financeiro'
  }
  if (caminho === '/area-cliente/documentos') return 'Documentos'
  if (caminho === '/area-cliente/imovel') return 'Meu imóvel'
  if (caminho === '/area-cliente/vistorias/problemas') return 'Problemas no imóvel'
  if (caminho === '/area-cliente/vistorias' || /^\/area-cliente\/vistorias\/[^/]+(\/laudo)?$/.test(caminho)) return 'Vistorias'
  if (caminho === '/area-cliente/solicitacoes') return 'Solicitações'
  if (caminho === '/area-cliente/ajuda') return 'Ajuda'
  return null
}
