import type { NovoProcesso } from '../../domain/acoes'
import type { NovaLocacao, NovaLocacaoVigente } from '../../domain/acoes-locacao'
import { configuracoesPadrao, type ConfiguracoesGestao } from '../../domain/configuracoes'
import type { ConsultaFeita, ContaRedeBuscaVista, EntradaConsulta, Finalidade } from '../../domain/consulta'
import type { CategoriaDocumento, Corretor, Documento, Locacao, MatrizPermissoes, Perfil, Processo } from '../../domain/types'
import { type FiltroListaDocumentos, type PaginaDocumentos, queryDosDocumentos } from '../../domain/documentos'
import type { ResumoDashboard } from '../../domain/dashboard'
import type { RespostaFinanceiro, RespostaFinanceiroCobrancas } from '../../domain/financeiro'
import type { PaginaComContagens } from '../../domain/paginacao'
import { type ClienteGestao, ErroGestao, paraFalha, traduzirErro } from './clienteGestao'
import { ehMotivoRecusa, type Resposta as RespostaFila } from '../../domain/fila-vistoria'
import type { LaudoVistoria } from '../../domain/types'
import type { MidiaLocal } from './filaVistoriaIdb'
import type { AcaoNaTela, FiltroOcorrencias, MidiaDaVistoria, OcorrenciaDaGestao, ResumoVistoria, VistoriaDaSessao, Vistoriador } from '../../domain/vistoria-respostas'
import type { ArquivoGestao, DadosGestao, EscopoCarga, FiltroVistorias, GestaoRepository, Mudanca, NovaVistoria, Resultado, TipoAlvo } from './GestaoRepository'
import { subirParaUrlAssinada, type Subir } from '~~/shared/utils/upload-assinado'
import type { SiteLayout } from '~~/shared/models/site-layout'

/** Onde ficam as versões lidas (`useState`, compartilhado entre componentes): `venda:V-…` / `locacao:L-…`. */
export interface ArmazemVersoes {
  ler(chave: string): number | undefined
  gravar(chave: string, versao: number): void
}

export { subirParaUrlAssinada, type Subir } from '~~/shared/utils/upload-assinado'

const MIME_POR_EXTENSAO: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

const mimeDe = (a: ArquivoGestao): string => a.file?.type || MIME_POR_EXTENSAO[a.name.split('.').pop()?.toLowerCase() ?? ''] || 'application/octet-stream'

const FIN_VAZIO = { forma: 'À vista', financiado: 0, fgts: 0, proprios: 0 } as const

/**
 * Perfil sem `valores` recebe o processo SEM `pct`, `adiantamentos` e `fin` (o servidor recorta).
 * As telas leem esses campos sem checar, então entram vazios aqui — nunca inventados: a tela
 * de quem não vê valores não os mostra.
 */
export function normalizarProcesso(p: Partial<Processo> & Pick<Processo, 'id'>): Processo {
  return { pct: 0, adiantamentos: [], fin: { ...FIN_VAZIO }, ...p } as Processo
}

/** Idem para a locação: contrato e cobranças chegam sem valor, taxa e repasse. */
export function normalizarLocacao(l: Locacao): Locacao {
  return {
    ...l,
    ...(l.contrato && { contrato: { ...l.contrato, valor: l.contrato.valor ?? 0, taxaPct: l.contrato.taxaPct ?? 0 } }),
    cobrancas: (l.cobrancas ?? []).map((c) => ({ ...c, valor: c.valor ?? 0 })),
  }
}

/** O que a lista paginada pede ao servidor. */
export interface FiltroPagina {
  pagina: number
  q: string
  status: string
  /** Lista os arquivados (exige poder vê-los; o servidor repete a checagem). */
  arquivados?: boolean
}

const consultaDaPagina = (f: FiltroPagina, chaveArquivados: 'arquivados' | 'arquivadas') => ({ pagina: f.pagina, ...(f.arquivados ? { [chaveArquivados]: 1 } : {}), ...(f.q.trim() ? { q: f.q.trim() } : {}), ...(f.status ? { status: f.status } : {}) })

interface RespostaVenda {
  versao: number
  processo: Processo
}
interface RespostaLocacao {
  versao: number
  locacao: Locacao
}

