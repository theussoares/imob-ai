/**
 * Modelos do painel de gestão. Fonte única: telas, mocks e (depois) servidor
 * importam daqui. Nomes de domínio em português, como no protótipo.
 */

import type { CicloVistoria } from './vistoria-estados'

/**
 * `vistoriador` (spec 2026-12-02) só preenche as vistorias atribuídas a ele: não tem corretor nem
 * processos, e todas as chaves antigas da matriz ficam travadas em `nao` para ele (`valorFixo`).
 */
export type Perfil = 'corretor' | 'recepcao' | 'juridico' | 'dono' | 'vistoriador'

export type PermValor = 'sim' | 'proprio' | 'nao'

export type PermChave =
  | 'verTodos'
  | 'criar'
  | 'editar'
  | 'enviarDocs'
  | 'conferir'
  | 'apagarDocs'
  | 'juridico'
  | 'arquivar'
  | 'valores'
  | 'cobrancasAluguel'
  | 'financeiroLivre'
  | 'consulta'
  | 'auditoria'
  | 'convidar'
  | 'admin'
  | 'vistorias'
  | 'publicarVistoria'
  | 'site'

export type MatrizPermissoes = Record<PermChave, Record<Perfil, PermValor>>

export interface Sessao {
  perfil: Perfil
  nome: string
  /** id do corretor quando o perfil é `corretor`; é o que filtra "só os meus". */
  corretorId: string | null
}

/**
 * Análise do financeiro de um contrato (venda ou locação). Quem abre sem a permissão `valores` preenche o
 * financeiro livremente, mas ele só vale depois de passar por quem tem `valores`. Ausente = sem análise (legado,
 * ou aberto por quem já tem `valores`): não bloqueia nada.
 */
export type StatusAnaliseFin = 'rascunho' | 'em-analise' | 'aprovado' | 'devolvido'

export interface AnaliseFinanceira {
  status: StatusAnaliseFin
  enviadoPor?: string
  /** dd/mm/aaaa hh:mm, como o histórico. */
  enviadoEm?: string
  decididoPor?: string
  decididoEm?: string
  /** Motivo da devolução; só em `devolvido`. */
  motivo?: string
}

export interface Pessoa {
  nome: string
  cpf: string
  telefone?: string
  email?: string
}

export type GanhoCapital = 'Isento' | 'Há ganho de capital' | 'Ainda não analisado'

export type FormaPagamento = 'À vista' | 'Financiamento' | 'Misto'

export interface FontesPagamento {
  forma: FormaPagamento
  financiado: number
  /** FGTS e recurso próprio são opcionais (0 = não usa): juntos formam a entrada. */
  fgts: number
  proprios: number
  /** Valor de avaliação do imóvel (checklist da Olmi). */
  avaliacao?: number
  /** Ganho de capital do vendedor (imposto a recolher por ele). Ausente = ainda não analisado. */
  ganho?: GanhoCapital
  /** Bem dado na entrada (casa, carro…): descrição e valor abatido. */
  bem?: string
  valorBem?: number
}

export type ResponsavelAdiantamento = 'vendedor' | 'captador' | 'imob'

export interface Adiantamento {
  id: string
  resp: ResponsavelAdiantamento
  valor: number
  /** ISO yyyy-mm-dd */
  data: string
  quem: string
  /** «adiantamento» (durante a venda) ou «fim-contrato» (acerto na conclusão). Ausente = adiantamento. */
  momento?: 'adiantamento' | 'fim-contrato'
  /** Checkbox de pagamento: só vale como pago com comprovante anexado. */
  pago?: boolean
  /** Nome do arquivo do comprovante. */
  comprovante?: string | null
}

/** Conferência final do checklist da Olmi: quatro caixas, responsável e data. */
export interface ConferenciaFinal {
  documentacao: boolean
  valores: boolean
  comissao: boolean
  encaminhado: boolean
  responsavel: string
  /** ISO yyyy-mm-dd */
  data: string
}

export interface EventoHistorico {
  acao: string
  quem: string
  /** dd/mm/aaaa hh:mm — texto de exibição, como no protótipo. */
  quando: string
}

