import { mesPorExtenso } from '~~/app/utils/portal-format'
import type { CobrancaInquilino, LocacaoPortal, PapelPortal } from '../models/portal-gestao'
import type { ResumoVistoriaPortal } from '../models/portal-vistoria'
import { acoesDaCobranca, separarCobrancas } from './portal-financeiro'
import { ROTULO_TIPO_VISTORIA } from './portal-vistoria'

/**
 * Início da Área do Cliente: a ordem do «O que fazer agora» e os textos de boas-vindas. Puras porque a ordem
 * é a regra que importa (o prazo da vistoria corre sozinho; o boleto espera) e a tela só a desenha.
 */

export type PendenciaInicio =
  | { tipo: 'vistoria'; vistoria: ResumoVistoriaPortal }
  | { tipo: 'cobranca'; cobranca: CobrancaInquilino }

export interface AcaoInicio {
  rotulo: 'Conferir a vistoria' | 'Ver boleto'
  rota: string
  /** Nome da pendência a que o botão se refere, para o leitor de tela não ler dois «Ver boleto» iguais. */
  regiao: string
}

export interface ResumoInicio {
  titulo: 'O que fazer agora' | 'Resumo'
  pendencias: PendenciaInicio[]
  acao: AcaoInicio | null
}

export function tituloDaPendencia(p: PendenciaInicio): string {
  return p.tipo === 'vistoria' ? ROTULO_TIPO_VISTORIA[p.vistoria.tipo] : `Aluguel de ${mesPorExtenso(p.cobranca.competencia)}`
}

/**
 * Até duas pendências, vistoria primeiro: com o prazo vencido o laudo vale como aceito, e o aluguel em atraso
 * continua a aparecer no Financeiro de qualquer jeito. Só o inquilino tem o que fazer; proprietário e fiador
 * recebem o resumo vazio, e o servidor já lhes recorta cobrança e laudo.
 *
 * A cobrança pendente é a primeira em aberto que não está em conferência: quem já mandou o comprovante não
 * tem o que fazer, e deixá-la na frente de um aluguel mais novo e atrasado esconderia o atraso e o boleto.
 * Alternativa descartada: o mais antigo em aberto, que dava «Resumo» sem ação nesse caso. Se todas estão em
 * conferência, mostra a mais antiga mesmo assim, só como informação.
 *
 * «Ver boleto» espelha `acoesDaCobranca(...).boleto` (o que o Financeiro oferece: com boleto, não paga, locação
 * não encerrada), menos o «em conferência», que já tem comprovante. Vale para `parcial` e para a vencida:
 * o domínio mantém a parcial vencida como `parcial`, e ela continua a ser paga pelo saldo. A vistoria no prazo
 * segue valendo na locação encerrada.
 */
export function resumoDoInicio(d: LocacaoPortal, vistorias: readonly ResumoVistoriaPortal[]): ResumoInicio {
  if (d.papel !== 'inquilino') return { titulo: 'Resumo', pendencias: [], acao: null }

  const pendencias: PendenciaInicio[] = []
  const vistoria = vistorias.find((v) => v.estado === 'publicada')
  if (vistoria) pendencias.push({ tipo: 'vistoria', vistoria })
  const emAberto = separarCobrancas(d.cobrancas).emAberto
  const cobranca = emAberto.find((c) => c.situacao !== 'em-conferencia') ?? emAberto[0]
  if (cobranca) pendencias.push({ tipo: 'cobranca', cobranca })

  let acao: AcaoInicio | null = null
  if (vistoria) {
    acao = { rotulo: 'Conferir a vistoria', rota: `/area-cliente/vistorias/${vistoria.id}`, regiao: ROTULO_TIPO_VISTORIA[vistoria.tipo] }
  } else if (cobranca && cobranca.situacao !== 'em-conferencia' && acoesDaCobranca(cobranca, { encerrada: d.encerrada, hoje: '' }).boleto) {
    acao = { rotulo: 'Ver boleto', rota: '/area-cliente/financeiro', regiao: tituloDaPendencia({ tipo: 'cobranca', cobranca }) }
  }
  return { titulo: acao ? 'O que fazer agora' : 'Resumo', pendencias, acao }
}

export interface LinhaBoasVindas {
  titulo: string
  texto: string
}

const DOCUMENTOS: LinhaBoasVindas = { titulo: 'Documentos', texto: 'Contrato e arquivos que a imobiliária liberou.' }

/** O que cada papel encontra aqui. «Vistorias» só com laudo publicado, e nunca para o fiador, que a política exclui do laudo. */
export function linhasBoasVindas(papel: PapelPortal, temVistorias: boolean): LinhaBoasVindas[] {
  if (papel === 'fiador') return [{ titulo: 'Situação da locação', texto: 'Se o aluguel está em dia.' }, DOCUMENTOS]
  if (papel === 'proprietario') {
    return [
      { titulo: 'Repasses', texto: 'Quanto foi repassado em cada mês.' },
      DOCUMENTOS,
      ...(temVistorias ? [{ titulo: 'Vistorias', texto: 'Os laudos do imóvel e a resposta do inquilino.' }] : []),
    ]
  }
  return [
    { titulo: 'Boletos e pagamento', texto: 'Baixe o boleto e envie o comprovante.' },
    DOCUMENTOS,
    ...(temVistorias ? [{ titulo: 'Vistorias', texto: 'Leia o laudo e responda dentro do prazo.' }] : []),
  ]
}

/** A atividade guarda a competência crua («boleto de 2026-12»); quem lê precisa do mês por extenso. */
export function acaoLegivel(acao: string): string {
  return acao.replace(/\b(\d{4})-(0[1-9]|1[0-2])\b/g, (competencia) => mesPorExtenso(competencia))
}