const alvoParam = (tipo: TipoAlvo, id: string) => `${tipo}:${id}`

/**
 * `GestaoRepository` sobre `/api/gestao/**`. A regra (permissão, domínio, comissão, histórico) é
 * do servidor; aqui só: montar a chamada, guardar a `versao` de cada agregado para devolvê-la na
 * próxima ação, e traduzir o erro em `Falha` (409 → conflito, 422 → frase do domínio).
 */
export class HttpGestaoRepository implements GestaoRepository {
  constructor(
    private readonly api: ClienteGestao,
    private readonly versoes: ArmazemVersoes,
    private readonly perfil: () => Perfil | null,
    private readonly subir: Subir = subirParaUrlAssinada,
  ) {}

  private async tentar<T extends object>(fn: () => Promise<T>): Promise<({ ok: true } & T) | Extract<Resultado, { ok: false }>> {
    try {
      return { ok: true, ...(await fn()) }
    } catch (e) {
      return paraFalha(e)
    }
  }

  private guardarVenda(r: RespostaVenda): Processo {
    this.versoes.gravar(`venda:${r.processo.id}`, r.versao)
    return normalizarProcesso(r.processo)
  }

  private guardarLocacao(r: RespostaLocacao): Locacao {
    this.versoes.gravar(`locacao:${r.locacao.id}`, r.versao)
    return normalizarLocacao(r.locacao)
  }

  /**
   * Carrega só as fatias pedidas. `matrizAtual` é a que o store já tem: sem 'base' na lista, ela decide o
   * que o perfil pode ler (arquivados, configurações, consultas) sem outra ida ao servidor.
   * Cada fatia só aparece no retorno se foi buscada; o store mescla.
   */
  async carregarParcial(escopos: readonly EscopoCarga[], matrizAtual: MatrizPermissoes): Promise<Partial<DadosGestao>> {
    const quer = new Set(escopos)
    const out: Partial<DadosGestao> = {}
    const matriz = quer.has('base') ? (await this.api.get<{ matriz: MatrizPermissoes }>('/api/gestao/matriz')).matriz : matrizAtual
    if (quer.has('base')) out.matriz = matriz
    const perfil = this.perfil()
    const tem = (k: keyof MatrizPermissoes) => !!perfil && matriz[k]?.[perfil] === 'sim'
    const veArquivados = tem('arquivar') || tem('apagarDocs')

    const tarefas: Promise<void>[] = []
    if (quer.has('vendas')) {
      tarefas.push(Promise.all([
        this.api.get<RespostaVenda[]>('/api/gestao/vendas'),
        veArquivados ? this.api.get<RespostaVenda[]>('/api/gestao/vendas', { arquivados: 1 }) : Promise.resolve([] as RespostaVenda[]),
      ]).then(([a, b]) => { out.processos = [...a, ...b].map((r) => this.guardarVenda(r)) }))
    }
    if (quer.has('locacoes')) {
      tarefas.push(Promise.all([
        this.api.get<{ locacoes: RespostaLocacao[] }>('/api/gestao/locacoes'),
        veArquivados ? this.api.get<{ locacoes: RespostaLocacao[] }>('/api/gestao/locacoes', { arquivadas: 1 }) : Promise.resolve({ locacoes: [] as RespostaLocacao[] }),
      ]).then(([a, b]) => { out.locacoes = [...a.locacoes, ...b.locacoes].map((r) => this.guardarLocacao(r)) }))
    }
    if (quer.has('corretores')) tarefas.push(this.api.get<{ corretores: Corretor[] }>('/api/gestao/corretores').then((r) => { out.corretores = r.corretores }))
    if (quer.has('config')) {
      // Só o Dono lê as configurações (a tela também é só dele); os demais ficam com o padrão.
      tarefas.push((tem('admin') ? this.api.get<{ config: ConfiguracoesGestao }>('/api/gestao/configuracoes') : Promise.resolve({ config: configuracoesPadrao() })).then((r) => { out.config = r.config }))
    }
    if (quer.has('consultas')) {
      tarefas.push((tem('consulta') ? this.api.get<{ consultas: ConsultaFeita[] }>('/api/gestao/consultas') : Promise.resolve({ consultas: [] as ConsultaFeita[] })).then((r) => { out.consultas = r.consultas }))
    }
    await Promise.all(tarefas)
    return out
  }

