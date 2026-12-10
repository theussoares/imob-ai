import { agora, type Ator, type Estado, type Resultado } from './acoes.ts'
import { aprovarAnalise, bloqueioFinalizacao, devolverAnalise, enviarAnalise } from './analise-financeira.ts'
import { pendenciasEtapaLocacao } from './locacao-requisitos.ts'
import { locacaoFinal, statusPorEtapa, TOTAL_ETAPAS_LOCACAO } from './locacao-status.ts'
import { MSG_FINANCEIRO_FORA_DA_AREA, visivelPorPadrao } from './documentos.ts'
import { requisitoPorChave } from './requisitos.ts'
import { aplicarPagamento, totalPago, validarPagamento, type DadosPagamento } from './cobranca.ts'
import type { CategoriaDocumento, Cobranca, ContratoLocacao, Documento, GarantiaLocacao, Locacao, Pessoa, TipoVistoria, Vistoria, VistoriaPublicada } from './types'

/**
 * Transições da locação, puras como as da venda (`acoes.ts`): recebem o estado e
 * devolvem outro, e é aqui que mora a regra. A tela só liga as funções aos botões.
 * Permissão (quem vê valores, quem arquiva) é da tela/servidor, não daqui.
 */

const MSG_FINAL = 'Esta locação está encerrada e só aceita consulta.'
const MSG_NAO_ENCONTRADA = 'Locação não encontrada.'
const MSG_SAIDA_SEM_CONTRATO = 'A vistoria de saída só vale depois do contrato.'
const SO_DIGITOS = (t: string) => t.replace(/\D/g, '')
const ISO = /^\d{4}-\d{2}-\d{2}$/
const COMPETENCIA = /^\d{4}-(0[1-9]|1[0-2])$/

export type Mudanca = { ok: true; locacao: Locacao; acao: string } | { ok: false; erro: string }

function gravar(estado: Estado, id: string, novo: Locacao): Estado {
  return { ...estado, locacoes: estado.locacoes.map((l) => (l.id === id ? novo : l)) }
}

/**
 * Aplica `fn` e registra o evento. Centraliza «encerrada é só leitura» e o
 * recálculo do status, para nenhuma ação nova esquecer de um dos dois.
 */
export function alterar(estado: Estado, id: string, ator: Ator, quando: string, fn: (l: Locacao) => Mudanca): Resultado {
  const l = estado.locacoes.find((x) => x.id === id)
  if (!l) return { ok: false, erro: MSG_NAO_ENCONTRADA }
  if (locacaoFinal(l.status)) return { ok: false, erro: MSG_FINAL }
  const r = fn(l)
  if (!r.ok) return r
  const feito = r.locacao
  const novo: Locacao = {
    ...feito,
    status: locacaoFinal(feito.status) ? feito.status : statusPorEtapa(feito.etapa, feito.concluidas),
    updated: quando,
    hist: [{ acao: r.acao, quem: ator.nome, quando }, ...l.hist],
  }
  return { ok: true, estado: gravar(estado, id, novo) }
}

/** Próximo número no padrão L-AAAA-NNNN, sempre acima do maior existente. */
export function proximoIdLocacao(locacoes: Locacao[], ano = new Date().getFullYear()): string {
  const prefixo = `L-${ano}-`
  const maior = locacoes
    .filter((l) => l.id.startsWith(prefixo))
    .reduce((m, l) => Math.max(m, Number(l.id.slice(prefixo.length)) || 0), 0)
  return `${prefixo}${String(maior + 1).padStart(4, '0')}`
}

export interface NovaLocacao {
  locador: string
  locatario: string
  imovelId: string
  imovel: string
  corretorId: string
  /** Aberta por quem não tem `valores`: o contrato nasce em rascunho e passa pela análise. */
  comAnaliseFin?: boolean
}

