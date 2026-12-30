import type { NovoProcesso } from '../../domain/acoes'
import type { NovaLocacao, NovaLocacaoVigente } from '../../domain/acoes-locacao'
import type { ConfiguracoesGestao } from '../../domain/configuracoes'
import type { SiteLayout } from '~~/shared/models/site-layout'
import type { ConsultaFeita, ContaRedeBuscaVista, EntradaConsulta, Finalidade } from '../../domain/consulta'
import type { CategoriaDocumento, Corretor, Documento, EstadoVistoria, LaudoVistoria, Locacao, MatrizPermissoes, Processo, TipoVistoria } from '../../domain/types'
import type { Resposta as RespostaFila } from '../../domain/fila-vistoria'
import type { MidiaLocal } from './filaVistoriaIdb'
import type { AcaoNaTela, FiltroOcorrencias, MidiaDaVistoria, OcorrenciaDaGestao, ResumoVistoria, VistoriaDaSessao, Vistoriador } from '../../domain/vistoria-respostas'
import type { Falha } from './clienteGestao'

export type { Falha } from './clienteGestao'

export type Resultado<T extends object = object> = ({ ok: true } & T) | Falha

export type TipoAlvo = 'venda' | 'locacao'

/**
 * Fatias do carregamento em `http`. Cada tela pede só as que usa: abrir o painel disparava 9 requisições
 * (matriz, vendas, locações e seus arquivados, corretores, configurações, consultas, imóveis) mesmo
 * quando a aba precisava de uma. `mock` ignora: lê tudo do armazém local, sem custo de rede.
 */
export type EscopoCarga = 'base' | 'corretores' | 'vendas' | 'locacoes' | 'imoveis' | 'config' | 'consultas'
export const ESCOPOS_TODOS: readonly EscopoCarga[] = ['base', 'corretores', 'vendas', 'locacoes', 'imoveis', 'config', 'consultas']

/** Tudo que a tela lê. Em `http`, `documentos` vem vazio: carrega por processo (`documentosDoAlvo`). */
export interface DadosGestao {
  processos: Processo[]
  locacoes: Locacao[]
  documentos: Documento[]
  matriz: MatrizPermissoes
  config: ConfiguracoesGestao
  consultas: ConsultaFeita[]
  corretores: Corretor[]
}

/** O que uma ação mudou. O store troca só estes agregados; nada de recarregar a lista. */
export interface Mudanca {
  processo?: Processo
  locacao?: Locacao
  documento?: Documento
}

/** Arquivo escolhido. Em `mock` basta nome e tamanho (o demo não guarda binário); em `http` o `file` sobe de verdade. */
export interface ArquivoGestao {
  name: string
  size: number
  file?: File
}

/**
 * Contrato dos dados do /gestao (vendas, locações, documentos, matriz, configurações, consulta).
 * `MockGestaoRepository` roda o domínio puro sobre o localStorage; `HttpGestaoRepository` fala com
 * `/api/gestao/**`. Permissão NÃO mora aqui: o store checa antes, e o servidor repete.
 *
 * `executar` recebe o NOME da ação (a mesma chave que o servidor despacha) e `dados`; ator e data
 * são da implementação (mock: sessão; http: servidor).
 */
export interface GestaoRepository {
  carregar(): Promise<DadosGestao>
  abrirVenda(dados: NovoProcesso): Promise<Resultado<Mudanca>>
  abrirLocacao(dados: NovaLocacao): Promise<Resultado<Mudanca>>
  /** Contrato que já corria antes do sistema: nasce Ativa, com as etapas 2 a 6 dispensadas. */
  abrirLocacaoVigente(dados: NovaLocacaoVigente): Promise<Resultado<Mudanca>>
  executar(tipo: TipoAlvo, id: string, acao: string, dados?: unknown): Promise<Resultado<Mudanca>>
  /** Relê um agregado (depois de um 409). */
  recarregar(tipo: TipoAlvo, id: string): Promise<Resultado<Mudanca>>

  documentosDoAlvo(tipo: TipoAlvo, id: string): Promise<Documento[]>
  lixeira(): Promise<Documento[]>
  enviarDocumento(alvo: { tipo: TipoAlvo; id: string }, arquivo: ArquivoGestao, extra: { categoria: CategoriaDocumento; requisito?: string }): Promise<Resultado<Mudanca>>
  novaVersaoDocumento(doc: Documento, tipo: TipoAlvo, arquivo: ArquivoGestao): Promise<Resultado<Mudanca>>
  conferirDocumento(doc: Documento): Promise<Resultado<Mudanca>>
  apagarDocumento(doc: Documento): Promise<Resultado<Mudanca>>
  restaurarDocumento(doc: Documento): Promise<Resultado<Mudanca>>
  /** Liga/desliga o documento da locação na Área do Cliente. */
  alterarVisibilidadeDocumento(doc: Documento, visivel: boolean): Promise<Resultado<Mudanca>>
  /** `http`: URL assinada de 60 s. `mock`: sem URL (o demo não tem arquivo). */
  baixarDocumento(doc: Documento): Promise<Resultado<{ url: string | null }>>