  async carregar(): Promise<DadosGestao> {
    const { matriz } = await this.api.get<{ matriz: MatrizPermissoes }>('/api/gestao/matriz')
    const perfil = this.perfil()
    const tem = (k: keyof MatrizPermissoes) => !!perfil && matriz[k]?.[perfil] === 'sim'
    const veArquivados = tem('arquivar') || tem('apagarDocs')

    const [vendas, vendasArq, locacoes, locacoesArq, corretores, config, consultas] = await Promise.all([
      this.api.get<RespostaVenda[]>('/api/gestao/vendas'),
      veArquivados ? this.api.get<RespostaVenda[]>('/api/gestao/vendas', { arquivados: 1 }) : Promise.resolve([]),
      this.api.get<{ locacoes: RespostaLocacao[] }>('/api/gestao/locacoes'),
      veArquivados ? this.api.get<{ locacoes: RespostaLocacao[] }>('/api/gestao/locacoes', { arquivadas: 1 }) : Promise.resolve({ locacoes: [] }),
      this.api.get<{ corretores: Corretor[] }>('/api/gestao/corretores'),
      // Só o Dono lê as configurações (a tela também é só dele); os demais ficam com o padrão.
      tem('admin') ? this.api.get<{ config: ConfiguracoesGestao }>('/api/gestao/configuracoes') : Promise.resolve({ config: configuracoesPadrao() }),
      tem('consulta') ? this.api.get<{ consultas: ConsultaFeita[] }>('/api/gestao/consultas') : Promise.resolve({ consultas: [] }),
    ])

    return {
      processos: [...vendas, ...vendasArq].map((r) => this.guardarVenda(r)),
      locacoes: [...locacoes.locacoes, ...locacoesArq.locacoes].map((r) => this.guardarLocacao(r)),
      // Não há listagem global: os documentos vêm por processo (`documentosDoAlvo`) quando a tela os pede.
      documentos: [],
      matriz,
      config: config.config,
      consultas: consultas.consultas,
      corretores: corretores.corretores,
    }
  }

  /** Totais calculados no servidor sobre TODOS os contratos do escopo (a lista do store tem só os 200 mais recentes). */
  financeiro(competencia: string): Promise<RespostaFinanceiro | RespostaFinanceiroCobrancas> {
    return this.api.get<RespostaFinanceiro | RespostaFinanceiroCobrancas>('/api/gestao/financeiro', competencia ? { competencia } : undefined)
  }

  dashboard(): Promise<ResumoDashboard & { truncado: boolean }> {
    return this.api.get<ResumoDashboard & { truncado: boolean }>('/api/gestao/dashboard')
  }

  /**
   * Uma página da lista de vendas, filtrada NO SERVIDOR: a tela só tem as 24 da página, não a carteira
   * inteira. Falha sobe (a tela mostra «tentar de novo»), como em `carregar`. `q` e `status` vazios não vão.
   */
  /** Uma página da tela Documentos (abas, categoria, busca), filtrada no servidor. */
  paginaDocumentos(f: FiltroListaDocumentos): Promise<PaginaDocumentos> {
    return this.api.get<PaginaDocumentos>('/api/gestao/documentos/pagina', queryDosDocumentos(f))
  }

  async paginaVendas(f: FiltroPagina): Promise<PaginaComContagens<Processo>> {
    const r = await this.api.get<PaginaComContagens<RespostaVenda>>('/api/gestao/vendas', consultaDaPagina(f, 'arquivados'))
    return { ...r, itens: r.itens.map((i) => this.guardarVenda(i)) }
  }

  async paginaLocacoes(f: FiltroPagina): Promise<PaginaComContagens<Locacao>> {
    const r = await this.api.get<PaginaComContagens<RespostaLocacao>>('/api/gestao/locacoes', consultaDaPagina(f, 'arquivadas'))
    return { ...r, itens: r.itens.map((i) => this.guardarLocacao(i)) }
  }