export function abrirLocacao(estado: Estado, d: NovaLocacao, ator: Ator, quando = agora()): Resultado {
  if (!d.locador.trim()) return { ok: false, erro: 'Informe o locador.' }
  if (!d.locatario.trim()) return { ok: false, erro: 'Informe o locatário.' }
  if (!d.imovel.trim() || !d.imovelId.trim()) return { ok: false, erro: 'Informe o imóvel.' }
  const nova: Locacao = {
    id: proximoIdLocacao(estado.locacoes),
    tipo: 'locacao',
    locador: { nome: d.locador.trim(), cpf: '' },
    locatario: { nome: d.locatario.trim(), cpf: '' },
    imovelId: d.imovelId,
    imovel: d.imovel.trim(),
    corretorId: d.corretorId,
    status: 'Em abertura',
    updated: quando,
    etapa: 1,
    concluidas: Array.from({ length: TOTAL_ETAPAS_LOCACAO }, () => false),
    cobrancas: [],
    hist: [{ acao: 'Abriu a locação', quem: ator.nome, quando }],
    obs: '',
    ...(d.comAnaliseFin && { analiseFin: { status: 'rascunho' as const } }),
    arquivado: false,
  }
  return { ok: true, estado: { ...estado, locacoes: [nova, ...estado.locacoes] } }
}

/** Etapas que um contrato anterior ao sistema nunca vai cumprir aqui: da análise até o contrato assinado. */
export const ETAPAS_DISPENSADAS_VIGENTE = [2, 3, 4, 5, 6]

export interface NovaLocacaoVigente {
  locador: Pessoa
  locatario: Pessoa
  imovelId: string
  imovel: string
  corretorId: string
  contrato: ContratoLocacao
  garantia?: GarantiaLocacao
}

/**
 * Cadastra contrato que já estava em vigor antes do sistema. Nasce Ativa, na etapa 8, com 2 a 6
 * dispensadas, e sem `analiseFin`: a análise financeira é da etapa 7 e o contrato já foi assinado.
 * Alternativa descartada: abrir a locação e concluir as etapas uma a uma — exigiria documentos e
 * vistoria que o cliente não tem, e o histórico mostraria etapas cumpridas que nunca aconteceram.
 */
export function abrirLocacaoVigente(estado: Estado, d: NovaLocacaoVigente, ator: Ator, quando = agora()): Resultado {
  if (!d.imovelId.trim()) return { ok: false, erro: 'Informe o imóvel.' }
  const erro = validarAbertura(d) ?? validarContrato(d.contrato) ?? (d.garantia ? validarGarantia(d.garantia) : null)
  if (erro) return { ok: false, erro }
  const nova: Locacao = {
    id: proximoIdLocacao(estado.locacoes),
    tipo: 'locacao',
    locador: { ...d.locador, nome: d.locador.nome.trim() },
    locatario: { ...d.locatario, nome: d.locatario.nome.trim() },
    imovelId: d.imovelId,
    imovel: d.imovel.trim(),
    corretorId: d.corretorId,
    status: 'Ativa',
    updated: quando,
    etapa: TOTAL_ETAPAS_LOCACAO,
    concluidas: Array.from({ length: TOTAL_ETAPAS_LOCACAO }, (_, i) => i < TOTAL_ETAPAS_LOCACAO - 1),
    dispensadas: [...ETAPAS_DISPENSADAS_VIGENTE],
    contrato: d.contrato,
    ...(d.garantia && { garantia: garantiaNormalizada(d.garantia) }),
    cobrancas: [],
    hist: [{ acao: 'Cadastrou contrato já vigente; etapas 2 a 6 dispensadas: contrato anterior ao sistema', quem: ator.nome, quando }],
    obs: '',
    arquivado: false,
  }
  return { ok: true, estado: { ...estado, locacoes: [nova, ...estado.locacoes] } }
}

export interface DadosAberturaLocacao {
  locador: Pessoa
  locatario: Pessoa
  imovelId: string
  imovel: string
  corretorId: string
}