export interface Processo {
  id: string
  tipo: 'venda'
  vendedor: Pessoa
  comprador: Pessoa
  imovel: string
  /** Imóvel do cadastro (`properties.id`). Ausente nas vendas antigas, que tinham o imóvel em texto livre. */
  imovelId?: string
  corretorId: string
  captadorId: string
  status: StatusVenda
  updated: string
  valor: number
  /** % de comissão sobre o valor */
  pct: number
  fin: FontesPagamento
  /** etapa em que o processo está, 1..8 */
  etapa: number
  /** uma posição por etapa; true = concluída */
  concluidas: boolean[]
  adiantamentos: Adiantamento[]
  hist: EventoHistorico[]
  /** Observações do jurídico, da etapa 7. */
  obs: string
  /**
   * Observações do contrato: o que foi combinado entre as partes («metade no dia 10, o resto na
   * escritura»). Separado de `obs` porque aquele é do jurídico, só na etapa 7; este vale o processo
   * todo e aparece na lista. Opcional porque os processos gravados antes dele não o têm.
   */
  anotacoes?: string
  /** contrato PDF anexado (some do aviso «contratos sem PDF») */
  pdf: boolean
  /** Matrícula-mãe: exige projeto/prancha do imóvel (anotação da reunião). */
  matriculaMae?: boolean
  /** Valor venal do imóvel (IPTU), preenchido na etapa 4. */
  valorVenal?: number
  conferenciaFinal?: ConferenciaFinal
  /** Contrato preliminar (opcional): existe ou não e o nome do PDF anexado. */
  preliminar?: { existe: boolean; arquivo: string | null }
  analiseFin?: AnaliseFinanceira
  arquivado: boolean
}

export type StatusVenda =
  | 'Em negociação'
  | 'Proposta realizada'
  | 'Proposta aprovada'
  | 'Aguardando documentação'
  | 'Documentação completa'
  | 'Em análise de financiamento'
  | 'Financiamento aprovado'
  | 'Contrato em elaboração'
  | 'Aguardando assinatura'
  | 'Contrato assinado'
  | 'Aguardando registro'
  | 'Venda concluída'
  | 'Venda cancelada'

export type TomStatus = 'neutral' | 'blue' | 'amber' | 'green' | 'purple' | 'red'

export type CategoriaDocumento = 'pessoas' | 'imoveis' | 'venda' | 'locacao' | 'vistoria' | 'financeiro'

export type EstadoDocumento = 'pendente' | 'enviado' | 'conferido'

export interface Documento {
  id: string
  nome: string
  categoria: CategoriaDocumento
  processoId: string
  estado: EstadoDocumento
  /** bytes */
  tamanho: number
  versoes: number
  enviadoPor: string
  /**
   * Chave do item de checklist que este arquivo atende (ver `requisitos.ts`).
   * Ausente = documento avulso, enviado pela tela de documentos.
   */
  requisito?: string
  /**
   * A Área do Cliente mostra o arquivo? Só vale para locação (ver `visivelPorPadrao`). Opcional porque
   * documento de venda e dado antigo do localStorage não têm a chave: ausente é o mesmo que oculto.
   */
  visivelCliente?: boolean
  /** preenchido quando foi para a lixeira */
  apagado: { quem: string; quando: string } | null
}

export interface Corretor {
  id: string
  nome: string
}

export interface UsuarioGestao {
  nome: string
  mail: string
  perfil: Perfil
}

// ---- Locação ---------------------------------------------------------------
// Tipo próprio, e não `Processo` com `tipo`: `Processo` está acoplado a comissão e
// fontes de pagamento da venda; misturar quebraria o fluxo que o cliente já aprovou.

export type StatusLocacao =
  | 'Em abertura'
  | 'Aguardando documentação'
  | 'Aguardando garantia'
  | 'Aguardando vistoria de entrada'
  | 'Contrato e aluguel'
  | 'Ativa'
  | 'Encerrada'

export type TipoGarantia = 'Caução' | 'Seguro-fiança' | 'Fiador' | 'Título de capitalização' | 'Outra'

export interface GarantiaLocacao {
  tipo: TipoGarantia
  detalhe: string
  /** Só quando `tipo` é `Fiador`; qualquer outro tipo descarta a lista ao salvar. */
  fiadores?: Pessoa[]
}