  abrirVenda(d: NovoProcesso): Promise<Resultado<Mudanca>> {
    // `pct` não vai: a comissão padrão é a das configurações, lida no servidor.
    const corpo = { imovel: d.imovel, imovelId: d.imovelId, vendedor: d.vendedor, comprador: d.comprador, corretorId: d.corretorId, captadorId: d.captadorId }
    return this.tentar(async () => ({ processo: this.guardarVenda(await this.api.post<RespostaVenda>('/api/gestao/vendas', corpo)) }))
  }

  abrirLocacao(d: NovaLocacao): Promise<Resultado<Mudanca>> {
    const corpo = { locador: d.locador, locatario: d.locatario, imovelId: d.imovelId, imovel: d.imovel, corretorId: d.corretorId }
    return this.tentar(async () => ({ locacao: this.guardarLocacao(await this.api.post<RespostaLocacao>('/api/gestao/locacoes', corpo)) }))
  }

  abrirLocacaoVigente(d: NovaLocacaoVigente): Promise<Resultado<Mudanca>> {
    const corpo = { locador: d.locador, locatario: d.locatario, imovelId: d.imovelId, imovel: d.imovel, corretorId: d.corretorId, contrato: d.contrato, ...(d.garantia && { garantia: d.garantia }) }
    return this.tentar(async () => ({ locacao: this.guardarLocacao(await this.api.post<RespostaLocacao>('/api/gestao/locacoes/vigente', corpo)) }))
  }

  executar(tipo: TipoAlvo, id: string, acao: string, dados: unknown = {}): Promise<Resultado<Mudanca>> {
    return this.tentar(async () => {
      let versao: number | undefined = this.versoes.ler(`${tipo}:${id}`)
      if (versao === undefined) {
        // Contrato que a tela nunca leu por inteiro (ex.: pagar pela fila do Financeiro, que só traz as linhas):
        // sem a versão o servidor recusa («expected number, received undefined»). Lê agora e age sobre ela.
        const base = `/api/gestao/${tipo === 'venda' ? 'vendas' : 'locacoes'}/${encodeURIComponent(id)}`
        const lido = await this.api.get<{ versao: number } & (RespostaVenda | RespostaLocacao)>(base)
        if (tipo === 'venda') this.guardarVenda(lido as RespostaVenda)
        else this.guardarLocacao(lido as RespostaLocacao)
        versao = lido.versao
      }
      if (tipo === 'venda') {
        // O servidor exige a `versao` que a tela leu (sem ela, 422; defasada, 409), nos dois tipos.
        const r = await this.api.post<RespostaVenda>(`/api/gestao/vendas/${encodeURIComponent(id)}/acoes`, { acao, dados, versao })
        return { processo: this.guardarVenda(r) }
      }
      const r = await this.api.post<RespostaLocacao>(`/api/gestao/locacoes/${encodeURIComponent(id)}/acoes`, { acao, dados, versao })
      return { locacao: this.guardarLocacao(r) }
    })
  }

  recarregar(tipo: TipoAlvo, id: string): Promise<Resultado<Mudanca>> {
    return this.tentar(async () =>
      tipo === 'venda'
        ? { processo: this.guardarVenda(await this.api.get<RespostaVenda>(`/api/gestao/vendas/${encodeURIComponent(id)}`)) }
        : { locacao: this.guardarLocacao(await this.api.get<RespostaLocacao>(`/api/gestao/locacoes/${encodeURIComponent(id)}`)) },
    )
  }

  async documentosDoAlvo(tipo: TipoAlvo, id: string): Promise<Documento[]> {
    return this.api.get<Documento[]>('/api/gestao/documentos', { alvo: alvoParam(tipo, id) })
  }

  async lixeira(): Promise<Documento[]> {
    return this.api.get<Documento[]>('/api/gestao/documentos/lixeira')
  }