/** Mesmas frases para a abertura editada e para o contrato já vigente: as duas portas gravam os mesmos dados. */
function validarAbertura(d: Pick<DadosAberturaLocacao, 'locador' | 'locatario' | 'imovel'>): string | null {
  if (!d.locador.nome.trim()) return 'Informe o locador.'
  if (!d.locatario.nome.trim()) return 'Informe o locatário.'
  if (!d.imovel.trim()) return 'Informe o imóvel.'
  for (const [rot, p] of [['locador', d.locador], ['locatário', d.locatario]] as const) {
    if (p.cpf.trim() && ![11, 14].includes(SO_DIGITOS(p.cpf).length)) {
      return `CPF ou CNPJ do ${rot} deve ter 11 ou 14 dígitos.`
    }
  }
  return null
}

export function salvarAberturaLocacao(estado: Estado, id: string, d: DadosAberturaLocacao, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    const erro = validarAbertura(d)
    if (erro) return { ok: false, erro }
    return { ok: true, acao: 'Atualizou os dados da abertura', locacao: { ...l, ...d } }
  })
}

/** Teto de fiadores por locação: o contrato-modelo só tem espaço para três. */
export const MAX_FIADORES = 3

function validarGarantia(d: GarantiaLocacao): string | null {
  if (d.tipo !== 'Fiador') return null
  const lista = d.fiadores ?? []
  if (!lista.length) return 'Cadastre ao menos um fiador.'
  if (lista.length > MAX_FIADORES) return `No máximo ${MAX_FIADORES} fiadores.`
  for (const [i, f] of lista.entries()) {
    const n = i + 1
    if (!f.nome.trim()) return `Informe o nome do fiador ${n}.`
    // Diferente de locador/locatário, o CPF do fiador é obrigatório: é ele que identifica quem responde pela dívida.
    if (![11, 14].includes(SO_DIGITOS(f.cpf).length)) return `CPF ou CNPJ do fiador ${n} deve ter 11 ou 14 dígitos.`
  }
  return null
}

/** Pressupõe `validarGarantia` sem erro: só normaliza (trim) o que já passou. */
function garantiaNormalizada(d: GarantiaLocacao): GarantiaLocacao {
  const garantia: GarantiaLocacao = { tipo: d.tipo, detalhe: d.detalhe.trim() }
  if (d.tipo === 'Fiador') {
    garantia.fiadores = (d.fiadores ?? []).map((f) => ({ ...f, nome: f.nome.trim(), email: f.email?.trim() }))
  }
  return garantia
}

export function salvarGarantia(estado: Estado, id: string, d: GarantiaLocacao, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    const erro = validarGarantia(d)
    if (erro) return { ok: false, erro }
    return { ok: true, acao: `Registrou a garantia (${d.tipo})`, locacao: { ...l, garantia: garantiaNormalizada(d) } }
  })
}

export function salvarVistoria(estado: Estado, id: string, quando: 'entrada' | 'saida', d: Vistoria, ator: Ator, agoraTexto = agora()): Resultado {
  return alterar(estado, id, ator, agoraTexto, (l) => {
    if (quando === 'saida' && !l.concluidas[6]) return { ok: false, erro: MSG_SAIDA_SEM_CONTRATO }
    if (!ISO.test(d.data)) return { ok: false, erro: 'Informe a data da vistoria.' }
    if (!d.responsavel.trim()) return { ok: false, erro: 'Informe quem fez a vistoria.' }
    const v: Vistoria = { ...d, responsavel: d.responsavel.trim(), observacao: d.observacao.trim() }
    return quando === 'entrada'
      ? { ok: true, acao: 'Registrou a vistoria de entrada', locacao: { ...l, vistoriaEntrada: v } }
      : { ok: true, acao: 'Registrou a vistoria de saída', locacao: { ...l, vistoriaSaida: v } }
  })
}

/**
 * A vistoria do módulo foi publicada: a locação passa a apontar para ela. Quem chama é o servidor, depois de
 * a vistoria estar gravada como publicada — nunca a tela, que não tem como provar a publicação. A regra da
 * saída é a mesma do registro antigo: antes do contrato não há o que devolver.
 */