  salvarMatriz(matriz: MatrizPermissoes): Promise<Resultado<{ matriz: MatrizPermissoes }>>
  salvarConfig(config: ConfiguracoesGestao): Promise<Resultado<{ config: ConfiguracoesGestao }>>
  /** Layout do site público (`tenants.site_layout`). `mock`: só confirma; o site do demo não lê o localStorage. */
  salvarLayoutSite(siteLayout: SiteLayout): Promise<Resultado<{ siteLayout: SiteLayout }>>
  /** Falha com `consultaExistente` = já consultado em 6 meses: a tela oferece reaproveitar ou `confirmarNova`. */
  consultar(entrada: EntradaConsulta): Promise<Resultado<{ consulta: ConsultaFeita }>>
  /** «Usar a consulta já feita»: não chama a Rede Busca nem cobra; registra a finalidade nova. */
  reutilizarConsulta(id: string, p: { finalidade: Finalidade; contratoId: string | null }): Promise<Resultado<{ consulta: ConsultaFeita }>>
  /** Login da Rede Busca da imobiliária (sem a senha). Só `admin`. */
  lerContaConsulta(): Promise<Resultado<{ conta: ContaRedeBuscaVista | null }>>
  /** Senha vazia/ausente mantém a atual. */
  salvarContaConsulta(c: { login: string; senha?: string }): Promise<Resultado<{ conta: ContaRedeBuscaVista }>>
  removerContaConsulta(): Promise<Resultado>

  // Vistorias (spec 2026-12-02). Não passam pelo `carregar`: a vistoria tem tabela própria e o vistoriador
  // não lê nenhuma das fatias. A `versao` vem na própria vistoria e volta na escrita (409 se outro gravou).
  listarVistorias(filtro?: FiltroVistorias): Promise<Resultado<{ vistorias: ResumoVistoria[] }>>
  obterVistoria(id: string): Promise<Resultado<{ vistoria: VistoriaDaSessao }>>
  criarVistoria(dados: NovaVistoria): Promise<Resultado<{ vistoria: VistoriaDaSessao }>>
  gravarLaudo(id: string, laudo: LaudoVistoria, versao: number): Promise<Resultado<{ vistoria: VistoriaDaSessao }>>
  acaoVistoria(id: string, acao: AcaoNaTela, versao: number, dados?: Record<string, unknown>): Promise<Resultado<{ vistoria: VistoriaDaSessao }>>
  listarVistoriadores(): Promise<Resultado<{ vistoriadores: Vistoriador[] }>>
  midiasDaVistoria(id: string): Promise<Resultado<{ midias: MidiaDaVistoria[] }>>
  /** `http`: URL assinada de 60 s. `mock`: sem URL (o demo não guarda arquivo). */
  urlMidiaVistoria(id: string, midiaId: string): Promise<Resultado<{ url: string | null }>>
  /**
   * Envio da fila do aparelho (`useFilaVistoria`). Resposta CRUA, com status e `data.motivo`, e não a frase
   * traduzida de `Resultado`: é por eles que a fila decide entre tentar de novo e reter a cópia.
   */
  enviarMidiaVistoria(m: MidiaLocal): Promise<RespostaFila>
  sincronizarLaudo(id: string, laudo: LaudoVistoria, versao: number): Promise<RespostaFila>

  // Problema relatado pelo inquilino (a goteira). Só a gestão lê: o vistoriador recebe 403 do servidor.
  listarOcorrencias(filtro?: FiltroOcorrencias): Promise<Resultado<{ ocorrencias: OcorrenciaDaGestao[] }>>
  /** Idempotente: marcado uma vez, o segundo pedido devolve quem viu primeiro. */
  marcarOcorrenciaVista(id: string): Promise<Resultado<{ ocorrencia: OcorrenciaDaGestao }>>
  /** `http`: URL assinada de 60 s. `mock`: sem URL (o demo não guarda arquivo). */
  urlMidiaOcorrencia(id: string, midiaId: string): Promise<Resultado<{ url: string | null }>>
}

export interface FiltroVistorias {
  estado?: EstadoVistoria
  locacaoId?: string
}

export interface NovaVistoria {
  locacaoId: string
  tipo: TipoVistoria
  vistoriadorId: string
  /** Contestada que esta nova vistoria refaz em campo; publicada a nova, a original vira `substituida`. */
  origemId?: string
}

/** Onde o mock guarda os dados. `gravar` devolve `false` quando não coube (localStorage cheio). */
export interface ArmazemGestao {
  ler(): DadosGestao
  gravar(dados: DadosGestao): boolean
  /** Dados do localStorage, ou `null` se não há (ou estão corrompidos). */
  lerPersistido(): DadosGestao | null
  limparPersistido(): void
}