  /**
   * Três passos, o do meio direto no Storage (o corpo da função da Vercel não passa de 4,5 MB):
   * 1) o servidor valida o DECLARADO e devolve a URL assinada; 2) o arquivo sobe; 3) o servidor
   * abre o objeto, confere o formato pelos primeiros bytes e só então grava a versão.
   * Sem o passo 3 o documento fica «pendente» e invisível nas listas.
   */
  /**
   * O servidor liga/desliga `pdf` do processo ao confirmar, apagar ou restaurar um documento da
   * categoria `venda`, e sobe a `versao` dele. Sem reler, a versão guardada fica velha e a PRÓXIMA
   * ação do usuário no processo tomaria 409 sem ninguém ter mexido nele.
   * Só relê nesse caso (um GET a mais só onde a versão de fato mudou). Se a leitura falhar o
   * documento já foi aceito: seguimos sem o processo, e um 409 futuro cai no «recarregar» do store.
   */
  private async comProcessoAtualizado(documento: Documento): Promise<Mudanca> {
    // Id de venda é `V-AAAA-NNNN` (locação é `L-…`): o documento só traz `processoId`, não o tipo.
    if (documento.categoria !== 'venda' || !documento.processoId.startsWith('V-')) return { documento }
    try {
      const r = await this.api.get<RespostaVenda>(`/api/gestao/vendas/${encodeURIComponent(documento.processoId)}`)
      return { documento, processo: this.guardarVenda(r) }
    } catch {
      return { documento }
    }
  }

  private async enviar(corpo: Record<string, unknown>, arquivo: ArquivoGestao): Promise<Documento> {
    if (!arquivo.file) throw new ErroGestao('Escolha um arquivo.', 422)
    const ini = await this.api.post<{ documentoId: string; uploadUrl: string }>('/api/gestao/documentos/upload', {
      ...corpo,
      nome: arquivo.name,
      tamanho: arquivo.size,
      mime: mimeDe(arquivo),
    })
    try {
      await this.subir(ini.uploadUrl, arquivo.file, mimeDe(arquivo))
    } catch {
      throw new ErroGestao('Não foi possível enviar o arquivo. Tente de novo.', 502)
    }
    return this.api.post<Documento>(`/api/gestao/documentos/${ini.documentoId}/confirmar`)
  }

  enviarDocumento(alvo: { tipo: TipoAlvo; id: string }, arquivo: ArquivoGestao, extra: { categoria: CategoriaDocumento; requisito?: string }): Promise<Resultado<Mudanca>> {
    return this.tentar(async () =>
      this.comProcessoAtualizado(await this.enviar({ alvo: alvoParam(alvo.tipo, alvo.id), categoria: extra.categoria, ...(extra.requisito && { requisito: extra.requisito }) }, arquivo)),
    )
  }

  novaVersaoDocumento(doc: Documento, tipo: TipoAlvo, arquivo: ArquivoGestao): Promise<Resultado<Mudanca>> {
    return this.tentar(async () => this.comProcessoAtualizado(await this.enviar({ alvo: alvoParam(tipo, doc.processoId), documentoId: doc.id }, arquivo)))
  }

  private sobre(doc: Documento, rota: 'conferir' | 'apagar' | 'restaurar'): Promise<Resultado<Mudanca>> {
    return this.tentar(async () => {
      const novo = await this.api.post<Documento>(`/api/gestao/documentos/${doc.id}/${rota}`)
      // Conferir não mexe na marca; apagar e restaurar, sim.
      return rota === 'conferir' ? { documento: novo } : this.comProcessoAtualizado(novo)
    })
  }
  conferirDocumento(doc: Documento) {
    return this.sobre(doc, 'conferir')
  }
  apagarDocumento(doc: Documento) {
    return this.sobre(doc, 'apagar')
  }
  restaurarDocumento(doc: Documento) {
    return this.sobre(doc, 'restaurar')
  }

  alterarVisibilidadeDocumento(doc: Documento, visivel: boolean): Promise<Resultado<Mudanca>> {
    // O servidor devolve o documento já com `visivelCliente`; não mexe em processo, então não há o que reler.
    return this.tentar(async () => ({ documento: await this.api.post<Documento>(`/api/gestao/documentos/${encodeURIComponent(doc.id)}/visibilidade`, { visivel }) }))
  }

  baixarDocumento(doc: Documento): Promise<Resultado<{ url: string | null }>> {
    return this.tentar(async () => ({ url: (await this.api.get<{ url: string }>(`/api/gestao/documentos/${doc.id}/download`)).url }))
  }

  salvarMatriz(matriz: MatrizPermissoes) {
    return this.tentar(() => this.api.put<{ matriz: MatrizPermissoes }>('/api/gestao/matriz', { matriz }))
  }