export function marcarVistoriaPublicada(
  estado: Estado,
  id: string,
  d: { tipo: TipoVistoria } & VistoriaPublicada,
  ator: Ator,
  agoraTexto = agora(),
): Resultado {
  return alterar(estado, id, ator, agoraTexto, (l) => {
    const ref: VistoriaPublicada = { vistoriaId: d.vistoriaId, publicadaEm: d.publicadaEm }
    if (d.tipo === 'entrada') return { ok: true, acao: 'Publicou a vistoria de entrada', locacao: { ...l, vistoriaEntradaPublicada: ref } }
    if (!l.concluidas[6]) return { ok: false, erro: MSG_SAIDA_SEM_CONTRATO }
    return { ok: true, acao: 'Publicou a vistoria de saída', locacao: { ...l, vistoriaSaidaPublicada: ref } }
  })
}

function validarContrato(d: ContratoLocacao): string | null {
  // `v-model.number` entrega '' (ou null) com o campo apagado, e '' passa em `>= 0`: a taxa viraria 0%.
  const numero = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
  if (!numero(d.valor) || !(d.valor > 0)) return 'Informe o valor do aluguel.'
  if (!numero(d.diaVencimento) || !Number.isInteger(d.diaVencimento) || d.diaVencimento < 1 || d.diaVencimento > 28) {
    return 'O dia de vencimento deve ficar entre 1 e 28.'
  }
  if (!ISO.test(d.inicio) || !ISO.test(d.fim)) return 'Informe o início e o fim do contrato.'
  if (d.fim <= d.inicio) return 'O fim do contrato deve ser depois do início.'
  if (!numero(d.taxaPct) || !(d.taxaPct >= 0 && d.taxaPct <= 100)) return 'A taxa da imobiliária deve ficar entre 0 e 100%.'
  return null
}

export function salvarContrato(estado: Estado, id: string, d: ContratoLocacao, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    const erro = validarContrato(d)
    if (erro) return { ok: false, erro }
    return { ok: true, acao: 'Salvou os dados do contrato', locacao: { ...l, contrato: d } }
  })
}

const arredonda = (n: number) => Math.round(n * 100) / 100

export function gerarCobranca(estado: Estado, id: string, competencia: string, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    if (!l.contrato) return { ok: false, erro: 'Salve os dados do contrato antes de gerar cobranças.' }
    if (!COMPETENCIA.test(competencia)) return { ok: false, erro: 'Competência inválida. Use AAAA-MM.' }
    if (l.cobrancas.some((c) => c.competencia === competencia)) {
      return { ok: false, erro: `Já existe cobrança para ${competencia}.` }
    }
    const cobranca: Cobranca = {
      id: `cb-${competencia}`,
      competencia,
      valor: l.contrato.valor,
      vencimento: `${competencia}-${String(l.contrato.diaVencimento).padStart(2, '0')}`,
    }
    const cobrancas = [...l.cobrancas, cobranca].sort((x, y) => x.competencia.localeCompare(y.competencia))
    return { ok: true, acao: `Gerou a cobrança de ${competencia}`, locacao: { ...l, cobrancas } }
  })
}

export function naCobranca(l: Locacao, cobrancaId: string, fn: (c: Cobranca) => Cobranca | string): Mudanca & { competencia?: string } {
  const c = l.cobrancas.find((x) => x.id === cobrancaId)
  if (!c) return { ok: false, erro: 'Cobrança não encontrada.' }
  const r = fn(c)
  if (typeof r === 'string') return { ok: false, erro: r }
  return { ok: true, acao: c.competencia, locacao: { ...l, cobrancas: l.cobrancas.map((x) => (x.id === cobrancaId ? r : x)) } }
}

/** Hoje (ISO) no fuso do painel, tirado do rótulo `dd/mm/aaaa hh:mm` que o servidor/mock já passa. */
export const hojeDe = (quando: string): string => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(quando)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : ''
}
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export type DadosRecebimento = DadosPagamento

