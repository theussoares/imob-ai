import type { Resposta as RespostaFila } from '../../domain/fila-vistoria'
import type { MidiaLocal } from './filaVistoriaIdb'
import * as acoes from '../../domain/acoes'
import { encargosDaConfig } from '../../domain/configuracoes'
import { agora as agoraDominio, type Ator, type Estado, type NovoProcesso, type Resultado as ResultadoDominio } from '../../domain/acoes'
import { arquivarProcesso, restaurarProcesso, salvarAbertura, salvarAnotacoes, salvarObservacao } from '../../domain/acoes-ciclo'
import * as loc from '../../domain/acoes-locacao'
import type { NovaLocacao, NovaLocacaoVigente } from '../../domain/acoes-locacao'
import * as cliente from '../../domain/acoes-cobranca-cliente'
import { aprovarAnaliseFinanceira, devolverAnaliseFinanceira, enviarAnaliseFinanceira } from '../../domain/acoes-analise'
import { marcarAdiantamentoPago, marcarMatriculaMae, registrarAdiantamento, removerAdiantamento, salvarConferenciaFinal, salvarFinanceiro, salvarImovel, salvarPessoa } from '../../domain/acoes-processo'
import { configuracoesPadrao, type ConfiguracoesGestao } from '../../domain/configuracoes'
import type { SiteLayout } from '~~/shared/models/site-layout'
import { mascararDocumento, proximoIdConsulta, realizarConsulta, type ConsultaFeita, type ContaRedeBuscaVista, type EntradaConsulta, type Finalidade } from '../../domain/consulta'
import { completarProcesso } from '../../domain/novo-processo'
import { matrizPadrao } from '../../domain/permissions'
import { CORRETORES, documentosSeedCompleto, processosSeed } from '../../domain/seed'
import { locacoesSeed } from '../../domain/locacao-seed'
import type { CategoriaDocumento, CorrecaoItem, Documento, EventoVistoria, LaudoVistoria, Locacao, MatrizPermissoes, VistoriaModulo } from '../../domain/types'
import { locacaoFinal } from '../../domain/locacao-status'
import { estadoEfetivo, transicionar, type AtorVistoria } from '../../domain/vistoria-estados'
import { erroNaContestacaoExterna, erroNaDataDaContestacao, erroNasCorrecoes, laudoVigente } from '../../domain/vistoria-laudo'
import { progressoEmItens } from '../../domain/vistoria-tela'
import { numeracao } from '../../domain/vistoria-modelo'
import { vistoriasDoDemo } from '../../domain/vistoria-demo'
import { laudoDaNovaVistoria, MSG_ORIGEM_NAO_CONTESTADA, MSG_VINCULADA_EM_ANDAMENTO, regraDaNovaVistoria, VISTORIA_EM_CAMPO as EDITAVEIS } from '../../domain/vistoria-criacao'
import { acaoLiberada, MSG_FIM_DO_ACESSO, permissoesNaVistoria, travaDaLocacao, type AcaoNaTela, type FiltroOcorrencias, type MidiaDaVistoria, type OcorrenciaDaGestao, type ResumoVistoria, type VistoriaDaGestao, type Vistoriador } from '../../domain/vistoria-respostas'
import type {
  ArmazemGestao,
  ArquivoGestao,
  DadosGestao,
  FiltroVistorias,
  GestaoRepository,
  Mudanca,
  NovaVistoria,
  Resultado,
  TipoAlvo,
} from './GestaoRepository'

const SEM_ESPACO = 'Sem espaço para guardar neste navegador. Remova fotos ou imóveis de exemplo.'

// O corpo de `dados` de cada ação é o MESMO que o servidor recebe (ver `gestao-vendas-acoes.ts` e
// `gestao-locacao-acoes.ts`): trocar `mock` por `http` não muda o que a tela envia. O `any` é
// deliberado: o servidor valida com Zod, e aqui a função do domínio já recusa o que não serve.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Fn = (e: Estado, id: string, d: any, a: Ator) => ResultadoDominio

const VENDA: Record<string, Fn> = {
  mudarStatus: (e, id, d, a) => acoes.mudarStatus(e, id, d.status, a),
  concluirEtapa: (e, id, d, a) => acoes.concluirEtapa(e, id, d.etapa, a),
  salvarAbertura: (e, id, d, a) => salvarAbertura(e, id, d, a),
  salvarObservacao: (e, id, d, a) => salvarObservacao(e, id, d.obs, a),
  salvarAnotacoes: (e, id, d, a) => salvarAnotacoes(e, id, d.anotacoes, a),
  arquivarProcesso: (e, id, _d, a) => arquivarProcesso(e, id, a),
  restaurarProcesso: (e, id, _d, a) => restaurarProcesso(e, id, a),
  registrarAdiantamento: (e, id, d, a) => registrarAdiantamento(e, id, d, a),
  removerAdiantamento: (e, id, d, a) => removerAdiantamento(e, id, d.adiantamentoId, a),
  marcarAdiantamentoPago: (e, id, d, a) => marcarAdiantamentoPago(e, id, d.adiantamentoId, d, a),
  salvarFinanceiro: (e, id, d, a) => salvarFinanceiro(e, id, d, a),
  salvarPessoa: (e, id, d, a) => salvarPessoa(e, id, d.quem, { cpf: d.cpf, telefone: d.telefone, email: d.email }, a),
  salvarImovel: (e, id, d, a) => salvarImovel(e, id, d, a),
  marcarMatriculaMae: (e, id, d, a) => marcarMatriculaMae(e, id, d.matriculaMae, a),
  salvarConferenciaFinal: (e, id, d, a) => salvarConferenciaFinal(e, id, d, a),
  enviarAnaliseFinanceira: (e, id, _d, a) => enviarAnaliseFinanceira(e, id, a),
  aprovarAnaliseFinanceira: (e, id, _d, a) => aprovarAnaliseFinanceira(e, id, a),
  devolverAnaliseFinanceira: (e, id, d, a) => devolverAnaliseFinanceira(e, id, d.motivo, a),
  // SÓ mock: telefone, e-mail e a marca «tem PDF» do formulário de abertura. No servidor o contato
  // entra por `salvarPessoa` e o PDF sobe como documento; esta ação não existe lá.
  completarProcesso: (e, id, d) => completarProcesso(e, id, d),
}

