import type { MidiaLocal } from '../services/filaVistoriaIdb'
import { ESCOPOS_TODOS, type EscopoCarga } from '../services/GestaoRepository'
import { agora, type Estado, type NovoProcesso } from '../../domain/acoes'
import type { NovaLocacao, NovaLocacaoVigente } from '../../domain/acoes-locacao'
import { configuracoesPadrao, encargosDaConfig, type ConfiguracoesGestao } from '../../domain/configuracoes'
import type { ConsultaFeita, EntradaConsulta, Finalidade } from '../../domain/consulta'
import { type FiltroListaDocumentos, paginarDocumentos, type PaginaDocumentos, validarArquivo } from '../../domain/documentos'
import { capacidades, locacoesArquivadas, locacoesVisiveis as filtrarLocacoesVisiveis, matrizComPadrao, matrizPadrao, processosArquivados, processosVisiveis } from '../../domain/permissions'
import { imoveisSeed, situacaoImovel, type ImovelGestao } from '../../domain/imoveis'
import { permissoesImovel, podeExcluirImovel, type NovoImovel, type PermissoesImovel, type ResultadoImovel } from '../../domain/imoveis-acoes'
import type { FotoNova } from '../../domain/imoveis-fotos'
import type { PropertyStatus } from '~~/shared/models/property'
import type { SiteLayout } from '~~/shared/models/site-layout'
import { migrarEntradaLegada } from '../../domain/acoes-processo'
import { locacoesSeed } from '../../domain/locacao-seed'
import { CORRETORES, documentosSeedCompleto, processosSeed } from '../../domain/seed'
import { hojeISO } from '../../domain/avisos-locacao'
import { agoraBrasilData } from '../../domain/periodo'
import { resumoDashboard, type ResumoDashboard } from '../../domain/dashboard'
import { filaCobrancas } from '../../domain/fila-cobrancas'
import { competenciasDisponiveis, pendenciasFinanceiras, type RespostaFinanceiro, type RespostaFinanceiroCobrancas, resumoLocacoes, resumoVendas } from '../../domain/financeiro'
import { filtrarLocacoes } from '../../domain/filtro-locacao'
import { filtrarProcessos } from '../../domain/filtro'
import { contarPorStatus, paginar, type PaginaComContagens } from '../../domain/paginacao'
import { STATUS_VENDA } from '../../domain/status'
import { STATUS_LOCACAO } from '../../domain/locacao-status'
import type { CategoriaDocumento, Corretor, Documento, Locacao, MatrizPermissoes, Processo } from '../../domain/types'
import { acessosDaLocacao, novoVinculo, type AcessoPortal, type PessoaRefPortal, type ResultadoLiberacaoPortal, type VinculoDemo } from '../../domain/portal-acesso'
import { paraFalha, type Falha } from '../services/clienteGestao'
import { type FiltroPagina, HttpGestaoRepository } from '../services/HttpGestaoRepository'
import { HttpImoveisRepository } from '../services/HttpImoveisRepository'
import { paginaDeImoveis as paginarImoveisEmMemoria, type FiltroListaImoveis, type PaginaImoveis } from '../../domain/imoveis-lista'
import type { ArmazemGestao, ArquivoGestao, DadosGestao, GestaoRepository, Mudanca, Resultado, TipoAlvo } from '../services/GestaoRepository'
import type { ImoveisRepository } from '../services/ImoveisRepository'
import { MockGestaoRepository, type VistoriaDemo } from '../services/MockGestaoRepository'
import type { FiltroVistorias, NovaVistoria } from '../services/GestaoRepository'
import type { LaudoVistoria } from '../../domain/types'
import type { AcaoNaTela, FiltroOcorrencias, OcorrenciaDaGestao } from '../../domain/vistoria-respostas'
import { MockImoveisRepository } from '../services/MockImoveisRepository'

// v5: o imóvel ganhou os campos do catálogo (preço, bairro, fotos, corretor vendedor…); o v4 guardado
// traria o cadastro de 6 campos. (v4: o seed da locação passou a ser ancorado em «hoje».)
const CHAVE = 'gestao-demo-v5'
/** Vistorias do demo à parte: têm laudo inteiro e não entram no blob do painel, que já beira o limite com fotos. */
const CHAVE_VISTORIAS = 'gestao-vistorias-demo-v1'

/** Quantos processos a página «Documentos» carrega em `http` (não há listagem global; é uma chamada por processo). */
const LIMITE_DOCUMENTOS_GLOBAIS = 50
const PARALELO_DOCUMENTOS = 6

interface Guardado extends Estado {
  matriz: MatrizPermissoes
  /** ausente em estado guardado antes das Configurações: cai no padrão */
  config?: ConfiguracoesGestao
  /** ausente em estado guardado antes da Consulta cadastral */
  consultas?: ConsultaFeita[]
  /** ausente em estado guardado antes do cadastro de Imóveis */
  imoveis?: ImovelGestao[]
}

const trocarOuPor = <T extends { id: string }>(lista: T[], novo: T): T[] =>
  lista.some((x) => x.id === novo.id) ? lista.map((x) => (x.id === novo.id ? novo : x)) : [novo, ...lista]

/**
 * Dados do painel. Delega ao repository escolhido por `NUXT_PUBLIC_GESTAO_BACKEND`:
 * `mock` (padrão) roda o domínio puro sobre o localStorage; `http` fala com `/api/gestao/**`,
 * onde a regra roda no servidor. A tela chama o mesmo `executar(...)` nos dois.
 *
 * Mock: parte dos GETs do `mocker-nuxt` e guarda as mutações no cliente — o mocker não tem
 * estado. Se o mock não responde, cai no seed local (ver `MockGestaoRepository`).
 */