export interface Vistoria {
  /** ISO yyyy-mm-dd */
  data: string
  responsavel: string
  /** nomes dos arquivos de foto */
  fotos: string[]
  observacao: string
}

// ---- Vistorias (módulo, spec 2026-12-02) ------------------------------------
// `Vistoria` acima é o legado da etapa 6 (só nomes de foto, no jsonb da locação). O módulo tem tabela
// própria: o vistoriador grava sem tocar a linha da locação, que guarda valores e dados das partes.

export type TipoVistoria = 'entrada' | 'saida'

export type EstadoVistoria =
  | 'rascunho'
  | 'em_revisao'
  | 'devolvida'
  | 'publicada'
  | 'aceita'
  | 'contestada'
  | 'aprovada_por_decurso'
  | 'substituida'

/** Campo que um item do laudo usa. Cada item diz os seus: luminária não tem material, medidor só tem leitura. */
export type CampoItem = 'material' | 'pintura' | 'cor' | 'estado' | 'leitura' | 'quantidade'

export interface ItemVistoria {
  /** Gerado no aparelho e estável: mídia, contestação e comparação de saída apontam para ele. */
  id: string
  nome: string
  campos: CampoItem[]
  /** Só na saída: o item da entrada de onde este veio, para a comparação lado a lado. */
  refEntradaId?: string
  material?: string
  pintura?: string
  cor?: string
  estado?: string
  leitura?: number
  quantidade?: number
  observacao: string
}

export interface AmbienteVistoria {
  id: string
  nome: string
  itens: ItemVistoria[]
}

/** Ordem = posição no array; a numeração «1.1» deriva dela e nunca é guardada. */
export interface LaudoVistoria {
  ambientes: AmbienteVistoria[]
}

/** Campo que um adendo pode corrigir num item. */
export type CampoCorrigivel = 'material' | 'pintura' | 'cor' | 'estado' | 'leitura' | 'quantidade' | 'observacao'

export interface CorrecaoItem {
  itemId: string
  campos: Partial<Pick<ItemVistoria, CampoCorrigivel>>
  justificativa: string
}

/**
 * Correção publicada sobre um laudo travado. Fica à parte (coluna `adendos`), nunca sobre o laudo: o
 * original intacto mostra o que foi corrigido e por quê, e o vigente é original + adendos em ordem.
 */
export interface AdendoVistoria {
  id: string
  /** Sequencial a partir de 1; é a ordem de aplicação e o «adendo 1» do PDF. */
  numero: number
  publicadoEm: string
  correcoes: CorrecaoItem[]
}

/**
 * Vistoria como o servidor a guarda (`gestao_vistorias`, 0067). O ciclo (estado, vistoriador, prazos) é o de
 * `vistoria-estados`, e não uma cópia: as transições recebem e devolvem exatamente estes campos.
 */
export type VistoriaModulo = CicloVistoria & {
  id: string
  locacaoId: string
  tipo: TipoVistoria
  /** Vistoria contestada que esta substitui. */
  origemId: string | null
  /** Só na saída: a entrada com que ela é comparada. */
  entradaId: string | null
  laudo: LaudoVistoria
  adendos: AdendoVistoria[]
  criadaEm: string
}

/** Quem subiu o arquivo: membro do painel ou inquilino pela Área do Cliente. Sempre um dos dois (check da 0067). */
export type RemetenteMidia = { tipo: 'membro'; id: string } | { tipo: 'portal_user'; id: string }

export interface MidiaVistoria {
  /** Gerado no aparelho: o reenvio da fila offline cai na mesma linha. */
  id: string
  /** Nulo só para mídia de problema relatado, que é da locação e não de uma vistoria. */
  vistoriaId: string | null
  locacaoId: string
  alvoTipo: 'item' | 'adendo' | 'contestacao' | 'ocorrencia'
  alvoId: string
  tipo: 'foto' | 'video'
  storagePath: string
  mime: string
  tamanho: number
  /** Preenchido na confirmação, quando o servidor abre o objeto: prova que o arquivo do PDF é o guardado. */
  sha256: string | null
  /** Relógio do aparelho (o que o laudo mostra); `recebidaEm` é o do servidor, a contraprova. */
  capturadaEm: string | null
  recebidaEm: string | null
  enviadoPor: RemetenteMidia
  confirmada: boolean
}