/**
 * Registra um recebimento (parcial ou total). Só quita — marca `pago` e libera o repasse — quando a
 * soma recebida cobre o valor atualizado na data do pagamento; até lá a cobrança fica «Parcial» com
 * o saldo em aberto. Repasse só depois de quitada (o mais simples: sem repasse proporcional, que
 * obrigaria a refazer a conta a cada parcela). O comprovante é opcional.
 */
export function registrarPagamento(estado: Estado, id: string, cobrancaId: string, d: DadosRecebimento & { cobrancaId?: string }, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    const erro = validarPagamento(d, hojeDe(quando))
    if (erro) return { ok: false, erro }
    const taxa = l.contrato?.taxaPct ?? 0
    const r = naCobranca(l, cobrancaId, (c) => {
      if (c.pago) return 'Esta cobrança já está paga.'
      const comprovante = d.comprovante?.trim() || null
      const idPag = `pg-${(c.pagamentos?.length ?? 0) + 1}`
      const { cobranca, quitou, atualizado } = aplicarPagamento(c, { id: idPag, valor: arredonda(d.valor), data: d.data, forma: d.forma, comprovante }, estado.encargos)
      if (totalPago(cobranca) > atualizado + 0.004) return `O valor passa do total devido (${brl(arredonda(atualizado - totalPago(c)))}).`
      if (!quitou) return cobranca
      return {
        ...cobranca,
        pago: { data: d.data, comprovante: cobranca.pagamentos!.find((p) => p.comprovante)?.comprovante ?? '' },
        repasse: { valor: arredonda(c.valor - (c.valor * taxa) / 100), feito: false },
      }
    })
    if (!r.ok) return r
    const c = r.locacao.cobrancas.find((x) => x.id === cobrancaId)!
    const parcial = !c.pago
    // Sem o valor no texto: o `hist` chega inteiro a perfis sem `valores` (o recorte só cobre contrato e cobranças).
    return { ...r, acao: `${parcial ? 'Registrou pagamento parcial' : 'Registrou o pagamento'} de ${r.acao} (${d.forma})` }
  })
}

/** Repasse ao locador: só depois de quitada; pode ser parcial; `feito` quando a soma cobre o devido. */
export function registrarRepasse(estado: Estado, id: string, cobrancaId: string, d: DadosRecebimento & { cobrancaId?: string }, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    const erro = validarPagamento(d, hojeDe(quando))
    if (erro) return { ok: false, erro }
    const r = naCobranca(l, cobrancaId, (c) => {
      if (!c.pago || !c.repasse) return 'Quite a cobrança antes do repasse.'
      if (c.repasse.feito) return 'O repasse desta cobrança já foi feito.'
      const ja = c.repasse.repassado ?? 0
      const falta = arredonda(c.repasse.valor - ja)
      if (d.valor > falta + 0.004) return `O repasse passa do que falta repassar (${brl(falta)}).`
      const repassado = arredonda(ja + d.valor)
      return { ...c, repasse: { ...c.repasse, repassado, feito: repassado + 0.004 >= c.repasse.valor, data: d.data, forma: d.forma, comprovante: d.comprovante?.trim() || null } }
    })
    return r.ok ? { ...r, acao: `Registrou o repasse de ${r.acao} (${d.forma})` } : r
  })
}

/**
 * Anexa o comprovante a um pagamento ou repasse registrado sem ele. Só preenche o que está vazio: o histórico
 * do dinheiro não se reescreve (trocar um comprovante já anexado esconderia o original). Não mexe em valor,
 * data nem situação da cobrança.
 */