  salvarConfig(config: ConfiguracoesGestao) {
    return this.tentar(() => this.api.put<{ config: ConfiguracoesGestao }>('/api/gestao/configuracoes', { config }))
  }

  salvarLayoutSite(siteLayout: SiteLayout) {
    return this.tentar(() => this.api.put<{ siteLayout: SiteLayout }>('/api/gestao/site-layout', { siteLayout }))
  }

  consultar(entrada: EntradaConsulta) {
    return this.tentarConsulta(() => this.api.post<{ consulta: ConsultaFeita }>('/api/gestao/consultas', entrada))
  }

  reutilizarConsulta(id: string, p: { finalidade: Finalidade; contratoId: string | null }) {
    return this.tentarConsulta(() => this.api.post<{ consulta: ConsultaFeita }>(`/api/gestao/consultas/${encodeURIComponent(id)}/reutilizar`, p))
  }

  lerContaConsulta() {
    return this.tentar(() => this.api.get<{ conta: ContaRedeBuscaVista | null }>('/api/gestao/consulta-conta'))
  }

  salvarContaConsulta(c: { login: string; senha?: string }) {
    return this.tentar(() => this.api.put<{ conta: ContaRedeBuscaVista }>('/api/gestao/consulta-conta', c))
  }

  removerContaConsulta() {
    return this.tentar(async () => {
      await this.api.del('/api/gestao/consulta-conta')
      return {}
    })
  }

  /**
   * A consulta usa 409 para «já consultado» (com a consulta existente, que a tela oferece
   * reaproveitar) e para «consulta em andamento». `paraFalha` trocaria as duas pela frase de
   * versão («alterado por outra pessoa, recarregue») e perderia a consulta existente — e a
   * pessoa, sem a opção de reaproveitar, pagaria outra.
   */
  private async tentarConsulta<T extends object>(fn: () => Promise<T>): Promise<Resultado<T>> {
    try {
      return { ok: true, ...(await fn()) }
    } catch (e) {
      const t = traduzirErro(e)
      if (t.status === 409) return { ok: false, erro: t.message, ...(t.extra.consultaExistente && { consultaExistente: t.extra.consultaExistente }) }
      return paraFalha(e)
    }
  }

  /**
   * O servidor de vistorias usa 409 também para «publicada não muda», «locação encerrada» e «inquilino sem
   * acesso». `paraFalha` trata todo 409 como versão e trocaria essas frases por «alterado por outra pessoa»,
   * mandando recarregar quem precisa é ativar a Área do Cliente. Só o 409 de versão (o texto diz «alterada»)
   * vira conflito aqui.
   */
  private async tentarVistoria<T extends object>(fn: () => Promise<T>): Promise<Resultado<T>> {
    try {
      return { ok: true, ...(await fn()) }
    } catch (e) {
      const t = traduzirErro(e)
      if (t.status === 409 && !/alterad[oa]/i.test(t.message)) return { ok: false, erro: t.message, ...(t.extra.motivo !== undefined && { motivo: t.extra.motivo }) }
      return paraFalha(e)
    }
  }

  private rotaVistoria(id: string, resto = '') {
    return `/api/gestao/vistorias/${encodeURIComponent(id)}${resto}`
  }

  listarVistorias(filtro: FiltroVistorias = {}) {
    return this.tentarVistoria(async () => ({ vistorias: await this.api.get<ResumoVistoria[]>('/api/gestao/vistorias', { ...filtro }) }))
  }

  obterVistoria(id: string) {
    return this.tentarVistoria(async () => ({ vistoria: await this.api.get<VistoriaDaSessao>(this.rotaVistoria(id)) }))
  }

  criarVistoria(dados: NovaVistoria) {
    return this.tentarVistoria(async () => ({ vistoria: await this.api.post<VistoriaDaSessao>('/api/gestao/vistorias', dados) }))
  }

  gravarLaudo(id: string, laudo: LaudoVistoria, versao: number) {
    return this.tentarVistoria(async () => ({ vistoria: await this.api.put<VistoriaDaSessao>(this.rotaVistoria(id, '/laudo'), { laudo, versao }) }))
  }