export type AtorEvento =
  | { tipo: 'membro'; id: string; nome: string }
  | { tipo: 'portal_user'; id: string; nome: string }
  | { tipo: 'sistema'; id: null; nome: string }

export interface EventoVistoria {
  id: string
  /** Nulo nos eventos de problema relatado, que são da locação. */
  vistoriaId: string | null
  locacaoId: string
  tipo: string
  ator: AtorEvento
  dados: Record<string, unknown>
  criadoEm: string
}

export interface OcorrenciaVistoria {
  id: string
  locacaoId: string
  texto: string
  portalUserId: string
  criadaEm: string
  vistoPor: string | null
  vistoEm: string | null
}

export interface ContratoLocacao {
  valor: number
  /** 1..28: dia 29 a 31 não existe em todo mês. */
  diaVencimento: number
  /** ISO yyyy-mm-dd */
  inicio: string
  fim: string
  reajuste: 'IGP-M' | 'IPCA' | 'Outro'
  /** taxa da imobiliária sobre o aluguel, 0..100 */
  taxaPct: number
}

export type FormaPagamentoCobranca = 'PIX' | 'Dinheiro' | 'Transferência' | 'Boleto' | 'Outro'

/** Um recebimento da cobrança. Só cresce (nunca editado nem apagado): o histórico do dinheiro. */
export interface Pagamento {
  id: string
  valor: number
  /** ISO yyyy-mm-dd */
  data: string
  forma: FormaPagamentoCobranca
  /** Opcional: o comprovante deixou de ser obrigatório. */
  comprovante?: string | null
}

export interface Repasse {
  /** devido ao locador: aluguel menos a taxa. */
  valor: number
  /** já repassado (soma dos repasses; pode ser parcial). Ausente = 0, ou `valor` se `feito` for legado. */
  repassado?: number
  feito: boolean
  data?: string
  forma?: FormaPagamentoCobranca
  comprovante?: string | null
}

/** Boleto que o painel anexa à cobrança para o cliente baixar na Área do Cliente. */
export interface BoletoCobranca {
  documentoId: string
  nome: string
  /** só dígitos, 47 ou 48 */
  linhaDigitavel?: string
  /** rótulo `dd/mm/aaaa hh:mm`, como o `hist` */
  anexadoEm: string
  anexadoPor: string
  /**
   * Ids dos boletos que este substituiu, do mais antigo ao mais recente. O arquivo antigo não é apagado na troca
   * — a imobiliária pode precisar mostrar qual boleto o cliente tinha na mão —, então só esta lista permite ao
   * expurgo do prazo de guarda achá-lo. Fica só no painel: o recorte do portal lista os campos do boleto um a um.
   */
  anteriores?: string[]
}

/** Pedido do cliente por novo boleto, enquanto o painel não atende. */
export interface PedidoSegundaVia {
  /** rótulo `dd/mm/aaaa hh:mm`, como o `hist` */
  pedidoEm: string
  pedidoPor: string
}

export type EstadoComprovanteCliente = 'pendente' | 'aceito' | 'recusado'

/** Comprovante que o cliente enviou pela Área do Cliente; só vira pagamento quando a imobiliária aceita. */
export interface ComprovanteCliente {
  id: string
  documentoId: string
  nome: string
  /** o que o cliente diz ter pago; o valor lançado é o que quem aceita confirma */
  valor: number
  /** ISO yyyy-mm-dd */
  data: string
  enviadoEm: string
  enviadoPor: string
  estado: EstadoComprovanteCliente
  /** motivo da recusa */
  motivo?: string
  decididoPor?: string
  decididoEm?: string
}

export interface Cobranca {
  id: string
  /** mês de ocupação, AAAA-MM */
  competencia: string
  valor: number
  /** ISO yyyy-mm-dd */
  vencimento: string
  /** Quitada: marcador que avisos e recortes já usavam. `comprovante` pode ser vazio (opcional). */
  pago?: { data: string; comprovante: string }
  /** Recebimentos, inclusive parciais (a cobrança só vira `pago` quando a soma cobre o valor atualizado). */
  pagamentos?: Pagamento[]
  repasse?: Repasse
  boleto?: BoletoCobranca
  segundaVia?: PedidoSegundaVia
  comprovantesCliente?: ComprovanteCliente[]
}