export function anexarComprovante(
  estado: Estado,
  id: string,
  cobrancaId: string,
  d: { alvo: 'pagamento' | 'repasse'; pagamentoId?: string; comprovante: string },
  ator: Ator,
  quando = agora(),
): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    const nome = d.comprovante?.trim()
    if (!nome) return { ok: false, erro: 'Escolha o arquivo do comprovante.' }
    const r = naCobranca(l, cobrancaId, (c) => {
      if (d.alvo === 'repasse') {
        if (!c.repasse?.data) return 'Este repasse ainda não foi registrado.'
        if (c.repasse.comprovante) return 'Este repasse já tem comprovante.'
        return { ...c, repasse: { ...c.repasse, comprovante: nome } }
      }
      const p = c.pagamentos?.find((x) => x.id === d.pagamentoId)
      if (!p) return 'Pagamento não encontrado.'
      if (p.comprovante) return 'Este pagamento já tem comprovante.'
      const pagamentos = c.pagamentos!.map((x) => (x.id === p.id ? { ...x, comprovante: nome } : x))
      // `pago.comprovante` espelha o primeiro comprovante da cobrança (ver registrarPagamento).
      const pago = c.pago && !c.pago.comprovante ? { ...c.pago, comprovante: nome } : c.pago
      return { ...c, pagamentos, ...(pago ? { pago } : {}) }
    })
    return r.ok ? { ...r, acao: `Anexou o comprovante ${d.alvo === 'repasse' ? 'do repasse' : 'do pagamento'} de ${r.acao}` } : r
  })
}

export function concluirEtapaLocacao(estado: Estado, id: string, etapa: number, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    if (etapa < 1 || etapa >= TOTAL_ETAPAS_LOCACAO) return { ok: false, erro: 'Esta etapa não se conclui; use renovar ou encerrar.' }
    if (etapa !== l.etapa) {
      return { ok: false, erro: l.concluidas[etapa - 1] ? 'Esta etapa já está concluída.' : 'Conclua as etapas anteriores primeiro.' }
    }
    // A etapa 7 é a do contrato e do financeiro: com análise em curso, só segue depois de aprovada.
    const bloqueio = etapa === 7 ? bloqueioFinalizacao(l.analiseFin) : null
    if (bloqueio) return { ok: false, erro: bloqueio }
    const pendencias = pendenciasEtapaLocacao(l, estado.documentos, etapa)
    if (pendencias.length) return { ok: false, erro: pendencias[0]! }
    const concluidas = l.concluidas.map((c, i) => (i === etapa - 1 ? true : c))
    return { ok: true, acao: `Concluiu a etapa ${etapa}`, locacao: { ...l, concluidas, etapa: etapa + 1 } }
  })
}