  acaoVistoria(id: string, acao: AcaoNaTela, versao: number, dados: Record<string, unknown> = {}) {
    return this.tentarVistoria(async () => ({ vistoria: await this.api.post<VistoriaDaSessao>(this.rotaVistoria(id, '/acoes'), { acao, versao, dados }) }))
  }

  listarVistoriadores() {
    return this.tentarVistoria(async () => ({ vistoriadores: await this.api.get<Vistoriador[]>('/api/gestao/vistorias/vistoriadores') }))
  }

  midiasDaVistoria(id: string) {
    return this.tentarVistoria(async () => ({ midias: await this.api.get<MidiaDaVistoria[]>(this.rotaVistoria(id, '/midias')) }))
  }

  /** Erro do `$fetch` para a fila: status e motivo, sem frase. Motivo fora da lista fechada não é definitivo. */
  private async respostaDaFila(fn: () => Promise<{ versao?: number } | void>): Promise<RespostaFila> {
    try {
      const r = await fn()
      return r?.versao !== undefined ? { ok: true, versao: r.versao } : { ok: true }
    } catch (e) {
      const t = traduzirErro(e)
      return ehMotivoRecusa(t.extra.motivo) ? { ok: false, status: t.status, motivo: t.extra.motivo } : { ok: false, status: t.status }
    }
  }

  enviarMidiaVistoria(m: MidiaLocal) {
    return this.respostaDaFila(async () => {
      const inicio = await this.api.post<{ jaConfirmada: boolean; uploadUrl?: string }>(this.rotaVistoria(m.vistoriaId, '/midias'), {
        id: m.midiaId,
        alvoTipo: 'item',
        alvoId: m.alvoId,
        tipo: m.tipo,
        mime: m.mime,
        tamanho: m.bytes.byteLength,
        capturadaEm: m.capturadaEm,
      })
      if (inicio.jaConfirmada) return
      try {
        await this.subir(inicio.uploadUrl!, new Blob([m.bytes], { type: m.mime }), m.mime)
      } catch {
        // Confirma mesmo assim. O Storage recusa caminho já ocupado (sem upsert, de propósito no servidor), e
        // isso acontece quando o upload anterior chegou e a resposta se perdeu: o arquivo está lá. Se não está,
        // a confirmação responde 422 sem motivo, e a fila tenta de novo, que é o certo para os dois casos.
      }
      await this.api.post(this.rotaVistoria(m.vistoriaId, `/midias/${encodeURIComponent(m.midiaId)}/confirmar`))
    })
  }

  sincronizarLaudo(id: string, laudo: LaudoVistoria, versao: number) {
    return this.respostaDaFila(async () => ({ versao: (await this.api.put<VistoriaDaSessao>(this.rotaVistoria(id, '/laudo'), { laudo, versao })).versao }))
  }

  urlMidiaVistoria(id: string, midiaId: string) {
    return this.tentarVistoria(async () => ({ url: (await this.api.get<{ url: string }>(this.rotaVistoria(id, `/midias/${encodeURIComponent(midiaId)}`))).url }))
  }

  private rotaOcorrencia(id: string, resto = '') {
    return `/api/gestao/vistorias/ocorrencias/${encodeURIComponent(id)}${resto}`
  }

  listarOcorrencias(filtro: FiltroOcorrencias = {}) {
    // `naoVistas: false` iria na query como «false», que o servidor ignora; omitir é o mesmo e não engana quem lê o log.
    const q = { ...(filtro.locacaoId && { locacaoId: filtro.locacaoId }), ...(filtro.naoVistas && { naoVistas: '1' }) }
    return this.tentarVistoria(async () => ({ ocorrencias: await this.api.get<OcorrenciaDaGestao[]>('/api/gestao/vistorias/ocorrencias', q) }))
  }

  marcarOcorrenciaVista(id: string) {
    return this.tentarVistoria(async () => ({ ocorrencia: await this.api.post<OcorrenciaDaGestao>(this.rotaOcorrencia(id, '/visto')) }))
  }

  urlMidiaOcorrencia(id: string, midiaId: string) {
    return this.tentarVistoria(async () => ({ url: (await this.api.get<{ url: string }>(this.rotaOcorrencia(id, `/midias/${encodeURIComponent(midiaId)}`))).url }))
  }
}