const LOCACAO: Record<string, Fn> = {
  salvarAberturaLocacao: (e, id, d, a) => loc.salvarAberturaLocacao(e, id, d, a),
  enviarAnaliseFinanceira: (e, id, _d, a) => loc.enviarAnaliseFinanceiraLocacao(e, id, a),
  aprovarAnaliseFinanceira: (e, id, _d, a) => loc.aprovarAnaliseFinanceiraLocacao(e, id, a),
  devolverAnaliseFinanceira: (e, id, d, a) => loc.devolverAnaliseFinanceiraLocacao(e, id, d.motivo, a),
  salvarGarantia: (e, id, d, a) => loc.salvarGarantia(e, id, d, a),
  salvarVistoria: (e, id, d, a) => loc.salvarVistoria(e, id, d.quando, d.vistoria, a),
  salvarContrato: (e, id, d, a) => loc.salvarContrato(e, id, d, a),
  gerarCobranca: (e, id, d, a) => loc.gerarCobranca(e, id, d.competencia, a),
  registrarPagamento: (e, id, d, a) => loc.registrarPagamento(e, id, d.cobrancaId, { valor: d.valor, data: d.data, forma: d.forma, comprovante: d.comprovante }, a),
  registrarRepasse: (e, id, d, a) => loc.registrarRepasse(e, id, d.cobrancaId, { valor: d.valor, data: d.data, forma: d.forma, comprovante: d.comprovante }, a),
  anexarComprovante: (e, id, d, a) => loc.anexarComprovante(e, id, d.cobrancaId, d, a),
  // Boleto e conferência do comprovante do cliente: mesmas funções do servidor (`acoes-cobranca-cliente`).
  anexarBoleto: (e, id, d, a) => cliente.anexarBoleto(e, id, d.cobrancaId, d, a),
  aceitarComprovanteCliente: (e, id, d, a) => cliente.aceitarComprovanteCliente(e, id, d.cobrancaId, d, a),
  recusarComprovanteCliente: (e, id, d, a) => cliente.recusarComprovanteCliente(e, id, d.cobrancaId, d, a),
  concluirEtapaLocacao: (e, id, d, a) => loc.concluirEtapaLocacao(e, id, d.etapa, a),
  renovarLocacao: (e, id, _d, a) => loc.renovarLocacao(e, id, a),
  encerrarLocacao: (e, id, _d, a) => loc.encerrarLocacao(e, id, a),
  arquivarLocacao: (e, id, _d, a) => loc.arquivarLocacao(e, id, a),
  restaurarLocacao: (e, id, _d, a) => loc.restaurarLocacao(e, id, a),
  suspenderGuarda: (e, id, d, a) => loc.suspenderGuarda(e, id, String(d.motivo ?? ''), a),
  retomarGuarda: (e, id, _d, a) => loc.retomarGuarda(e, id, a),
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Vistoria do demo como o servidor a guardaria: a linha, a versão e os eventos. */
export interface VistoriaDemo {
  vistoria: VistoriaModulo
  versao: number
  eventos: EventoVistoria[]
}

export interface ArmazemVistoriasDemo {
  ler(): VistoriaDemo[]
  gravar(lista: VistoriaDemo[]): boolean
}

/**
 * O que o demo precisa além dos dados do painel. `inquilinoComAcesso` faz o papel da conta ativada da Área do
 * Cliente (no demo, o acesso liberado na locação): sem ele a publicação é recusada como no servidor, que é o
 * que a gestão precisa ver acontecer antes de contar com o prazo de ciência.
 */
export interface ArmazemOcorrenciasDemo {
  ler(): OcorrenciaDaGestao[]
  gravar(lista: OcorrenciaDaGestao[]): boolean
}

export interface DemoVistorias {
  vistorias?: ArmazemVistoriasDemo
  /** O demo não tem o lado do portal: o relato chega pronto, semeado na primeira leitura. */
  ocorrencias?: ArmazemOcorrenciasDemo
  inquilinoComAcesso?: (locacaoId: string) => boolean
  /** «Tem sinal?» para a fila do aparelho. No navegador é `navigator.onLine`: o modo avião vale no demo também. */
  online?: () => boolean
  /**
   * Armazém vazio ganha as vistorias fictícias de `vistoriasDoDemo`. Opção, e não padrão, porque os testes do
   * mock contam a partir de lista vazia («criou uma, lista tem uma»).
   */
  semearVistorias?: boolean
}

/** Quem está no painel do demo. Ele é também o primeiro vistoriador da lista («ou a si mesmo», spec). */
export const ID_MEMBRO_DEMO = 'demo-membro'
const VISTORIADOR_DEMO: Vistoriador = { id: 'demo-vistoriador', nome: 'Vistoriador de exemplo', perfil: 'vistoriador' }

function vistoriasEmMemoria(): ArmazemVistoriasDemo {
  let lista: VistoriaDemo[] = []
  return { ler: () => lista, gravar: (l) => ((lista = l), true) }
}

const MSG_VISTORIA_NAO_ENCONTRADA = 'Vistoria não encontrada.'
const MSG_OCORRENCIA_NAO_ENCONTRADA = 'Problema relatado não encontrado.'
const TEXTO_OCORRENCIA_DEMO = 'Apareceu uma goteira no teto do banheiro depois da chuva de ontem. A mancha está crescendo perto da luminária.'
const MSG_VERSAO_VISTORIA = 'Esta vistoria foi alterada em outro lugar. Recarregue.'
const novoId = () => globalThis.crypto.randomUUID()
const TIPO_EVENTO: Record<string, string> = { enviarRevisao: 'enviada_revisao', devolver: 'devolvida', publicar: 'publicada', publicarAdendo: 'adendo_publicado', reatribuir: 'reatribuida', registrarContestacao: 'contestada' }

/** FNV-1a: estável entre execuções e sem dependência, o que basta para espalhar ids em 0..N. */
function hashDoId(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return h >>> 0
}

const escapaXml = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Desenho neutro (fundo cinza, formas simples e o número do item): serve de «foto» no demo sem nenhuma imagem real. */
function desenhoDaDemo(rotulo: string, nome: string, semente: number): string {
  const x = 60 + (semente % 120)
  const r = 28 + ((semente >> 3) % 30)
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">' +
    '<rect width="640" height="480" fill="#52525b"/>' +
    '<rect y="330" width="640" height="150" fill="#3f3f46"/>' +
    `<rect x="${x}" y="150" width="190" height="180" rx="10" fill="#71717a"/>` +
    `<circle cx="${420 + (semente % 90)}" cy="${120 + r}" r="${r}" fill="#a1a1aa"/>` +
    `<text x="320" y="420" text-anchor="middle" font-family="sans-serif" font-size="30" fill="#f4f4f5">${escapaXml(`${rotulo} ${nome}`)}</text>` +
    '</svg>'
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/**
 * O que o store fazia sozinho antes do backend: o domínio puro sobre dados guardados no
 * localStorage (`ArmazemGestao`). Comportamento idêntico ao anterior — esta classe só tirou a
 * lógica do store para que `HttpGestaoRepository` ocupe o mesmo lugar.
 *
 * Se o mock do `mocker-nuxt` não responde, cai nos mesmos dados direto do domínio: o painel não
 * pode amanhecer em branco numa reunião por causa de uma variável de ambiente. O custo é que a
 * falta do mock fica silenciosa — por isso o aviso no console.
 */
export class MockGestaoRepository implements GestaoRepository {
  constructor(
    private readonly armazem: ArmazemGestao,
    private readonly ator: () => Ator,
    /** GETs do mock (`/api/gestao/processos`…). Pode lançar: aí vale o seed local. */
    private readonly buscarSemente: () => Promise<Pick<DadosGestao, 'processos' | 'documentos' | 'locacoes' | 'matriz'>>,
    private readonly agora: () => string = () => agoraDominio(),
    private readonly demo: DemoVistorias = {},
  ) {}

  async carregar(): Promise<DadosGestao> {
    const guardado = this.armazem.lerPersistido()
    if (guardado) {
      this.armazem.gravar(guardado)
      return guardado
    }
    let base: Pick<DadosGestao, 'processos' | 'documentos' | 'locacoes' | 'matriz'>
    try {
      base = await this.buscarSemente()
    } catch {
      console.warn('[gestao] mock indisponível (suba com `pnpm dev:gestao`); usando o seed local.')
      base = { processos: processosSeed(), documentos: documentosSeedCompleto(), locacoes: locacoesSeed(), matriz: matrizPadrao() }
    }
    const dados: DadosGestao = { ...base, config: configuracoesPadrao(), consultas: [], corretores: CORRETORES }
    this.armazem.gravar(dados)
    return dados
  }

  /** Volta ao seed: o store apaga o guardado e chama `carregar` de novo. */
  restaurar(): void {
    this.armazem.limparPersistido()
  }

  private estado(d: DadosGestao): Estado {
    // `config` ausente (dado antigo do localStorage): o domínio usa multa e juros padrão.
    return { processos: d.processos, documentos: d.documentos, locacoes: d.locacoes, ...(d.config && { encargos: encargosDaConfig(d.config) }) }
  }

  private guardar<T extends object>(d: DadosGestao, r: Extract<ResultadoDominio, { ok: true }>, id: string, extra?: T): Resultado<Mudanca> {
    const novo: DadosGestao = { ...d, ...r.estado }
    if (!this.armazem.gravar(novo)) return { ok: false, erro: SEM_ESPACO }
    return {
      ok: true,
      processo: novo.processos.find((p) => p.id === id),
      locacao: novo.locacoes.find((l) => l.id === id),
      ...extra,
    }
  }

  async abrirVenda(dados: NovoProcesso): Promise<Resultado<Mudanca>> {
    const d = this.armazem.ler()
    const r = acoes.abrirProcesso(this.estado(d), dados, this.ator(), this.agora())
    if (!r.ok) return r
    return this.guardar(d, r, r.estado.processos[0]!.id)
  }

  async abrirLocacao(dados: NovaLocacao): Promise<Resultado<Mudanca>> {
    const d = this.armazem.ler()
    const r = loc.abrirLocacao(this.estado(d), dados, this.ator(), this.agora())
    if (!r.ok) return r
    return this.guardar(d, r, r.estado.locacoes[0]!.id)
  }

  async abrirLocacaoVigente(dados: NovaLocacaoVigente): Promise<Resultado<Mudanca>> {
    const d = this.armazem.ler()
    const r = loc.abrirLocacaoVigente(this.estado(d), dados, this.ator(), this.agora())
    if (!r.ok) return r
    return this.guardar(d, r, r.estado.locacoes[0]!.id)
  }

  async executar(tipo: TipoAlvo, id: string, acao: string, dados: unknown = {}): Promise<Resultado<Mudanca>> {
    const fn = (tipo === 'venda' ? VENDA : LOCACAO)[acao]
    if (!fn || !Object.hasOwn(tipo === 'venda' ? VENDA : LOCACAO, acao)) return { ok: false, erro: 'Ação desconhecida.' }
    const d = this.armazem.ler()
    const r = fn(this.estado(d), id, dados, this.ator())
    return r.ok ? this.guardar(d, r, id) : r
  }

  async recarregar(tipo: TipoAlvo, id: string): Promise<Resultado<Mudanca>> {
    const d = this.armazem.ler()
    return { ok: true, ...(tipo === 'venda' ? { processo: d.processos.find((p) => p.id === id) } : { locacao: d.locacoes.find((l) => l.id === id) }) }
  }

  async documentosDoAlvo(_tipo: TipoAlvo, id: string): Promise<Documento[]> {
    return this.armazem.ler().documentos.filter((x) => x.processoId === id && !x.apagado)
  }

  async lixeira(): Promise<Documento[]> {
    return this.armazem.ler().documentos.filter((x) => x.apagado)
  }

  async enviarDocumento(alvo: { tipo: TipoAlvo; id: string }, arquivo: ArquivoGestao, extra: { categoria: CategoriaDocumento; requisito?: string }): Promise<Resultado<Mudanca>> {
    const d = this.armazem.ler()
    const entrada = { nome: arquivo.name, categoria: extra.categoria, processoId: alvo.id, tamanho: arquivo.size, requisito: extra.requisito }
    const r = (alvo.tipo === 'venda' ? acoes.enviarDocumento : loc.enviarDocumentoLocacao)(this.estado(d), entrada, this.ator(), this.agora())
    return r.ok ? this.guardar(d, r, alvo.id, { documento: r.estado.documentos[0] }) : r
  }

  private sobreDocumento(doc: Documento, fn: (e: Estado) => ResultadoDominio): Resultado<Mudanca> {
    const d = this.armazem.ler()
    const r = fn(this.estado(d))
    return r.ok ? this.guardar(d, r, doc.processoId, { documento: r.estado.documentos.find((x) => x.id === doc.id) }) : r
  }

  async novaVersaoDocumento(doc: Documento, _tipo: TipoAlvo, arquivo: ArquivoGestao) {
    return this.sobreDocumento(doc, (e) => acoes.substituirDocumento(e, doc.id, arquivo.size))
  }
  async conferirDocumento(doc: Documento) {
    return this.sobreDocumento(doc, (e) => acoes.conferirDocumento(e, doc.id))
  }
  async apagarDocumento(doc: Documento) {
    return this.sobreDocumento(doc, (e) => acoes.apagarDocumento(e, doc.id, this.ator(), this.agora()))
  }
  async alterarVisibilidadeDocumento(doc: Documento, visivel: boolean) {
    return this.sobreDocumento(doc, (e) => loc.definirVisibilidadeDocumento(e, doc.id, visivel))
  }
  async restaurarDocumento(doc: Documento) {
    return this.sobreDocumento(doc, (e) => acoes.restaurarDocumento(e, doc.id))
  }

  async baixarDocumento(): Promise<Resultado<{ url: string | null }>> {
    return { ok: true, url: null }
  }

  private gravarParte(parte: Partial<DadosGestao>): boolean {
    return this.armazem.gravar({ ...this.armazem.ler(), ...parte })
  }

  async salvarMatriz(matriz: MatrizPermissoes): Promise<Resultado<{ matriz: MatrizPermissoes }>> {
    return this.gravarParte({ matriz }) ? { ok: true, matriz } : { ok: false, erro: SEM_ESPACO }
  }

  async salvarConfig(config: ConfiguracoesGestao): Promise<Resultado<{ config: ConfiguracoesGestao }>> {
    return this.gravarParte({ config }) ? { ok: true, config } : { ok: false, erro: SEM_ESPACO }
  }

  async salvarLayoutSite(siteLayout: SiteLayout): Promise<Resultado<{ siteLayout: SiteLayout }>> {
    return { ok: true, siteLayout }
  }

  /**
   * Demo: resultado simulado, mas a MESMA pergunta «já consultado?» do servidor, para a tela
   * se comportar igual nos dois modos. Sem HMAC aqui, a repetição é a máscara + produto —
   * colisão possível entre CPFs de mesmas pontas, aceitável numa demonstração.
   */
  async consultar(entrada: EntradaConsulta): Promise<Resultado<{ consulta: ConsultaFeita }>> {
    const d = this.armazem.ler()
    const produto = entrada.produto ?? null
    if (!entrada.confirmarNova && produto !== null) {
      const mascara = mascararDocumento(entrada.documento)
      const existente = d.consultas.find((c) => c.produto === produto && c.documentoMascarado === mascara && c.status === 'concluida')
      if (existente) return { ok: false, erro: 'Este documento já foi consultado.', consultaExistente: existente }
    }
    const r = realizarConsulta(entrada, this.ator(), this.agora(), proximoIdConsulta(d.consultas))
    if (!r.ok) return r
    const consulta = { ...r.consulta, produto }
    return this.gravarParte({ consultas: [consulta, ...d.consultas] }) ? { ok: true, consulta } : { ok: false, erro: SEM_ESPACO }
  }

  async reutilizarConsulta(id: string, _p: { finalidade: Finalidade; contratoId: string | null }): Promise<Resultado<{ consulta: ConsultaFeita }>> {
    const c = this.armazem.ler().consultas.find((x) => x.id === id)
    return c ? { ok: true, consulta: c } : { ok: false, erro: 'Consulta não encontrada.' }
  }

  /** O demo simula a consulta: não há login da Rede Busca a configurar. */
  async lerContaConsulta(): Promise<Resultado<{ conta: ContaRedeBuscaVista | null }>> {
    return { ok: true, conta: null }
  }

  async salvarContaConsulta(_c: { login: string; senha?: string }): Promise<Resultado<{ conta: ContaRedeBuscaVista }>> {
    return { ok: false, erro: 'Na demonstração a consulta é simulada: não há login da Rede Busca a configurar.' }
  }

  async removerContaConsulta(): Promise<Resultado> {
    return { ok: true }
  }

  // ---- Vistorias (demo) ------------------------------------------------------
  // As mesmas regras do serviço (`server/utils/gestao-vistorias.ts`) sobre a máquina de estados do domínio. O
  // demo é sempre a visão da gestão: quem abre o demo é o dono.

  private memoria?: ArmazemVistoriasDemo
  // Getter, não campo: inicializador de campo roda antes das propriedades do construtor (`demo` ainda vazio).
  private get vistorias(): ArmazemVistoriasDemo {
    const fonte = this.demo.vistorias
    if (!fonte) return (this.memoria ??= vistoriasEmMemoria())
    // No navegador a fonte é um `useState`, e `ler()` devolve Proxy: `laudoVigente` (structuredClone) recusa
    // Proxy e a vistoria de saída quebrava. Cópia JSON a cada leitura, em vez de `toRaw`, porque o mock não
    // deve depender de como o store guarda; o volume de um demo torna a cópia irrelevante.
    return {
      ler: () => {
        let lista = fonte.ler()
        if (!lista.length && this.demo.semearVistorias) {
          const semente = this.sementeDeVistorias()
          if (semente.length && fonte.gravar(semente)) lista = semente
        }
        return JSON.parse(JSON.stringify(lista)) as VistoriaDemo[]
      },
      gravar: (l) => fonte.gravar(l),
    }
  }

  /**
   * As vistorias do demo e, para as publicadas, a marca na locação, como o servidor faz ao publicar: sem ela a
   * locação diria «vistoria de entrada pendente» ao lado de um laudo aceito.
   */
  private sementeDeVistorias(): VistoriaDemo[] {
    const d = this.armazem.ler()
    const semente = vistoriasDoDemo(d.locacoes, new Date(), novoId, { id: ID_MEMBRO_DEMO, nome: this.ator().nome })
    let atual = d
    for (const { vistoria: v } of semente) {
      if (!v.publicadaEm) continue
      const m = loc.marcarVistoriaPublicada(this.estado(atual), v.locacaoId, { tipo: v.tipo, vistoriaId: v.id, publicadaEm: v.publicadaEm }, this.ator(), this.agora())
      if (m.ok) atual = { ...atual, ...m.estado }
    }
    if (atual !== d) this.armazem.gravar(atual)
    // O armazém guarda da mais nova para a mais antiga (`gravarVistoria` põe a criada na frente), e a lista
    // da tela segue essa ordem.
    return semente.sort((a, b) => b.vistoria.criadaEm.localeCompare(a.vistoria.criadaEm))
  }

  private atorVistoria(): AtorVistoria {
    return { tipo: 'membro', id: ID_MEMBRO_DEMO, podeGerir: true, podePublicarDireto: true }
  }

  private vistoriadoresDemo(): Vistoriador[] {
    return [{ id: ID_MEMBRO_DEMO, nome: `${this.ator().nome} (você)`, perfil: 'dono' }, VISTORIADOR_DEMO]
  }

  private locacaoDe(id: string): Locacao | undefined {
    return this.armazem.ler().locacoes.find((l) => l.id === id)
  }

  private paraTela(r: VistoriaDemo): VistoriaDaGestao {
    const v = r.vistoria
    const l = this.locacaoDe(v.locacaoId)
    const agora = new Date()
    const estado = estadoEfetivo(v, agora)
    const entrada = v.entradaId ? this.vistorias.ler().find((x) => x.vistoria.id === v.entradaId)?.vistoria : undefined
    return {
      id: v.id,
      tipo: v.tipo,
      estado,
      locacaoId: v.locacaoId,
      imovel: { endereco: l?.imovel ?? '' },
      laudo: v.laudo,
      versao: r.versao,
      ...(entrada && { entradaVigente: laudoVigente(entrada.laudo, entrada.adendos) }),
      ...permissoesNaVistoria({ ...v, estado }, this.atorVistoria(), agora, l ? travaDaLocacao(l, agora) : 'arquivada'),
      vistoriadorId: v.vistoriadorId,
      vistoriadorNome: this.vistoriadoresDemo().find((x) => x.id === v.vistoriadorId)?.nome ?? null,
      publicadaEm: v.publicadaEm,
      emailEnviadoEm: v.emailEnviadoEm,
      prazoAte: v.prazoAte,
      adendos: v.adendos,
      criadaEm: v.criadaEm,
      eventos: r.eventos,
      origemId: v.origemId,
      entradaId: v.entradaId,
      vinculadaId: this.vinculadaEmCurso(v)?.id ?? null,
      // Como o servidor: o problema relatado entra na saída como referência, do mais antigo ao mais novo.
      ...(v.tipo === 'saida' && { ocorrencias: this.ocorrenciasDemo().filter((o) => o.locacaoId === v.locacaoId).sort((a, b) => a.criadaEm.localeCompare(b.criadaEm)) }),
    }
  }

  private vinculadaEmCurso(v: VistoriaModulo): VistoriaModulo | undefined {
    return this.vistorias.ler().map((x) => x.vistoria).find((x) => x.origemId === v.id && x.estado !== 'substituida')
  }

  private evento(v: VistoriaModulo, tipo: string, dados: Record<string, unknown> = {}): EventoVistoria {
    return { id: novoId(), vistoriaId: v.id, locacaoId: v.locacaoId, tipo, ator: { tipo: 'membro', id: ID_MEMBRO_DEMO, nome: this.ator().nome }, dados, criadoEm: new Date().toISOString() }
  }

  private gravarVistoria(r: VistoriaDemo): Resultado<{ vistoria: VistoriaDaGestao }> {
    const lista = this.vistorias.ler()
    const nova = lista.some((x) => x.vistoria.id === r.vistoria.id) ? lista.map((x) => (x.vistoria.id === r.vistoria.id ? r : x)) : [r, ...lista]
    return this.vistorias.gravar(nova) ? { ok: true, vistoria: this.paraTela(r) } : { ok: false, erro: SEM_ESPACO }
  }

  async listarVistorias(filtro: FiltroVistorias = {}): Promise<Resultado<{ vistorias: ResumoVistoria[] }>> {
    const vistorias = this.vistorias
      .ler()
      .map((r) => this.paraTela(r))
      .filter((v) => (!filtro.estado || v.estado === filtro.estado) && (!filtro.locacaoId || v.locacaoId === filtro.locacaoId))
      .map(({ id, tipo, estado, locacaoId, imovel, versao, podeEditar, vistoriadorId, vistoriadorNome, publicadaEm, prazoAte, criadaEm, laudo }) => ({ id, tipo, estado, locacaoId, imovel, versao, podeEditar, vistoriadorId, vistoriadorNome, publicadaEm, prazoAte, criadaEm, progresso: progressoEmItens(laudo) }))
    return { ok: true, vistorias }
  }

  private obterVistoriaSincrona(id: string): Resultado<{ vistoria: VistoriaDaGestao }> {
    const r = this.vistorias.ler().find((x) => x.vistoria.id === id)
    return r ? { ok: true, vistoria: this.paraTela(r) } : { ok: false, erro: MSG_VISTORIA_NAO_ENCONTRADA }
  }

  async obterVistoria(id: string): Promise<Resultado<{ vistoria: VistoriaDaGestao }>> {
    const r = this.vistorias.ler().find((x) => x.vistoria.id === id)
    return r ? { ok: true, vistoria: this.paraTela(r) } : { ok: false, erro: MSG_VISTORIA_NAO_ENCONTRADA }
  }

  async listarVistoriadores(): Promise<Resultado<{ vistoriadores: Vistoriador[] }>> {
    return { ok: true, vistoriadores: this.vistoriadoresDemo() }
  }

  async criarVistoria(dados: NovaVistoria): Promise<Resultado<{ vistoria: VistoriaDaGestao }>> {
    const l = this.locacaoDe(dados.locacaoId)
    if (!l || l.arquivado) return { ok: false, erro: 'Locação não encontrada.' }
    if (locacaoFinal(l.status)) return { ok: false, erro: 'Esta locação está encerrada e só aceita consulta.' }
    if (dados.tipo === 'saida' && !l.concluidas[6]) return { ok: false, erro: 'A vistoria de saída só vale depois do contrato.' }
    if (!this.vistoriadoresDemo().some((x) => x.id === dados.vistoriadorId)) return { ok: false, erro: 'Escolha um vistoriador desta imobiliária.' }
    const daLocacao = this.vistorias.ler().map((x) => x.vistoria).filter((v) => v.locacaoId === dados.locacaoId)
    const regra = regraDaNovaVistoria(daLocacao, { tipo: dados.tipo, origemId: dados.origemId })
    if (!regra.ok) return { ok: false, erro: regra.erro }
    const { origem, entrada } = regra
    const v: VistoriaModulo = {
      id: novoId(),
      locacaoId: dados.locacaoId,
      tipo: dados.tipo,
      estado: 'rascunho',
      vistoriadorId: dados.vistoriadorId,
      publicadaEm: null,
      emailEnviadoEm: null,
      prazoAte: null,
      origemId: origem?.id ?? null,
      entradaId: origem ? origem.entradaId : (entrada?.id ?? null),
      laudo: laudoDaNovaVistoria(origem, entrada, novoId),
      adendos: [],
      criadaEm: new Date().toISOString(),
    }
    const dadosEvento = origem ? { tipo: v.tipo, vistoriadorId: v.vistoriadorId, origemId: origem.id } : { tipo: v.tipo, vistoriadorId: v.vistoriadorId }
    return this.gravarVistoria({ vistoria: v, versao: 1, eventos: [this.evento(v, 'criada', dadosEvento)] })
  }

  /**
   * Mesma ordem do servidor: existe, locação aberta; a versão é conferida depois da regra. Com a locação
   * encerrada (não arquivada) ainda valem as de `acaoLiberada`, como lá.
   */
  private aberta(id: string, acao?: AcaoNaTela): { r: VistoriaDemo } | { erro: string } {
    const r = this.vistorias.ler().find((x) => x.vistoria.id === id)
    if (!r) return { erro: MSG_VISTORIA_NAO_ENCONTRADA }
    const l = this.locacaoDe(r.vistoria.locacaoId)
    const trava = l ? travaDaLocacao(l, new Date()) : 'arquivada'
    if (trava && !(acao && acaoLiberada(trava, acao))) {
      return { erro: trava === 'fim_do_acesso' && acao && acaoLiberada('encerrada', acao) ? MSG_FIM_DO_ACESSO : 'A locação desta vistoria está encerrada ou arquivada.' }
    }
    return { r }
  }

  async gravarLaudo(id: string, laudo: LaudoVistoria, versao: number): Promise<Resultado<{ vistoria: VistoriaDaGestao }>> {
    const a = this.aberta(id)
    if ('erro' in a) return { ok: false, erro: a.erro }
    const v = a.r.vistoria
    if (!EDITAVEIS.includes(v.estado)) return { ok: false, erro: 'Vistoria publicada não pode ser editada.' }
    if (!permissoesNaVistoria(v, this.atorVistoria(), new Date(), false).podeEditar) return { ok: false, erro: 'Você não pode editar o laudo nesta etapa da vistoria.' }
    if (a.r.versao !== versao) return { ok: false, erro: MSG_VERSAO_VISTORIA, conflito: true }
    return this.gravarVistoria({ ...a.r, vistoria: { ...v, laudo }, versao: versao + 1 })
  }

  async acaoVistoria(id: string, acao: AcaoNaTela, versao: number, dados: Record<string, unknown> = {}): Promise<Resultado<{ vistoria: VistoriaDaGestao }>> {
    const a = this.aberta(id, acao)
    if ('erro' in a) return { ok: false, erro: a.erro }
    const v = a.r.vistoria
    const agora = new Date()
    const eventos = [...a.r.eventos]
    let nova: VistoriaModulo
    if (acao === 'reatribuir') {
      if (!EDITAVEIS.includes(v.estado)) return { ok: false, erro: 'Esta ação não vale para a vistoria no estado atual.' }
      if (a.r.versao !== versao) return { ok: false, erro: MSG_VERSAO_VISTORIA, conflito: true }
      const para = String(dados.vistoriadorId ?? '')
      if (!this.vistoriadoresDemo().some((x) => x.id === para)) return { ok: false, erro: 'Escolha um vistoriador desta imobiliária.' }
      nova = { ...v, vistoriadorId: para }
      eventos.push(this.evento(nova, 'reatribuida', { de: v.vistoriadorId, para }))
    } else {
      const motivo = typeof dados.motivo === 'string' ? dados.motivo.trim() : ''
      if (acao === 'devolver' && !motivo) return { ok: false, erro: 'Diga o que precisa ser refeito.' }
      // A contestação lançada pela gestão vale na data em que foi recebida, como no servidor.
      const recebidaEm = acao === 'registrarContestacao' ? new Date(String(dados.recebidaEm ?? '')) : null
      const dataRuim = recebidaEm && erroNaDataDaContestacao(recebidaEm, agora)
      if (dataRuim) return { ok: false, erro: dataRuim }
      const t = transicionar(v, acao === 'reenviarEmail' ? 'registrarEmail' : acao, this.atorVistoria(), recebidaEm ?? agora)
      if (!t.ok) return { ok: false, erro: t.erro }
      if (a.r.versao !== versao) return { ok: false, erro: MSG_VERSAO_VISTORIA, conflito: true }
      const correcoes = (Array.isArray(dados.correcoes) ? dados.correcoes : []) as CorrecaoItem[]
      if (acao === 'publicarAdendo') {
        if (this.vinculadaEmCurso(v)) return { ok: false, erro: MSG_VINCULADA_EM_ANDAMENTO }
        // As mesmas recusas do servidor (o zod de lá cobre a justificativa vazia; `erroNasCorrecoes`, o resto).
        if (correcoes.some((c) => !String(c?.justificativa ?? '').trim())) return { ok: false, erro: 'Diga o porquê de cada mudança.' }
        const erro = erroNasCorrecoes(v.laudo, correcoes)
        if (erro) return { ok: false, erro }
      }
      // A original da vinculada, conferida antes de gravar a nova, como no servidor.
      let origem: VistoriaDemo | undefined
      if (acao === 'publicar' && v.origemId) {
        origem = this.vistorias.ler().find((x) => x.vistoria.id === v.origemId)
        const s = origem && transicionar(origem.vistoria, 'substituir', this.atorVistoria(), agora)
        if (!origem || !s?.ok) return { ok: false, erro: s && !s.ok && s.status === 403 ? s.erro : MSG_ORIGEM_NAO_CONTESTADA }
        origem = { ...origem, vistoria: { ...origem.vistoria, ...s.ciclo }, versao: origem.versao + 1 }
        origem.eventos = [...origem.eventos, this.evento(origem.vistoria, 'substituida', { por: v.id })]
      }
      if ((acao === 'publicar' || acao === 'publicarAdendo') && !(this.demo.inquilinoComAcesso?.(v.locacaoId) ?? false)) {
        return { ok: false, erro: 'O inquilino precisa ativar a Área do Cliente antes da publicação.' }
      }
      nova = { ...v, ...t.ciclo }
      let dadosEvento: Record<string, unknown> = acao === 'devolver' ? { motivo } : {}
      if (acao === 'registrarContestacao') {
        const itens = (Array.isArray(dados.itens) ? dados.itens : []) as { itemId: string; texto: string }[]
        const problema = erroNaContestacaoExterna(v, { recebidaEm: recebidaEm!, meio: dados.meio, itens })
        if (problema) return { ok: false, erro: problema }
        dadosEvento = {
          itens: itens.map((i) => ({ itemId: i.itemId, texto: i.texto.trim(), midiaIds: [] })),
          meio: dados.meio,
          recebidaEm: recebidaEm!.toISOString(),
          ...(dados.documentoId ? { documentoId: dados.documentoId } : {}),
        }
      }
      if (acao === 'publicarAdendo') {
        const numero = Math.max(0, ...v.adendos.map((x) => x.numero)) + 1
        nova = { ...nova, adendos: [...v.adendos, { id: novoId(), numero, publicadoEm: agora.toISOString(), correcoes: correcoes.map((c) => ({ ...c, justificativa: c.justificativa.trim() })) }] }
        dadosEvento = { numero }
      }
      if (acao === 'reenviarEmail') eventos.push(this.evento(nova, 'email_enviado', { prazoAte: nova.prazoAte }))
      else eventos.push(this.evento(nova, TIPO_EVENTO[acao]!, dadosEvento))
      if (acao === 'publicarAdendo') {
        // Como no publicar: sem e-mail no demo, o prazo do novo ciclo abre na hora.
        const e = transicionar(nova, 'registrarEmail', this.atorVistoria(), agora)
        if (e.ok) {
          nova = { ...nova, ...e.ciclo }
          eventos.push(this.evento(nova, 'email_enviado', { prazoAte: nova.prazoAte }))
        }
      }
      if (acao === 'publicar') {
        // O demo não manda e-mail: o «provedor aceitou» é imediato, e o prazo abre junto, como no envio real.
        const e = transicionar(nova, 'registrarEmail', this.atorVistoria(), agora)
        if (e.ok) {
          nova = { ...nova, ...e.ciclo }
          eventos.push(this.evento(nova, 'email_enviado', { prazoAte: nova.prazoAte }))
        }
        const d = this.armazem.ler()
        const m = loc.marcarVistoriaPublicada(this.estado(d), v.locacaoId, { tipo: v.tipo, vistoriaId: v.id, publicadaEm: nova.publicadaEm! }, this.ator(), this.agora())
        if (m.ok) this.armazem.gravar({ ...d, ...m.estado })
      }
      if (origem) {
        const gravada = this.gravarVistoria({ vistoria: nova, versao: versao + 1, eventos })
        if (!gravada.ok) return gravada
        const o = this.gravarVistoria(origem)
        return o.ok ? this.obterVistoriaSincrona(id) : o
      }
    }
    return this.gravarVistoria({ vistoria: nova, versao: versao + 1, eventos })
  }

  /**
   * Mídias fictícias, só para itens já avaliados: a revisão sem miniatura não mostra a proposta na apresentação
   * da demo. Determinísticas pelo id do item (0 a 3 por item, cerca de 1 item em 10 começa por um vídeo), para a
   * mesma vistoria mostrar as mesmas miniaturas a cada abertura. O demo não guarda arquivo: a URL é um desenho
   * gerado (`urlMidiaVistoria`), nunca foto real.
   */
  async midiasDaVistoria(id: string): Promise<Resultado<{ midias: MidiaDaVistoria[] }>> {
    const linha = this.vistorias.ler().find((x) => x.vistoria.id === id)
    if (!linha) return { ok: false, erro: MSG_VISTORIA_NAO_ENCONTRADA }
    const v = linha.vistoria
    const quando = v.publicadaEm ?? v.criadaEm
    const midias: MidiaDaVistoria[] = []
    for (const item of v.laudo.ambientes.flatMap((a) => a.itens)) {
      if (!item.estado) continue
      const h = hashDoId(item.id)
      const qtd = h % 4
      const comVideo = qtd > 0 && Math.floor(h / 4) % 10 === 0
      for (let n = 0; n < qtd; n++) {
        const video = comVideo && n === 0
        midias.push({
          id: `${item.id}:${n}`,
          vistoriaId: id,
          alvoTipo: 'item',
          alvoId: item.id,
          tipo: video ? 'video' : 'foto',
          mime: video ? 'video/mp4' : 'image/jpeg',
          tamanho: 0,
          sha256: null,
          capturadaEm: quando,
          recebidaEm: quando,
          confirmada: true,
        })
      }
    }
    return { ok: true, midias }
  }

  /**
   * Vídeo do demo também recebe o desenho (SVG), e não `null`: `null` faria o visualizador dizer «não foi
   * possível abrir», que é falha, e a demo precisa mostrar o caminho normal. O `<video>` não toca um SVG, então o
   * visualizador cai na própria mensagem de erro, que é honesta sobre o que a demo é.
   */
  private contadorUrls = 0
  async urlMidiaVistoria(id: string, midiaId: string): Promise<Resultado<{ url: string | null }>> {
    const linha = this.vistorias.ler().find((x) => x.vistoria.id === id)
    if (!linha) return { ok: false, erro: MSG_VISTORIA_NAO_ENCONTRADA }
    const itemId = midiaId.slice(0, midiaId.lastIndexOf(':'))
    const rotulo = numeracao(linha.vistoria.laudo).get(itemId) ?? '?'
    const nome = linha.vistoria.laudo.ambientes.flatMap((a) => a.itens).find((i) => i.id === itemId)?.nome ?? 'Item'
    // Fragmento distinto por chamada: sem ele uma renovação devolveria a mesma string e o visualizador não veria diferença.
    return { ok: true, url: `${desenhoDaDemo(rotulo, nome, hashDoId(midiaId))}#r${++this.contadorUrls}` }
  }

  // ---- Problema relatado (demo) ----------------------------------------------

  private memoriaOcorrencias?: ArmazemOcorrenciasDemo
  private get armazemOcorrencias(): ArmazemOcorrenciasDemo {
    return this.demo.ocorrencias ?? (this.memoriaOcorrencias ??= ((): ArmazemOcorrenciasDemo => {
      let lista: OcorrenciaDaGestao[] = []
      return { ler: () => lista, gravar: (l) => ((lista = l), true) }
    })())
  }

  /**
   * Lista vazia ganha um relato fictício numa locação em andamento, de preferência uma que já tenha saída (e,
   * sem saída, qualquer vistoria) no demo: é lá que a saída vai mostrá-lo ao lado da comparação. Semeia de novo se a lista esvaziar, o que no
   * demo só acontece num armazém novo: não há como apagar relato, nem no servidor.
   */
  private ocorrenciasDemo(): OcorrenciaDaGestao[] {
    const atual = this.armazemOcorrencias.ler()
    if (atual.length) return JSON.parse(JSON.stringify(atual)) as OcorrenciaDaGestao[]
    const vs = this.vistorias.ler().map((r) => r.vistoria)
    const comSaida = new Set(vs.filter((v) => v.tipo === 'saida').map((v) => v.locacaoId))
    const comVistoria = new Set(vs.map((v) => v.locacaoId))
    const emAndamento = this.armazem.ler().locacoes.filter((x) => !locacaoFinal(x.status) && !x.arquivado)
    const l = emAndamento.find((x) => comSaida.has(x.id)) ?? emAndamento.find((x) => comVistoria.has(x.id)) ?? emAndamento[0]
    if (!l) return []
    const semente: OcorrenciaDaGestao = {
      id: novoId(),
      locacaoId: l.id,
      imovel: { endereco: l.imovel },
      texto: TEXTO_OCORRENCIA_DEMO,
      autorNome: l.locatario.nome,
      criadaEm: new Date(Date.now() - 86_400_000).toISOString(),
      vistoEm: null,
      vistoPorNome: null,
      midias: [],
    }
    this.armazemOcorrencias.gravar([semente])
    return [semente]
  }

  async listarOcorrencias(filtro: FiltroOcorrencias = {}): Promise<Resultado<{ ocorrencias: OcorrenciaDaGestao[] }>> {
    const ocorrencias = this.ocorrenciasDemo()
      .filter((o) => (!filtro.locacaoId || o.locacaoId === filtro.locacaoId) && (!filtro.naoVistas || !o.vistoEm))
      .sort((a, b) => b.criadaEm.localeCompare(a.criadaEm))
    return { ok: true, ocorrencias }
  }

  async marcarOcorrenciaVista(id: string): Promise<Resultado<{ ocorrencia: OcorrenciaDaGestao }>> {
    const lista = this.ocorrenciasDemo()
    const o = lista.find((x) => x.id === id)
    if (!o) return { ok: false, erro: MSG_OCORRENCIA_NAO_ENCONTRADA }
    if (o.vistoEm) return { ok: true, ocorrencia: o }
    const vista = { ...o, vistoEm: new Date().toISOString(), vistoPorNome: this.ator().nome }
    return this.armazemOcorrencias.gravar(lista.map((x) => (x.id === id ? vista : x))) ? { ok: true, ocorrencia: vista } : { ok: false, erro: SEM_ESPACO }
  }

  async urlMidiaOcorrencia(): Promise<Resultado<{ url: string | null }>> {
    return { ok: true, url: null }
  }

  /**
   * O demo aceita a mídia e descarta os bytes (não guarda arquivo, como em `midiasDaVistoria`): o que ele
   * demonstra é a fila do aparelho esvaziando, com as mesmas recusas do servidor.
   */
  async enviarMidiaVistoria(m: MidiaLocal): Promise<RespostaFila> {
    if (this.demo.online?.() === false) return { ok: false, status: 0 }
    if (!this.vistorias.ler().some((x) => x.vistoria.id === m.vistoriaId)) return { ok: false, status: 404 }
    const a = this.aberta(m.vistoriaId)
    if ('erro' in a) return { ok: false, status: 409, motivo: 'locacao_encerrada' }
    if (a.r.vistoria.estado !== 'rascunho' && a.r.vistoria.estado !== 'devolvida') return { ok: false, status: 409, motivo: 'publicada' }
    return { ok: true }
  }

  async sincronizarLaudo(id: string, laudo: LaudoVistoria, versao: number): Promise<RespostaFila> {
    if (this.demo.online?.() === false) return { ok: false, status: 0 }
    const r = await this.gravarLaudo(id, laudo, versao)
    if (r.ok) return { ok: true, versao: r.vistoria.versao }
    // Mesmas recusas do servidor (`gravarLaudo` em server/utils/gestao-vistorias.ts), lidas da frase porque o
    // demo devolve `Resultado`. O 409 de versão vai sem motivo: é o conflito que o vistoriador resolve.
    if (r.conflito) return { ok: false, status: 409 }
    if (r.erro === MSG_VISTORIA_NAO_ENCONTRADA) return { ok: false, status: 404 }
    if (/encerrada/.test(r.erro)) return { ok: false, status: 409, motivo: 'locacao_encerrada' }
    if (/publicada/.test(r.erro)) return { ok: false, status: 409, motivo: 'publicada' }
    return { ok: false, status: 403, motivo: 'sem_direito' }
  }
}