/** Soma 12 meses a uma data ISO; 29/02 cai em 28/02 nos anos sem bissexto. */
function maisDozeMeses(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number]
  const ano = a + 1
  const bissexto = (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0
  const dia = m === 2 && d === 29 && !bissexto ? 28 : d
  return `${ano}-${String(m).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

export function renovarLocacao(estado: Estado, id: string, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    if (l.status !== 'Ativa' || !l.contrato) return { ok: false, erro: 'Só locação ativa pode ser renovada.' }
    return {
      ok: true,
      acao: 'Renovou o contrato por 12 meses',
      locacao: { ...l, contrato: { ...l.contrato, fim: maisDozeMeses(l.contrato.fim) } },
    }
  })
}

export function encerrarLocacao(estado: Estado, id: string, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    if (l.status !== 'Ativa') return { ok: false, erro: 'Só locação ativa pode ser encerrada.' }
    if (!l.vistoriaSaida && !l.vistoriaSaidaPublicada) return { ok: false, erro: 'Registre a vistoria de saída antes de encerrar.' }
    if (l.cobrancas.some((c) => c.pago && c.repasse && !c.repasse.feito)) {
      return { ok: false, erro: 'Há repasse pendente ao proprietário.' }
    }
    return {
      ok: true,
      acao: 'Encerrou a locação',
      locacao: { ...l, status: 'Encerrada', concluidas: l.concluidas.map(() => true), encerradaEm: hojeDe(quando) },
    }
  })
}

function trocarArquivada(estado: Estado, id: string, arquivado: boolean, ator: Ator, quando: string): Resultado {
  const l = estado.locacoes.find((x) => x.id === id)
  if (!l) return { ok: false, erro: MSG_NAO_ENCONTRADA }
  if (arquivado) {
    if (!locacaoFinal(l.status)) return { ok: false, erro: 'Só dá para arquivar locação encerrada.' }
    if (l.arquivado) return { ok: false, erro: 'Esta locação já está arquivada.' }
  } else if (!l.arquivado) {
    return { ok: false, erro: 'Esta locação não está arquivada.' }
  }
  const acao = arquivado ? 'Arquivou a locação' : 'Restaurou a locação dos arquivados'
  return { ok: true, estado: gravar(estado, id, { ...l, arquivado, updated: quando, hist: [{ acao, quem: ator.nome, quando }, ...l.hist] }) }
}

export const arquivarLocacao = (e: Estado, id: string, a: Ator, q = agora()) => trocarArquivada(e, id, true, a, q)
export const restaurarLocacao = (e: Estado, id: string, a: Ator, q = agora()) => trocarArquivada(e, id, false, a, q)

export const MOTIVO_GUARDA_MIN = 10
export const MOTIVO_GUARDA_MAX = 300

/**
 * Suspensão da guarda (L11): o expurgo de 5 anos apagaria a vistoria, as fotos e o histórico de uma locação
 * em disputa — exatamente a prova de que a imobiliária precisa. Vale em qualquer status, e sobretudo na
 * encerrada (é quando o prazo corre), por isso não passa por `alterar`, que trava a locação final.
 *
 * Só quem tem a permissão jurídica: suspender estende a guarda de dado pessoal além do que a política promete,
 * e isso precisa de motivo e de responsável — os dois ficam na locação e no histórico. Locação já expurgada não
 * tem mais o que guardar: suspender ali daria a impressão de uma prova que não existe.
 */
export function suspenderGuarda(estado: Estado, id: string, motivo: string, ator: Ator, quando = agora()): Resultado {
  const l = estado.locacoes.find((x) => x.id === id)
  if (!l) return { ok: false, erro: MSG_NAO_ENCONTRADA }
  if (l.expurgadaEm || l.expurgoDocumentos) return { ok: false, erro: 'Os dados desta locação já foram apagados pelo prazo de guarda.' }
  if (l.guardaSuspensa) return { ok: false, erro: 'A guarda desta locação já está suspensa.' }
  const m = motivo.trim().replace(/\s+/g, ' ')
  if (m.length < MOTIVO_GUARDA_MIN) return { ok: false, erro: 'Diga por que a prova precisa ficar (o processo ou a notificação).' }
  if (m.length > MOTIVO_GUARDA_MAX) return { ok: false, erro: `Use no máximo ${MOTIVO_GUARDA_MAX} caracteres.` }
  const desde = hojeDe(quando)
  if (!desde) return { ok: false, erro: 'Data inválida.' }
  const acao = `Suspendeu o apagamento pelo prazo de guarda: ${m}`
  return {
    ok: true,
    estado: gravar(estado, id, { ...l, guardaSuspensa: { desde, motivo: m, por: ator.nome }, updated: quando, hist: [{ acao, quem: ator.nome, quando }, ...l.hist] }),
  }
}

/** Fim da disputa: o prazo volta a correr do encerramento, como se nunca tivesse parado (a lei não o reinicia). */
export function retomarGuarda(estado: Estado, id: string, ator: Ator, quando = agora()): Resultado {
  const l = estado.locacoes.find((x) => x.id === id)
  if (!l) return { ok: false, erro: MSG_NAO_ENCONTRADA }
  if (!l.guardaSuspensa) return { ok: false, erro: 'A guarda desta locação não está suspensa.' }
  const { guardaSuspensa: g, ...resto } = l
  const [a, mm, d] = g.desde.split('-')
  const acao = `Retomou o prazo de guarda (suspenso em ${d}/${mm}/${a})`
  return { ok: true, estado: gravar(estado, id, { ...resto, updated: quando, hist: [{ acao, quem: ator.nome, quando }, ...l.hist] }) }
}

/**
 * `acoes.enviarDocumento` exige um processo de venda; a locação tem a sua porta.
 * Conferir e substituir arquivo não dependem do processo e são reaproveitados.
 */
export function enviarDocumentoLocacao(
  estado: Estado,
  dados: { nome: string; categoria: CategoriaDocumento; processoId: string; tamanho: number; requisito?: string },
  ator: Ator,
  quando = agora(),
): Resultado {
  if (!/\.(pdf|jpe?g|png|webp)$/i.test(dados.nome.trim())) return { ok: false, erro: 'Use PDF, JPG, PNG ou WEBP.' }
  if (dados.tamanho > 15 * 1024 * 1024) return { ok: false, erro: 'O arquivo passa de 15 MB.' }
  const req = dados.requisito ? requisitoPorChave(dados.requisito) : undefined
  if (dados.requisito && !req) return { ok: false, erro: 'Item de checklist desconhecido.' }
  const r = alterar(estado, dados.processoId, ator, quando, (l) => ({
    ok: true,
    acao: `Enviou o documento: ${req?.nome ?? dados.nome.trim()}`,
    locacao: l,
  }))
  if (!r.ok) return r
  const documento: Documento = {
    id: `d${estado.documentos.length + 1}-${Date.now().toString(36)}`,
    nome: dados.nome.trim(),
    // O item manda na categoria: o RG aparece em «Pessoas» mesmo que quem enviou não tenha escolhido.
    categoria: req?.categoria ?? dados.categoria,
    ...(req && { requisito: req.chave }),
    processoId: dados.processoId,
    estado: 'enviado',
    tamanho: dados.tamanho,
    versoes: 1,
    enviadoPor: ator.nome,
    // Mesma regra do servidor: o mock não pode mostrar ao cliente o que o servidor esconderia.
    visivelCliente: visivelPorPadrao({ alvoTipo: 'locacao', categoria: req?.categoria ?? dados.categoria, requisito: req?.chave ?? null }),
    apagado: null,
  }
  return { ok: true, estado: { ...r.estado, documentos: [documento, ...r.estado.documentos] } }
}

/**
 * Liga ou desliga o documento na Área do Cliente. Só documento de locação: o de venda não tem
 * cliente a quem mostrar (mesma frase que o servidor devolve em 422).
 */
export function definirVisibilidadeDocumento(estado: Estado, docId: string, visivel: boolean): Resultado {
  const doc = estado.documentos.find((d) => d.id === docId && !d.apagado)
  if (!doc) return { ok: false, erro: 'Documento não encontrado.' }
  if (!estado.locacoes.some((l) => l.id === doc.processoId)) return { ok: false, erro: 'Só documentos de locação aparecem na Área do Cliente.' }
  if (doc.categoria === 'financeiro') return { ok: false, erro: MSG_FINANCEIRO_FORA_DA_AREA }
  return { ok: true, estado: { ...estado, documentos: estado.documentos.map((d) => (d.id === docId ? { ...d, visivelCliente: visivel } : d)) } }
}

/** Análise dos dados financeiros do contrato (mesma máquina de estados da venda; ver `analise-financeira.ts`). */
export function enviarAnaliseFinanceiraLocacao(estado: Estado, id: string, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    if (!l.contrato || !(l.contrato.valor > 0)) return { ok: false, erro: 'Salve o valor do aluguel no contrato antes de enviar para análise.' }
    const r = enviarAnalise(l.analiseFin, ator.nome, quando)
    return r.ok ? { ok: true, acao: r.acao, locacao: { ...l, analiseFin: r.analise } } : r
  })
}

export function aprovarAnaliseFinanceiraLocacao(estado: Estado, id: string, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    const r = aprovarAnalise(l.analiseFin, ator.nome, quando)
    return r.ok ? { ok: true, acao: r.acao, locacao: { ...l, analiseFin: r.analise } } : r
  })
}

export function devolverAnaliseFinanceiraLocacao(estado: Estado, id: string, motivo: string, ator: Ator, quando = agora()): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    const r = devolverAnalise(l.analiseFin, motivo, ator.nome, quando)
    return r.ok ? { ok: true, acao: r.acao, locacao: { ...l, analiseFin: r.analise } } : r
  })
}
