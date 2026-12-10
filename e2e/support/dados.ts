// Import RELATIVO e só de TIPO, não `~~/...` nem valor.
//
// O alias `~~` é do Nuxt e existe no `vitest.config.ts`; o Playwright roda fora
// dos dois e não resolveria. Importar VALOR do domínio do gestão também não serve:
// `acoes-locacao.ts` puxa `requisitos.ts`, que usa o alias. Tipo some na
// compilação, e é o que garante que a locação semeada abaixo continua sendo uma
// `Locacao` quando o domínio mudar.
import type { Cobranca, Locacao, Pessoa } from '../../layers/gestao/domain/types'

export type ChaveDoc = 'contrato' | 'vistoria' | 'garantia' | 'boleto' | 'outraLocacao'

/**
 * Os documentos do gestão que o ambiente semeia, e quem deve enxergá-los.
 *
 * No portal novo a regra não é mais por papel e por documento (a audiência da
 * 0028): é a chave «visível ao cliente», e todos os papéis vinculados à locação
 * veem os visíveis (spec 2026-11-25), com uma exceção: o laudo de vistoria não
 * vai ao fiador (`documentoServeAoPapel`). O que separa os papéis é o FINANCEIRO,
 * que nunca aparece em Documentos e só sai pela cobrança, para o inquilino.
 *
 * - `garantia` existe para provar que «não visível» some para todo mundo — é o
 *   documento pessoal do fiador, o caso que motivou a chave.
 * - `outraLocacao` é visível, mas de outra locação do mesmo tenant: o download
 *   cruzado tem de dar 404 mesmo com a chave ligada.
 */
export const DOCUMENTOS: Record<
  ChaveDoc,
  { nome: string; categoria: 'locacao' | 'vistoria' | 'financeiro'; visivel: boolean; locacao: 'A' | 'B' }
> = {
  contrato: { nome: 'Contrato de locação assinado.pdf', categoria: 'locacao', visivel: true, locacao: 'A' },
  vistoria: { nome: 'Vistoria de entrada.pdf', categoria: 'vistoria', visivel: true, locacao: 'A' },
  garantia: { nome: 'Documentos do fiador.pdf', categoria: 'locacao', visivel: false, locacao: 'A' },
  boleto: { nome: 'Boleto de outubro.pdf', categoria: 'financeiro', visivel: false, locacao: 'A' },
  outraLocacao: { nome: 'Contrato de outra locação.pdf', categoria: 'locacao', visivel: true, locacao: 'B' },
}

/** O que a tela Documentos mostra a QUALQUER papel da locação A. Derivado da tabela acima, não digitado. */
export const VISIVEIS_NA_LOCACAO_A = (Object.keys(DOCUMENTOS) as ChaveDoc[]).filter(
  (k) => DOCUMENTOS[k].locacao === 'A' && DOCUMENTOS[k].visivel && DOCUMENTOS[k].categoria !== 'financeiro',
)

/**
 * O mesmo recorte para um papel: o laudo de vistoria sai do fiador, como a política promete. Escrito aqui à mão,
 * e não importado de `documentoServeAoPapel`: além de o Playwright não resolver o alias (ver o topo), o e2e
 * serve de segunda opinião. Importar a regra faria o teste concordar com qualquer mudança dela.
 */
export const visiveisNaLocacaoA = (papel: 'inquilino' | 'proprietario' | 'fiador'): ChaveDoc[] =>
  VISIVEIS_NA_LOCACAO_A.filter((k) => !(papel === 'fiador' && DOCUMENTOS[k].categoria === 'vistoria'))

export const LOCACAO_A = 'L-2026-9001'
export const LOCACAO_B = 'L-2026-9002'
/**
 * No formato `cb-AAAA-MM` que o domínio usa e que `portal-arquivos.ts` confere ANTES do vínculo. Um id fora
 * do formato dá 404 na regex — o teste do fiador passaria pelo motivo errado, e o do inquilino cairia.
 */
export const COBRANCA_ATRASADA = 'cb-2026-02'
export const COBRANCA_PAGA = 'cb-2026-01'
/** Rótulo de tela do imóvel da A, usado para achar a locação no seletor e nos títulos. */
export const IMOVEL_A = 'Apartamento E2E · Rua de Teste, 1'

/**
 * Locação A, ativa, com uma cobrança paga e repassada e outra vencida com boleto.
 * É o mínimo para cada papel ter o que mostrar e o que esconder: o inquilino vê o
 * boleto e o valor atualizado, o proprietário vê o repasse e a taxa, o fiador só
 * «em atraso» e quanto.
 *
 * Datas fixas no passado, e não relativas a hoje: a cobrança atrasada precisa
 * continuar atrasada em qualquer dia em que a suíte rodar, e a paga, paga.
 */
export function locacaoA(pessoas: { locador: Pessoa; locatario: Pessoa; fiador: Pessoa }, boletoDocId: string): Locacao {
  const paga: Cobranca = {
    id: COBRANCA_PAGA,
    competencia: '2026-01',
    valor: 2000,
    vencimento: '2026-01-10',
    pago: { data: '2026-01-09', comprovante: '' },
    pagamentos: [{ id: 'pg-e2e-1', valor: 2000, data: '2026-01-09', forma: 'PIX' }],
    repasse: { valor: 1800, repassado: 1800, feito: true, data: '2026-01-15', forma: 'PIX' },
  }
  const atrasada: Cobranca = {
    id: COBRANCA_ATRASADA,
    competencia: '2026-02',
    valor: 2000,
    vencimento: '2026-02-10',
    boleto: { documentoId: boletoDocId, nome: DOCUMENTOS.boleto.nome, anexadoEm: '01/02/2026 09:00', anexadoPor: 'E2E' },
  }
  return {
    id: LOCACAO_A,
    tipo: 'locacao',
    locador: pessoas.locador,
    locatario: pessoas.locatario,
    imovelId: 'e2e-imovel',
    imovel: IMOVEL_A,
    corretorId: '',
    status: 'Ativa',
    updated: '01/01/2026 09:00',
    etapa: 8,
    concluidas: [true, true, true, true, true, true, true, false],
    dispensadas: [2, 3, 4, 5, 6],
    garantia: { tipo: 'Fiador', detalhe: '', fiadores: [pessoas.fiador] },
    contrato: { valor: 2000, diaVencimento: 10, inicio: '2026-01-01', fim: '2028-12-31', reajuste: 'IGP-M', taxaPct: 10 },
    cobrancas: [paga, atrasada],
    hist: [{ acao: 'Cadastrou contrato já vigente', quem: 'E2E', quando: '01/01/2026 09:00' }],
    obs: '',
    arquivado: false,
  }
}

/** Locação B, de outra pessoa, no MESMO tenant: só existe para o download cruzado ter alvo. */
export function locacaoB(): Locacao {
  const p = (nome: string): Pessoa => ({ nome, cpf: '' })
  return {
    id: LOCACAO_B,
    tipo: 'locacao',
    locador: p('Locador B'),
    locatario: p('Locatário B'),
    imovelId: 'e2e-imovel-b',
    imovel: 'Casa E2E · Rua de Teste, 2',
    corretorId: '',
    status: 'Ativa',
    updated: '01/01/2026 09:00',
    etapa: 8,
    concluidas: [true, true, true, true, true, true, true, false],
    dispensadas: [2, 3, 4, 5, 6],
    contrato: { valor: 1500, diaVencimento: 5, inicio: '2026-01-01', fim: '2028-12-31', reajuste: 'IGP-M', taxaPct: 10 },
    cobrancas: [],
    hist: [],
    obs: '',
    arquivado: false,
  }
}