export function useGestaoStore() {
  const http = useGestaoHttp()
  const estado = useState<Estado>('gestao:estado', () => ({ processos: [], documentos: [], locacoes: [] }))
  const matriz = useState<MatrizPermissoes>('gestao:matriz', () => matrizPadrao())
  const config = useState<ConfiguracoesGestao>('gestao:config', () => configuracoesPadrao(useTenant().value?.name))
  const consultas = useState<ConsultaFeita[]>('gestao:consultas', () => [])
  const imoveis = useState<ImovelGestao[]>('gestao:imoveis', () => [])
  const corretores = useState<Corretor[]>('gestao:corretores', () => CORRETORES)
  const versoes = useState<Record<string, number>>('gestao:versoes', () => ({}))
  const carregado = useState<boolean>('gestao:carregado', () => false)
  const erroCarga = useState<string>('gestao:erro-carga', () => '')
  const { sessao } = useGestaoSessao()

  /** `false` quando não coube (localStorage cheio): quem guarda foto precisa saber, senão ela some no recarregar. */
  function persistir(): boolean {
    if (http || !import.meta.client) return true
    try {
      localStorage.setItem(CHAVE, JSON.stringify({ ...estado.value, matriz: matriz.value, config: config.value, consultas: consultas.value, imoveis: imoveis.value } satisfies Guardado))
      return true
    } catch {
      /* sem persistência: o demo segue em memória */
      return false
    }
  }

  const lerBlob = (): Guardado | null => {
    if (!import.meta.client) return null
    try {
      const g = JSON.parse(localStorage.getItem(CHAVE) ?? 'null') as Guardado | null
      return g && Array.isArray(g.processos) && Array.isArray(g.documentos) && Array.isArray(g.locacoes) ? g : null
    } catch {
      return null // guardado corrompido: recarrega do seed
    }
  }

  const aplicarDados = (d: DadosGestao) => {
    estado.value = { processos: d.processos, documentos: d.documentos, locacoes: d.locacoes }
    matriz.value = d.matriz
    config.value = d.config
    consultas.value = d.consultas
    corretores.value = d.corretores
  }

  const instantaneo = (): DadosGestao => ({ ...estado.value, matriz: matriz.value, config: config.value, consultas: consultas.value, corretores: corretores.value })

  const armazem: ArmazemGestao = {
    ler: instantaneo,
    gravar(d) {
      aplicarDados(d)
      // Sem espaço no localStorage o demo segue em memória (como sempre foi): só foto e imóvel
      // são recusados por falta de espaço, porque somem no recarregar.
      persistir()
      return true
    },
    lerPersistido() {
      const g = lerBlob()
      return g
        ? { processos: g.processos.map(migrarEntradaLegada), documentos: g.documentos, locacoes: g.locacoes, matriz: matrizComPadrao(g.matriz), config: g.config ?? configuracoesPadrao(), consultas: Array.isArray(g.consultas) ? g.consultas : [], corretores: CORRETORES }
        : null
    },
    limparPersistido() {
      try {
        localStorage.removeItem(CHAVE)
      } catch {
        /* idem */
      }
    },
  }

  const ator = () => ({ nome: sessao.value?.nome ?? 'Sistema' })

  const vistoriasDemo = useState<VistoriaDemo[]>('gestao:vistorias-demo', () => {
    if (http || !import.meta.client) return []
    try {
      const v = JSON.parse(localStorage.getItem(CHAVE_VISTORIAS) ?? '[]') as unknown
      return Array.isArray(v) ? (v as VistoriaDemo[]) : []
    } catch {
      return []
    }
  })

  // Só em memória (sem localStorage): o relato do demo é semeado de novo a cada recarga, e marcar como visto não
  // precisa sobreviver a ela para demonstrar a fila.
  const ocorrenciasDemo = useState<OcorrenciaDaGestao[]>('gestao:ocorrencias-demo', () => [])

  const api = http ? useGestaoApi() : null
  const repo: GestaoRepository = api
    ? new HttpGestaoRepository(api, { ler: (k) => versoes.value[k], gravar: (k, v) => void (versoes.value[k] = v) }, () => sessao.value?.perfil ?? null)
    : new MockGestaoRepository(armazem, ator, async () => {
        const [p, d, l, m] = await Promise.all([
          $fetch<{ data: Processo[] }>('/api/gestao/processos'),
          $fetch<{ data: Documento[] }>('/api/gestao/documentos'),
          $fetch<{ data: Locacao[] }>('/api/gestao/locacoes'),
          $fetch<{ data: MatrizPermissoes }>('/api/gestao/permissoes'),
        ])
        return { processos: p.data, documentos: d.data, locacoes: l.data, matriz: m.data }
      }, undefined, {
        vistorias: {
          ler: () => vistoriasDemo.value,
          gravar(lista) {
            vistoriasDemo.value = lista
            try {
              localStorage.setItem(CHAVE_VISTORIAS, JSON.stringify(lista))
            } catch {
              /* sem persistência: o demo segue em memória até recarregar */
            }
            return true
          },
        },
        ocorrencias: { ler: () => ocorrenciasDemo.value, gravar: (l) => ((ocorrenciasDemo.value = l), true) },
        semearVistorias: true,
        online: () => navigator.onLine,
        // A «conta ativada» do demo é o acesso liberado ao locatário na locação (o demo não tem login de cliente).
        inquilinoComAcesso: (id) => (vinculosDemo.value[id] ?? []).some((v) => v.pessoaRef === 'locatario'),
      })

  const imoveisRepo: ImoveisRepository = api
    ? new HttpImoveisRepository(api)
    : new MockImoveisRepository(
        {
          ler: () => imoveis.value,
          gravar(lista) {
            const antes = imoveis.value
            imoveis.value = lista
            if (persistir()) return true
            imoveis.value = antes
            return false
          },
        },
        () => new Date().toISOString(),
        () => `ft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      )

  // Fatias já carregadas em `http` (ver `EscopoCarga`). `mock` carrega tudo de uma vez e ignora isto.
  const escoposCarregados = useState<EscopoCarga[]>('gestao:escopos', () => [])

  async function carregarFatias(escopos: readonly EscopoCarga[], forcar: boolean) {
    const faltam = escopos.filter((e) => forcar || !escoposCarregados.value.includes(e))
    if (!faltam.length) return
    erroCarga.value = ''
    try {
      const d = await (repo as HttpGestaoRepository).carregarParcial(faltam.filter((e) => e !== 'imoveis'), matriz.value)
      estado.value = {
        processos: d.processos ?? estado.value.processos,
        locacoes: d.locacoes ?? estado.value.locacoes,
        documentos: estado.value.documentos,
      }
      if (d.matriz) matriz.value = d.matriz
      if (d.config) config.value = d.config
      if (d.consultas) consultas.value = d.consultas
      if (d.corretores) corretores.value = d.corretores
    } catch (e) {
      erroCarga.value = (e as { message?: string } | null)?.message || 'Não foi possível carregar os dados.'
      return
    }
    if (faltam.includes('imoveis')) {
      try {
        imoveis.value = await imoveisRepo.listar()
      } catch {
        imoveis.value = []
        erroCarga.value = 'Não foi possível carregar os imóveis.'
        return
      }
    }
    escoposCarregados.value = [...new Set([...escoposCarregados.value, ...faltam])]
    if (escoposCarregados.value.includes('base')) carregado.value = true
  }

  /**
   * `escopos` só vale em `http`: cada tela pede as fatias que usa (padrão: todas, o comportamento antigo).
   * Fatia já carregada não é pedida de novo; `forcar` recarrega as pedidas.
   */
  async function carregar(forcar = false, escopos: readonly EscopoCarga[] = ESCOPOS_TODOS) {
    if (http) return carregarFatias(escopos, forcar)
    if (carregado.value && !forcar) return
    erroCarga.value = ''
    // Lido ANTES: `repo.carregar()` regrava o guardado e, nesse instante, `imoveis` ainda está vazio.
    const imoveisGuardados = lerBlob()?.imoveis
    try {
      aplicarDados(await repo.carregar())
    } catch (e) {
      // Em `http` o servidor pode estar fora do ar; a tela mostra o aviso em vez de quebrar.
      // (`mock` não lança: o repository cai no seed.)
      erroCarga.value = (e as { message?: string } | null)?.message || 'Não foi possível carregar os dados.'
      return
    }
    if (http) {
      try {
        imoveis.value = await imoveisRepo.listar()
      } catch {
        imoveis.value = []
        erroCarga.value = 'Não foi possível carregar os imóveis.'
      }
    } else {
      imoveis.value = imoveisGuardados ?? imoveisSeed()
    }
    carregado.value = true
    persistir()
  }

  /** Volta ao seed e apaga o que foi feito no demo. Só `mock`. */
  async function restaurar() {
    if (http) return
    ;(repo as MockGestaoRepository).restaurar()
    await carregar(true)
  }

  /** Troca no estado só o que a ação mudou. Idempotente: o mock já gravou o mesmo pelo armazém. */
  function aplicarMudanca(m: Mudanca) {
    const e = estado.value
    estado.value = {
      processos: m.processo ? trocarOuPor(e.processos, m.processo) : e.processos,
      locacoes: m.locacao ? trocarOuPor(e.locacoes, m.locacao) : e.locacoes,
      documentos: m.documento ? trocarOuPor(e.documentos, m.documento) : e.documentos,
    }
    persistir()
  }

  /** Ação de venda/locação por NOME, a mesma chave que o servidor despacha. */
  async function executar(tipo: TipoAlvo, id: string, acao: string, dados: unknown = {}): Promise<Resultado<Mudanca>> {
    const r = await repo.executar(tipo, id, acao, dados)
    if (r.ok) {
      aplicarMudanca(r)
      return r
    }
    // 409: outra pessoa gravou antes. A mensagem do servidor já diz «alterada por outra pessoa»;
    // relemos o agregado para a tela mostrar o que ficou e a próxima tentativa valer.
    if (r.conflito) {
      const novo = await repo.recarregar(tipo, id)
      if (novo.ok) aplicarMudanca(novo)
    }
    return r
  }

  /**
   * `http`: a lista traz o CPF das partes MASCARADO (regra do servidor para listagem); o formulário
   * do contrato precisa do dado inteiro, senão salvar regravaria o CPF mascarado. A página do
   * contrato chama isto ao abrir. Também renova a `versao` que a próxima ação vai devolver.
   */
  async function carregarDetalhe(tipo: TipoAlvo, id: string) {
    if (!http) return
    const r = await repo.recarregar(tipo, id)
    if (r.ok) aplicarMudanca(r)
  }

  // Quem não tem `valores` abre com o financeiro em rascunho (em `http` o servidor decide; aqui vale para o mock).
  const abrirProcesso = async (dados: NovoProcesso) => comAplicar(await repo.abrirVenda({ ...dados, comAnaliseFin: !caps()?.valores }))
  const abrirLocacao = async (dados: NovaLocacao) => comAplicar(await repo.abrirLocacao({ ...dados, comAnaliseFin: !caps()?.valores }))

  /**
   * Só quem tem `criar` E `valores` (o servidor exige as duas: o contrato nasce Ativa, sem passar pela análise
   * financeira). A checagem aqui vale para o mock, que não tem servidor para recusar; em `http` o servidor repete.
   */
  async function abrirLocacaoVigente(dados: NovaLocacaoVigente): Promise<{ ok: true; id: string } | { ok: false; erro: string }> {
    const c = caps()
    if (!c?.criar || !c.valores) return { ok: false, erro: 'Você não tem permissão para cadastrar contrato já vigente.' }
    const r = comAplicar(await repo.abrirLocacaoVigente(dados))
    return r.ok ? { ok: true, id: r.locacao!.id } : { ok: false, erro: r.erro }
  }

  function comAplicar<T extends Resultado<Mudanca>>(r: T): T {
    if (r.ok) aplicarMudanca(r)
    return r
  }

  // --- listas paginadas ------------------------------------------------------------------------

  /**
   * Página da lista de contratos de venda. `http`: o servidor filtra e conta (a carteira pode passar dos
   * 200 que o store guarda). `mock`: a carteira toda está em memória, então filtra e fatia aqui com as
   * MESMAS funções do servidor (`filtrarProcessos`, `paginar`) — o demo mostra o que o servidor mostraria.
   */
  async function paginaDeVendas(f: FiltroPagina): Promise<PaginaComContagens<Processo>> {
    if (api) return (repo as HttpGestaoRepository).paginaVendas(f)
    const base = f.arquivados && sessao.value ? processosArquivados(matriz.value, sessao.value, estado.value.processos) : visiveis.value
    // As contagens das abas saem da lista SEM o status (mas já com a busca), como no servidor.
    const casadas = filtrarProcessos(base, { q: f.q, status: '' }, corretores.value)
    const lista = f.status ? casadas.filter((p) => p.status === f.status) : casadas
    return { ...paginar(lista, f.pagina), contagens: contarPorStatus(casadas, STATUS_VENDA) }
  }

  /**
   * Lista de imóveis: em `http` o SERVIDOR filtra e fatia (busca, anúncio, finalidade, situação) e calcula a
   * situação dos contratos do tenant; no mock, as mesmas funções puras sobre a lista inteira e os contratos
   * carregados. Os seletores de contrato usam esta mesma consulta (`purpose` + busca), com a primeira página.
   */
  async function paginaDeImoveis(f: FiltroListaImoveis): Promise<PaginaImoveis> {
    if (api) return (imoveisRepo as HttpImoveisRepository).pagina(f)
    const situacaoDe = (id: string) => situacaoImovel(id, estado.value.locacoes, estado.value.processos)
    return { ...paginarImoveisEmMemoria(imoveis.value, situacaoDe, f), truncado: false }
  }

  /** Um imóvel pelo id: da lista do store ou, em `http`, do servidor (o store só guarda os 200 mais recentes). */
  async function obterImovel(id: string): Promise<ImovelGestao | null> {
    const guardado = imoveis.value.find((i) => i.id === id)
    if (guardado || !api) return guardado ?? null
    const achado = await (imoveisRepo as HttpImoveisRepository).obter(id)
    if (achado) imoveis.value = trocarOuPor(imoveis.value, achado)
    return achado
  }

  async function paginaDeLocacoes(f: FiltroPagina): Promise<PaginaComContagens<Locacao>> {
    if (api) return (repo as HttpGestaoRepository).paginaLocacoes(f)
    const base = f.arquivados && sessao.value ? locacoesArquivadas(matriz.value, sessao.value, estado.value.locacoes) : locacoesVisiveis.value
    const casadas = filtrarLocacoes(base, { q: f.q, status: '' }, corretores.value)
    const lista = f.status ? casadas.filter((l) => l.status === f.status) : casadas
    return { ...paginar(lista, f.pagina), contagens: contarPorStatus(casadas, STATUS_LOCACAO) }
  }

  /** Página da tela Documentos. `http`: o servidor lê e filtra; `mock`: a mesma conta (`paginarDocumentos`) sobre o estado local. */
  async function paginaDeDocumentos(f: FiltroListaDocumentos): Promise<PaginaDocumentos> {
    if (api) return (repo as HttpGestaoRepository).paginaDocumentos(f)
    return paginarDocumentos(estado.value.documentos, visiveis.value, f, { podeApagar: !!caps()?.apagarDocs }, locacoesVisiveis.value)
  }

  // --- totais (Financeiro e Dashboard) ---------------------------------------------------------

  /**
   * `http`: o servidor soma sobre todos os contratos do escopo (a lista do store só guarda os 200 mais
   * recentes, e somar nela subestimaria). `mock`: tudo está em memória; as mesmas funções de domínio.
   */
  async function lerFinanceiro(competencia: string): Promise<RespostaFinanceiro | RespostaFinanceiroCobrancas> {
    if (api) return (repo as HttpGestaoRepository).financeiro(competencia)
    const h = hojeISO(agoraBrasilData())
    const l = locacoesVisiveis.value
    // Igual ao servidor: quem não tem `valores` (só `cobrancasAluguel`) recebe a fila e nada mais,
    // para a demonstração não mostrar uma tela que o perfil real nunca teria.
    if (!caps()?.valores) return { fila: filaCobrancas(l), truncado: false }
    const enc = encargosDaConfig(config.value)
    return {
      vendas: resumoVendas(visiveis.value),
      locacoes: resumoLocacoes(l, h, competencia, enc),
      competencias: competenciasDisponiveis(l),
      pendencias: pendenciasFinanceiras(l, h, enc),
      fila: filaCobrancas(l),
      truncado: false,
    }
  }

  async function lerDashboard(): Promise<ResumoDashboard & { truncado: boolean }> {
    if (api) return (repo as HttpGestaoRepository).dashboard()
    return { ...resumoDashboard(visiveis.value, locacoesVisiveis.value, estado.value.documentos, hojeISO()), truncado: false }
  }

  // --- documentos ---------------------------------------------------------------------------

  const tipoDoAlvo = (id: string): TipoAlvo => (estado.value.processos.some((p) => p.id === id) ? 'venda' : 'locacao')

  /** Mescla o que veio do servidor: troca os documentos do alvo que não estão na lixeira. */
  function mesclarDocumentosDoAlvo(id: string, novos: Documento[]) {
    estado.value = { ...estado.value, documentos: [...novos, ...estado.value.documentos.filter((d) => d.processoId !== id || d.apagado)] }
  }

  /** `http`: busca os documentos de um processo/locação (a página dele chama ao abrir). `mock`: já estão em memória. */
  async function carregarDocumentos(tipo: TipoAlvo, id: string) {
    if (!http) return
    try {
      mesclarDocumentosDoAlvo(id, await repo.documentosDoAlvo(tipo, id))
    } catch {
      /* a tela segue com o que tem; a próxima ação mostra o erro de verdade */
    }
  }

  /** Página «Documentos»: não há listagem global, então busca por processo visível (limite e paralelismo fixos) + lixeira. */
  async function carregarDocumentosDaPagina() {
    if (!http) return
    const alvos = processosVisiveis(matriz.value, sessao.value!, estado.value.processos).slice(0, LIMITE_DOCUMENTOS_GLOBAIS)
    for (let i = 0; i < alvos.length; i += PARALELO_DOCUMENTOS) {
      await Promise.all(alvos.slice(i, i + PARALELO_DOCUMENTOS).map((p) => carregarDocumentos('venda', p.id)))
    }
    if (caps()?.apagarDocs) {
      try {
        const lixo = await repo.lixeira()
        estado.value = { ...estado.value, documentos: [...estado.value.documentos.filter((d) => !d.apagado), ...lixo] }
      } catch {
        /* idem */
      }
    }
  }

  /**
   * Envios de arquivo em andamento (contador, porque dois podem se sobrepor). Subir para o Storage passa de
   * 7 s numa conexão comum e, sem sinal, a tela parecia travada e o usuário escolhia o arquivo de novo.
   * Fica no store, e não em cada tela, porque o envio sai de três lugares (requisitos de venda e de
   * locação, e a tela Documentos).
   */
  const enviandoDocumentos = ref(0)
  async function comEnvio<T>(fn: () => Promise<T>): Promise<T> {
    enviandoDocumentos.value++
    try {
      return await fn()
    } finally {
      enviandoDocumentos.value--
    }
  }
  const enviarDocumento = (tipo: TipoAlvo, id: string, arquivo: ArquivoGestao, extra: { categoria: CategoriaDocumento; requisito?: string }) =>
    comEnvio(async () => comAplicar(await repo.enviarDocumento({ tipo, id }, arquivo, extra)))
  /**
   * Comprovante de pagamento, repasse ou adiantamento: sobe como documento da categoria Financeiro do
   * processo (mesma validação e mesma URL assinada de qualquer documento), e o registro guarda o nome.
   * Assim o arquivo existe de verdade e aparece em Documentos, em vez de ficar só um texto digitado.
   */
  const subirComprovante = async (tipo: TipoAlvo, id: string, arquivo: File): Promise<{ ok: true; nome: string } | { ok: false; erro: string }> => {
    const erro = validarArquivo(arquivo.name, arquivo.size)
    if (erro) return { ok: false, erro }
    const r = await enviarDocumento(tipo, id, { name: arquivo.name, size: arquivo.size, file: arquivo }, { categoria: 'financeiro' })
    return r.ok ? { ok: true, nome: arquivo.name } : { ok: false, erro: r.erro }
  }
  /**
   * Sobe o arquivo do boleto como documento financeiro da locação e devolve o id: o servidor monta o
   * boleto da cobrança a partir do documento (nome e existência vêm do banco), nunca de um nome
   * digitado. Se a ação falhar depois do envio, o arquivo fica em Documentos como financeiro avulso;
   * o custo é um órfão visível e apagável, em troca de não ter de desfazer upload no Storage.
   */
  const subirBoleto = async (locacaoId: string, arquivo: File): Promise<{ ok: true; documentoId: string; nome: string } | { ok: false; erro: string }> => {
    const erro = validarArquivo(arquivo.name, arquivo.size)
    if (erro) return { ok: false, erro }
    const r = await enviarDocumento('locacao', locacaoId, { name: arquivo.name, size: arquivo.size, file: arquivo }, { categoria: 'financeiro' })
    if (!r.ok) return { ok: false, erro: r.erro }
    return r.documento ? { ok: true, documentoId: r.documento.id, nome: r.documento.nome } : { ok: false, erro: 'Não foi possível confirmar o envio do boleto.' }
  }
  /** Anexa (ou substitui) o boleto de uma cobrança. `nome` segue junto só para o mock; o servidor o ignora. */
  const anexarBoleto = async (locacaoId: string, cobrancaId: string, arquivo: File, linhaDigitavel?: string): Promise<Resultado<Mudanca>> => {
    const up = await subirBoleto(locacaoId, arquivo)
    if (!up.ok) return up
    return executar('locacao', locacaoId, 'anexarBoleto', { cobrancaId, documentoId: up.documentoId, nome: up.nome, ...(linhaDigitavel?.trim() && { linhaDigitavel: linhaDigitavel.trim() }) })
  }
  const aceitarComprovanteCliente = (locacaoId: string, cobrancaId: string, d: { comprovanteId: string; valor: number; data: string; forma: string }) =>
    executar('locacao', locacaoId, 'aceitarComprovanteCliente', { cobrancaId, ...d })
  const recusarComprovanteCliente = (locacaoId: string, cobrancaId: string, d: { comprovanteId: string; motivo: string }) =>
    executar('locacao', locacaoId, 'recusarComprovanteCliente', { cobrancaId, ...d })
  const alterarVisibilidadeDocumento = async (doc: Documento, visivel: boolean) => comAplicar(await repo.alterarVisibilidadeDocumento(doc, visivel))
  const novaVersaoDocumento = (doc: Documento, arquivo: ArquivoGestao) =>
    comEnvio(async () => comAplicar(await repo.novaVersaoDocumento(doc, tipoDoAlvo(doc.processoId), arquivo)))
  const conferirDocumento = async (doc: Documento) => comAplicar(await repo.conferirDocumento(doc))
  const apagarDocumento = async (doc: Documento) => comAplicar(await repo.apagarDocumento(doc))
  const restaurarDocumento = async (doc: Documento) => comAplicar(await repo.restaurarDocumento(doc))
  const baixarDocumento = (doc: Documento) => repo.baixarDocumento(doc)

  // --- Área do Cliente por pessoa da locação ------------------------------------------------

  /** Vínculos do demo, por locação. Fora do blob principal: é só do mock, e o servidor é quem guarda em `http`. */
  const CHAVE_PORTAL = 'gestao-demo-portal-v1'
  const lerVinculosDemo = (): Record<string, VinculoDemo[]> => {
    if (!import.meta.client) return {}
    try {
      return JSON.parse(localStorage.getItem(CHAVE_PORTAL) ?? '{}') as Record<string, VinculoDemo[]>
    } catch {
      return {}
    }
  }
  const gravarVinculosDemo = (v: Record<string, VinculoDemo[]>) => {
    try {
      localStorage.setItem(CHAVE_PORTAL, JSON.stringify(v))
    } catch {
      /* sem persistência: o demo segue em memória até recarregar */
    }
  }
  /** Em memória também: se o localStorage recusar, a tela ainda mostra o que o operador acabou de fazer. */
  const vinculosDemo = useState<Record<string, VinculoDemo[]>>('gestao:portal-demo', () => lerVinculosDemo())

  const locacaoDoEstado = (id: string) => estado.value.locacoes.find((l) => l.id === id)
  const SEM_LOCACAO: Falha = { ok: false, erro: 'Locação não encontrada.' }

  /**
   * `http`: a imobiliária contratou a Área do Cliente? Rota autenticada do gestão (o entitlement não é
   * público). Pergunta uma vez por sessão do SPA; falha de rede NÃO vira estado (a próxima abertura tenta
   * de novo) e, sem resposta, a tela esconde o controle. `mock`: sempre ligada, para o demo mostrar a tela.
   */
  const portalAtivo = useState<boolean | null>('gestao:portal-ativo', () => null)
  async function portalLigado(): Promise<boolean> {
    if (!api) return true
    if (portalAtivo.value !== null) return portalAtivo.value
    try {
      portalAtivo.value = (await api.get<{ ativo: boolean }>('/api/gestao/recursos/portal')).ativo === true
      return portalAtivo.value
    } catch {
      return false
    }
  }

  /**
   * `http`: o módulo de vistorias está ligado (`tenant_features`)? Mesmo desenho de `portalLigado`: uma pergunta
   * por sessão do SPA, falha de rede não vira estado e esconde o item. `mock`: ligado, para o demo mostrar.
   */
  const vistoriasAtivas = useState<boolean | null>('gestao:vistorias-ativas', () => null)
  async function vistoriasLigadas(): Promise<boolean> {
    if (!api) return true
    if (vistoriasAtivas.value !== null) return vistoriasAtivas.value
    try {
      vistoriasAtivas.value = (await api.get<{ ativo: boolean }>('/api/gestao/recursos/vistorias')).ativo === true
      return vistoriasAtivas.value
    } catch {
      return false
    }
  }

  /**
   * `http`: o recurso de classificados está ligado (`tenant_features`)? Mesmo desenho de `vistoriasLigadas`. `mock`:
   * desligado, ao contrário das vistorias: as telas de moderação falam direto com `/api/gestao/classificados/**` e não
   * existe versão de demonstração delas, então o item de menu levaria a telas que só mostram erro.
   */
  const classificadosAtivos = useState<boolean | null>('gestao:classificados-ativos', () => null)
  async function classificadosLigados(): Promise<boolean> {
    if (!api) return false
    if (classificadosAtivos.value !== null) return classificadosAtivos.value
    try {
      classificadosAtivos.value = (await api.get<{ ativo: boolean }>('/api/gestao/recursos/classificados')).ativo === true
      return classificadosAtivos.value
    } catch {
      return false
    }
  }

  /** A flag como o servidor respondeu: `null` quando ainda não se sabe (sem rede). O mock responde ligado. */
  const vistoriasFlag = (): boolean | null => (api ? vistoriasAtivas.value : true)

  // Vistorias não entram no estado do painel (tabela própria; o vistoriador não lê as fatias): cada tela lê e
  // guarda a sua. O store só escolhe o repositório.
  const vistorias = {
    listar: (filtro?: FiltroVistorias) => repo.listarVistorias(filtro),
    obter: (id: string) => repo.obterVistoria(id),
    criar: (dados: NovaVistoria) => repo.criarVistoria(dados),
    gravarLaudo: (id: string, laudo: LaudoVistoria, versao: number) => repo.gravarLaudo(id, laudo, versao),
    agir: (id: string, acao: AcaoNaTela, versao: number, dados?: Record<string, unknown>) => repo.acaoVistoria(id, acao, versao, dados),
    vistoriadores: () => repo.listarVistoriadores(),
    midias: (id: string) => repo.midiasDaVistoria(id),
    urlMidia: (id: string, midiaId: string) => repo.urlMidiaVistoria(id, midiaId),
    // Só a fila do aparelho chama estes dois (`useFilaVistoria`): a tela grava no IndexedDB, nunca direto.
    enviarMidia: (m: MidiaLocal) => repo.enviarMidiaVistoria(m),
    sincronizarLaudo: (id: string, laudo: LaudoVistoria, versao: number) => repo.sincronizarLaudo(id, laudo, versao),
    ocorrencias: (filtro?: FiltroOcorrencias) => repo.listarOcorrencias(filtro),
    marcarVisto: (id: string) => repo.marcarOcorrenciaVista(id),
    urlMidiaOcorrencia: (id: string, midiaId: string) => repo.urlMidiaOcorrencia(id, midiaId),
  }

  async function acessosPortal(locacaoId: string): Promise<({ ok: true; acessos: AcessoPortal[] }) | Falha> {
    if (api) {
      try {
        return { ok: true, acessos: await api.get<AcessoPortal[]>(`/api/gestao/locacoes/${locacaoId}/portal`) }
      } catch (e) {
        return paraFalha(e)
      }
    }
    const l = locacaoDoEstado(locacaoId)
    return l ? { ok: true, acessos: acessosDaLocacao(l, vinculosDemo.value[locacaoId] ?? []) } : SEM_LOCACAO
  }

  /** O vínculo vale mesmo com `emailEnviado: false`: a tela avisa o operador, não trata como erro. */
  async function liberarAcessoPortal(locacaoId: string, pessoaRef: PessoaRefPortal): Promise<({ ok: true } & ResultadoLiberacaoPortal) | Falha> {
    if (api) {
      try {
        return { ok: true, ...(await api.post<ResultadoLiberacaoPortal>(`/api/gestao/locacoes/${locacaoId}/portal`, { pessoaRef })) }
      } catch (e) {
        return paraFalha(e)
      }
    }
    const l = locacaoDoEstado(locacaoId)
    if (!l) return SEM_LOCACAO
    const atuais = vinculosDemo.value[locacaoId] ?? []
    const r = novoVinculo(l, atuais, pessoaRef, `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`)
    if (!r.ok) return { ok: false, erro: r.erro }
    vinculosDemo.value = { ...vinculosDemo.value, [locacaoId]: [...atuais, r.vinculo] }
    gravarVinculosDemo(vinculosDemo.value)
    return { ok: true, acessos: acessosDaLocacao(l, vinculosDemo.value[locacaoId]!), emailEnviado: true, motivoFalha: null }
  }

  async function revogarAcessoPortal(locacaoId: string, vinculoId: string): Promise<({ ok: true; acessos: AcessoPortal[] }) | Falha> {
    if (api) {
      try {
        return { ok: true, acessos: await api.del<AcessoPortal[]>(`/api/gestao/locacoes/${locacaoId}/portal/${vinculoId}`) }
      } catch (e) {
        return paraFalha(e)
      }
    }
    const l = locacaoDoEstado(locacaoId)
    if (!l) return SEM_LOCACAO
    vinculosDemo.value = { ...vinculosDemo.value, [locacaoId]: (vinculosDemo.value[locacaoId] ?? []).filter((v) => v.id !== vinculoId) }
    gravarVinculosDemo(vinculosDemo.value)
    return { ok: true, acessos: acessosDaLocacao(l, vinculosDemo.value[locacaoId]!) }
  }

  // --- consulta, configurações e matriz -----------------------------------------------------

  /**
   * Faz a consulta (Rede Busca no `http`, simulada no demo), grava no histórico e devolve o
   * resultado. Falha com `consultaExistente` = já consultado: a tela pergunta antes de pagar.
   */
  async function consultar(entrada: EntradaConsulta) {
    const r = await repo.consultar(entrada)
    if (r.ok && !consultas.value.some((c) => c.id === r.consulta.id)) {
      consultas.value = [r.consulta, ...consultas.value]
      persistir()
    }
    return r
  }

  /** «Usar a consulta já feita»: não cobra e não cria linha no histórico. */
  const reutilizarConsulta = (id: string, p: { finalidade: Finalidade; contratoId: string | null }) => repo.reutilizarConsulta(id, p)
  const lerContaConsulta = () => repo.lerContaConsulta()
  const salvarContaConsulta = (c: { login: string; senha?: string }) => repo.salvarContaConsulta(c)
  const removerContaConsulta = () => repo.removerContaConsulta()

  /** Guarda as configurações já validadas por `validarConfiguracoes`. */
  async function definirConfig(nova: ConfiguracoesGestao) {
    const r = await repo.salvarConfig(nova)
    if (r.ok) {
      config.value = r.config
      persistir()
    }
    return r
  }

  /**
   * Layout do site público. Não entra no `persistir()`: não é dado do painel, é coluna do tenant, e o
   * estado do tenant (`useTenant`) é que o site e esta tela leem. Atualizá-lo aqui evita a tela voltar
   * à escolha antiga até o F5.
   */
  async function definirLayoutSite(siteLayout: SiteLayout) {
    // Antes do await: depois dele o contexto do Nuxt pode não existir mais para o composable.
    const tenant = useTenant()
    const r = await repo.salvarLayoutSite(siteLayout)
    if (r.ok && tenant.value) tenant.value = { ...tenant.value, siteLayout: r.siteLayout }
    return r
  }

  /** Troca a matriz de permissões e guarda. A validação (travas do Dono) é de `alterarPermissao`; o servidor a repete. */
  async function definirMatriz(nova: MatrizPermissoes) {
    const r = await repo.salvarMatriz(nova)
    if (r.ok) {
      matriz.value = r.matriz
      persistir()
    }
    return r
  }

  // --- imóveis ------------------------------------------------------------------------------

  const NEGADO = { ok: false, erro: 'Você não pode alterar este imóvel.' } as const

  const permissoesDoImovel = (): PermissoesImovel =>
    sessao.value
      ? permissoesImovel(matriz.value, sessao.value)
      : { ver: false, criar: false, editar: false, excluir: false, trocarCorretor: false }

  /** Checa a permissão no domínio e só então chama o repositório (o servidor repete a checagem). */
  function comPermissao<T>(id: string, chave: 'editar', fazer: () => Promise<T>): Promise<T | typeof NEGADO> {
    const imovel = imoveis.value.find((i) => i.id === id) ?? null
    return imovel && !permissoesDoImovel()[chave] ? Promise.resolve(NEGADO) : fazer()
  }

  /** O repository devolve o imóvel inteiro; em `http` é ele (e não uma conta local) que manda na lista. */
  async function guardarImovel(r: ResultadoImovel): Promise<ResultadoImovel> {
    if (http && r.ok) imoveis.value = trocarOuPor(imoveis.value, r.imovel)
    return r
  }

  async function cadastrarImovel(dados: NovoImovel): Promise<ResultadoImovel> {
    if (!permissoesDoImovel().criar) return { ok: false, erro: 'Você não pode cadastrar imóveis.' }
    // Corretor só cadastra para si; trocar o vendedor é de quem vê todos.
    const brokerId = permissoesDoImovel().trocarCorretor ? dados.brokerId : (sessao.value?.corretorId ?? dados.brokerId)
    return guardarImovel(await imoveisRepo.criar({ ...dados, brokerId }))
  }

  const atualizarImovel = (id: string, dados: NovoImovel) =>
    comPermissao(id, 'editar', async () => {
      const atual = imoveis.value.find((i) => i.id === id)
      const brokerId = permissoesDoImovel().trocarCorretor ? dados.brokerId : (atual?.brokerId ?? dados.brokerId)
      return guardarImovel(await imoveisRepo.atualizar(id, { ...dados, brokerId }))
    })

  const mudarStatusImovel = (id: string, status: PropertyStatus) => comPermissao(id, 'editar', async () => guardarImovel(await imoveisRepo.mudarStatus(id, status)))
  const definirDestaqueImovel = (id: string, featured: boolean) => comPermissao(id, 'editar', async () => guardarImovel(await imoveisRepo.definirDestaque(id, featured)))
  const adicionarFotosImovel = (id: string, novas: FotoNova[]) => comPermissao(id, 'editar', async () => guardarImovel(await imoveisRepo.adicionarFotos(id, novas)))
  const definirCapaImovel = (id: string, fotoId: string) => comPermissao(id, 'editar', async () => guardarImovel(await imoveisRepo.definirCapa(id, fotoId)))
  const moverFotoImovel = (id: string, fotoId: string, dir: 'cima' | 'baixo') => comPermissao(id, 'editar', async () => guardarImovel(await imoveisRepo.moverFoto(id, fotoId, dir)))
  const removerFotoImovel = (id: string, fotoId: string) => comPermissao(id, 'editar', async () => guardarImovel(await imoveisRepo.removerFoto(id, fotoId)))

  async function excluirImovel(id: string): Promise<{ ok: true } | { ok: false; erro: string }> {
    const imovel = imoveis.value.find((i) => i.id === id)
    if (!imovel || !sessao.value) return { ok: false, erro: 'Imóvel não encontrado.' }
    const pode = podeExcluirImovel(imovel, sessao.value, matriz.value, estado.value.locacoes)
    if (!pode.ok) return pode
    const r = await imoveisRepo.excluir(id)
    if (http && r.ok) imoveis.value = imoveis.value.filter((i) => i.id !== id)
    return r
  }

  /**
   * Matriz vigente para quem precisa dela ANTES de `carregar()`: a guarda de rota roda
   * antes do layout. Sem isto, recarregar a página validaria a rota com a matriz padrão
   * e abriria uma tela que o Dono acabou de fechar para aquele perfil.
   * Em `http` a matriz vem da sessão (`/api/gestao/sessao`), já gravada no estado.
   */
  function matrizAtual(): MatrizPermissoes {
    if (http || carregado.value) return matriz.value
    return matrizComPadrao(lerBlob()?.matriz)
  }

  const caps = (p: Pick<Processo, 'corretorId' | 'analiseFin'> | null = null) =>
    sessao.value ? capacidades(matriz.value, sessao.value, p) : null

  const visiveis = computed(() =>
    sessao.value ? processosVisiveis(matriz.value, sessao.value, estado.value.processos) : [],
  )

  const locacoesVisiveis = computed(() =>
    sessao.value ? filtrarLocacoesVisiveis(matriz.value, sessao.value, estado.value.locacoes) : [],
  )

  return {
    http,
    locacoes: computed(() => estado.value.locacoes),
    locacoesVisiveis,
    processos: computed(() => estado.value.processos),
    documentos: computed(() => estado.value.documentos),
    corretores,
    matriz,
    visiveis,
    carregado,
    erroCarga,
    carregar,
    restaurar,
    executar,
    carregarDetalhe,
    paginaDeVendas,
    paginaDeImoveis,
    obterImovel,
    paginaDeDocumentos,
    lerFinanceiro,
    lerDashboard,
    paginaDeLocacoes,
    abrirProcesso,
    abrirLocacao,
    abrirLocacaoVigente,
    carregarDocumentos,
    carregarDocumentosDaPagina,
    enviandoDocumentos,
    enviarDocumento,
    subirComprovante,
    subirBoleto,
    anexarBoleto,
    aceitarComprovanteCliente,
    recusarComprovanteCliente,
    alterarVisibilidadeDocumento,
    novaVersaoDocumento,
    conferirDocumento,
    apagarDocumento,
    restaurarDocumento,
    baixarDocumento,
    portalLigado,
    vistoriasLigadas,
    classificadosLigados,
    vistoriasFlag,
    vistorias,
    acessosPortal,
    liberarAcessoPortal,
    revogarAcessoPortal,
    consultar,
    reutilizarConsulta,
    lerContaConsulta,
    salvarContaConsulta,
    removerContaConsulta,
    consultas: computed(() => consultas.value),
    imoveis: computed(() => imoveis.value),
    imoveisVisiveis: computed(() => (sessao.value ? imoveis.value : [])),
    permissoesDoImovel,
    cadastrarImovel,
    atualizarImovel,
    mudarStatusImovel,
    definirDestaqueImovel,
    excluirImovel,
    adicionarFotosImovel,
    definirCapaImovel,
    moverFotoImovel,
    removerFotoImovel,
    definirMatriz,
    config,
    definirConfig,
    definirLayoutSite,
    matrizAtual,
    caps,
    agora,
  }
}
