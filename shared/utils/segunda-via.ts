import { onlyDigits } from './phone'

/**
 * Pedido de segunda via de boleto pelo WhatsApp da imobiliária.
 *
 * É função pura, no `shared/`, porque o link é montado no aparelho do cliente e a mensagem sai de lá
 * direto para o histórico do WhatsApp: o servidor não envia nada a terceiro (ver a seção de WhatsApp da
 * política de privacidade). Alternativa descartada: o servidor montar o texto e devolver pronto. Funcionaria,
 * mas o clique precisa abrir a janela de forma síncrona (o navegador bloqueia janela aberta depois de uma
 * resposta de rede), então o link teria que estar na tela antes do clique de qualquer jeito.
 *
 * `DadosSegundaVia` não tem campo de documento, telefone nem e-mail de propósito: a mensagem fica no
 * WhatsApp das duas pontas e só leva o que a imobiliária precisa para achar a cobrança.
 */
export interface DadosSegundaVia {
  nome: string
  imovel: string
  /** Código da locação no gestão, `L-AAAA-NNNN`. */
  codigo: string
  /** Mês de ocupação, `AAAA-MM`, como vem da cobrança. */
  competencia: string
  /** Vencimento original, ISO `AAAA-MM-DD`. */
  vencimento: string
  /** Valor com multa e juros calculados até hoje. */
  valorAtualizado: number
}

function mesAno(competencia: string): string {
  const [ano, mes] = competencia.split('-')
  return `${mes}/${ano}`
}

function dataBr(iso: string): string {
  const [ano, mes, dia] = iso.slice(0, 10).split('-')
  return `${dia}/${mes}/${ano}`
}

// Montado à mão, e não por `style: 'currency'`: o Intl separa o `R$` do número com espaço sem quebra
// (U+00A0), que o WhatsApp mostra igual mas quem copia a mensagem leva junto.
function reais(valor: number): string {
  return `R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function mensagemSegundaVia(d: DadosSegundaVia): string {
  // Sem nome (a leitura do cadastro falhou), a frase só perde o «Sou Fulano,»: cair no e-mail poria dado
  // pessoal no WhatsApp, e travar o pedido por causa do nome seria pior que mandá-lo sem.
  const quem = d.nome.trim() ? `Sou ${d.nome.trim()}, inquilino(a)` : 'Sou inquilino(a)'
  return (
    `Olá! ${quem} do imóvel ${d.imovel} (locação ${d.codigo}). ` +
    `Peço a segunda via do boleto de ${mesAno(d.competencia)}, vencido em ${dataBr(d.vencimento)}. ` +
    `Valor atualizado hoje: ${reais(d.valorAtualizado)}. Obrigado(a)!`
  )
}

/** `null` quando a imobiliária não cadastrou WhatsApp: a tela mostra o e-mail dela no lugar. */
export function linkSegundaVia(whatsapp: string | null, d: DadosSegundaVia): string | null {
  let numero = onlyDigits(whatsapp)
  if (!numero) return null
  // O cadastro da imobiliária às vezes guarda o número sem DDI (10 ou 11 dígitos); o wa.me exige o DDI.
  if (numero.length === 10 || numero.length === 11) numero = `55${numero}`
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagemSegundaVia(d))}`
}