export interface VistoriaPublicada {
  vistoriaId: string
  /** ISO com hora: o momento da publicação, que abre o ciclo de ciência do inquilino. */
  publicadaEm: string
}

export interface Locacao {
  id: string
  tipo: 'locacao'
  locador: Pessoa
  locatario: Pessoa
  imovelId: string
  imovel: string
  corretorId: string
  status: StatusLocacao
  updated: string
  /** etapa em que a locação está, 1..8 */
  etapa: number
  concluidas: boolean[]
  garantia?: GarantiaLocacao
  vistoriaEntrada?: Vistoria
  vistoriaSaida?: Vistoria
  /**
   * Vistoria do módulo (`gestao_vistorias`) publicada para esta locação. Só a referência: o laudo mora na
   * tabela própria, e a locação guarda o bastante para a etapa 6 e o encerramento valerem sem ler outra tabela.
   * Convive com `vistoriaEntrada`/`vistoriaSaida` (o registro antigo) enquanto houver locação feita por ele.
   */
  vistoriaEntradaPublicada?: VistoriaPublicada
  vistoriaSaidaPublicada?: VistoriaPublicada
  contrato?: ContratoLocacao
  cobrancas: Cobranca[]
  hist: EventoHistorico[]
  obs: string
  /** Análise dos dados financeiros do contrato (valor do aluguel e taxa). Cobranças e repasses ficam só com `valores`. */
  analiseFin?: AnaliseFinanceira
  /**
   * Etapas (1..8) que não se aplicam a esta locação: o contrato já corria antes do sistema
   * e elas nunca vão acontecer aqui. Dispensada conta como concluída para o avanço, mas a
   * tela a mostra como dispensada, não como feita.
   */
  dispensadas?: number[]
  /** ISO yyyy-mm-dd: dia em que a locação foi encerrada, no fuso do painel. */
  encerradaEm?: string
  /** ISO yyyy-mm-dd: dia em que os dados pessoais foram expurgados após o prazo de guarda. */
  expurgadaEm?: string
  /**
   * Documentos (boleto, comprovante do cliente) que o expurgo já tirou da locação e ainda vai apagar. Existe
   * só entre a primeira gravação do expurgo e a última: presente = dados do cliente já tirados, limpeza dos
   * arquivos em curso. Guarda os ids porque, depois da primeira gravação, a locação já não aponta para eles —
   * sem esta lista, uma limpeza que falhasse no meio não teria como ser retomada.
   */
  expurgoDocumentos?: string[]
  /**
   * Guarda suspensa: há processo, notificação ou outra disputa em que a vistoria, os documentos ou o histórico
   * desta locação são prova. Enquanto presente, o expurgo de 5 anos não toca nesta locação (nem o cron, nem o
   * trigger dos eventos, que lê a coluna-espelho `guarda_suspensa_em`). `desde` é o dia no fuso do painel.
   */
  guardaSuspensa?: GuardaSuspensa
  arquivado: boolean
}

export interface GuardaSuspensa {
  desde: string
  /** Por que a prova precisa ficar: tipo e número do processo, nunca nome de pessoa. */
  motivo: string
  por: string
}

// ---- Acesso e auditoria no servidor (backend F1) ------------------------------

export type StatusMembro = 'ativo' | 'pendente' | 'expirado'

/** Linha da tela «Usuários e permissões». `voce` é preenchido por quem lista. */
export interface MembroGestaoLista {
  id: string
  nome: string
  email: string
  perfil: Perfil
  /** Corretor cadastrado (`brokers.id`) quando o perfil é `corretor`. */
  brokerId: string | null
  status: StatusMembro
  convidadoPor: string
  /** ISO; só para convite ainda não aceito. */
  conviteExpiraEm: string | null
  criadoEm: string
  voce?: boolean
}

export type AlvoEvento = 'venda' | 'locacao' | 'documento' | 'imovel' | 'membro' | 'config' | 'consulta'

/** Registro de `gestao_eventos`: só cresce, autor e hora dados pelo servidor. */
export interface EventoGestao {
  id: string
  atorUserId: string
  atorNome: string
  acao: string
  alvoTipo: AlvoEvento
  alvoId: string
  /** ISO */
  quando: string
}
