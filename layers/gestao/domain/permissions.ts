import { analiseEditavel } from './analise-financeira'
import type { Locacao, MatrizPermissoes, PermChave, PermValor, Perfil, Processo, Sessao } from './types'

export const PERFIS: Record<Perfil, { nome: string; usuario: string; corretorId: string | null; descricao: string }> = {
  corretor: {
    nome: 'Corretor',
    usuario: 'Carlos Mendes',
    corretorId: 'c1',
    descricao: 'Cria processos, edita os próprios cadastros, envia documentos e vê só os seus processos.',
  },
  recepcao: {
    nome: 'Recepção',
    usuario: 'Marina Alves',
    corretorId: null,
    descricao: 'Vê os processos de todos os corretores, confere documentos e edita informações.',
  },
  juridico: {
    nome: 'Jurídico e financeiro',
    usuario: 'Paulo Ribeiro',
    corretorId: null,
    descricao: 'Vê processos e documentos, arquiva contratos e acessa valores, comissões, pagamentos e repasses.',
  },
  dono: {
    nome: 'Dono',
    usuario: 'Helena Duarte',
    corretorId: null,
    descricao: 'Acesso total, incluindo usuários, permissões e configurações.',
  },
  vistoriador: {
    nome: 'Vistoriador',
    usuario: 'Rafael Costa',
    corretorId: null,
    descricao: 'Preenche no celular só as vistorias atribuídas a ele. Não vê valores, documentos nem dados das partes.',
  },
}

export const ORDEM_PERFIS: Perfil[] = ['corretor', 'recepcao', 'juridico', 'dono', 'vistoriador']

export function sessaoDoPerfil(perfil: Perfil): Sessao {
  const p = PERFIS[perfil]
  return { perfil, nome: p.usuario, corretorId: p.corretorId }
}

export const DEFINICOES_PERMISSAO: { chave: PermChave; rotulo: string; estados: PermValor[] }[] = [
  // `nao` só existe para o vistoriador (travado por `valorFixo`); a tela não oferece o chip a ninguém.
  { chave: 'verTodos', rotulo: 'Ver os processos de todos os corretores', estados: ['sim', 'proprio'] },
  { chave: 'criar', rotulo: 'Abrir processos', estados: ['sim', 'nao'] },
  { chave: 'editar', rotulo: 'Editar cadastros', estados: ['sim', 'proprio', 'nao'] },
  { chave: 'enviarDocs', rotulo: 'Enviar e substituir documentos', estados: ['sim', 'nao'] },
  { chave: 'conferir', rotulo: 'Conferir documentos', estados: ['sim', 'nao'] },
  { chave: 'apagarDocs', rotulo: 'Apagar (arquivar) documentos e usar a lixeira', estados: ['sim', 'nao'] },
  { chave: 'juridico', rotulo: 'Análise e finalização jurídica', estados: ['sim', 'nao'] },
  { chave: 'arquivar', rotulo: 'Arquivar contratos', estados: ['sim', 'nao'] },
  { chave: 'valores', rotulo: 'Ver valores, comissões, pagamentos e repasses (e analisar o financeiro)', estados: ['sim', 'nao'] },
  { chave: 'cobrancasAluguel', rotulo: 'Cobranças do aluguel: anexar boleto e conferir comprovante (sem comissão nem repasse)', estados: ['sim', 'nao'] },
  { chave: 'financeiroLivre', rotulo: 'Preencher o financeiro do próprio processo (vale depois da análise)', estados: ['sim', 'proprio', 'nao'] },
  { chave: 'consulta', rotulo: 'Fazer consulta cadastral (SPC/Serasa)', estados: ['sim', 'nao'] },
  { chave: 'auditoria', rotulo: 'Ver o histórico de alterações (auditoria)', estados: ['sim', 'nao'] },
  { chave: 'convidar', rotulo: 'Convidar usuários por e-mail', estados: ['sim', 'nao'] },
  { chave: 'admin', rotulo: 'Usuários, permissões e configurações', estados: ['sim', 'nao'] },
  { chave: 'vistorias', rotulo: 'Vistorias: criar, atribuir, revisar, publicar e responder contestação', estados: ['sim', 'nao'] },
  { chave: 'publicarVistoria', rotulo: 'Publicar vistoria sem passar pela revisão', estados: ['sim', 'nao'] },
]

const linha = (corretor: PermValor, recepcao: PermValor, juridico: PermValor, dono: PermValor, vistoriador: PermValor = 'nao') => ({
  corretor,
  recepcao,
  juridico,
  dono,
  vistoriador,
})

/** Matriz padrão do protótipo. Sempre devolve cópia: quem edita não suja o padrão. */
export function matrizPadrao(): MatrizPermissoes {
  return {
    verTodos: linha('proprio', 'sim', 'sim', 'sim'),
    criar: linha('sim', 'sim', 'sim', 'sim'),
    editar: linha('proprio', 'sim', 'nao', 'sim'),
    enviarDocs: linha('sim', 'sim', 'sim', 'sim'),
    conferir: linha('nao', 'sim', 'nao', 'sim'),
    apagarDocs: linha('nao', 'sim', 'sim', 'sim'),
    juridico: linha('nao', 'nao', 'sim', 'sim'),
    arquivar: linha('nao', 'nao', 'sim', 'sim'),
    valores: linha('nao', 'nao', 'sim', 'sim'),
    cobrancasAluguel: linha('nao', 'nao', 'sim', 'sim'),
    financeiroLivre: linha('proprio', 'nao', 'sim', 'sim'),
    consulta: linha('nao', 'sim', 'sim', 'sim'),
    auditoria: linha('nao', 'nao', 'sim', 'sim'),
    convidar: linha('nao', 'sim', 'sim', 'sim'),
    admin: linha('nao', 'nao', 'nao', 'sim'),
    vistorias: linha('nao', 'sim', 'sim', 'sim'),
    // Quem já revisa pode publicar direto; o vistoriador começa sem, e a imobiliária liga para quem confia.
    publicarVistoria: linha('nao', 'sim', 'sim', 'sim'),
  }
}

export interface Capacidades {
  verTodos: boolean
  criar: boolean
  enviarDocs: boolean
  editar: boolean
  conferir: boolean
  juridico: boolean
  valores: boolean
  /** Anexa boleto e confere comprovante das cobranças do aluguel, sem ver comissão nem repasse: `cobrancasAluguel` ou `valores`. */
  cobrancasAluguel: boolean
  /** `financeiroLivre` aplicado a ESTE processo (`proprio` = o corretor dele). Sem processo, «pode em algum?». */
  financeiroLivre: boolean
  /** Vê comissão, adiantamentos e fontes de pagamento: `valores` ou `financeiroLivre`. */
  verFinanceiro: boolean
  /** Edita o financeiro agora: `valores`, ou `financeiroLivre` + editar enquanto a análise não foi enviada ou foi devolvida. */
  editarFinanceiro: boolean
  arquivar: boolean
  apagarDocs: boolean
  consulta: boolean
  auditoria: boolean
  convidar: boolean
  admin: boolean
  /** Gere o módulo de vistorias (criar, atribuir, revisar, publicar, contestação, problema visto). */
  vistorias: boolean
  /** Publica sem a revisão da imobiliária. */
  publicarVistoria: boolean
}

/**
 * O que a sessão pode fazer, opcionalmente sobre um processo específico.
 *
 * `editar = 'proprio'` só vale se o corretor do processo é quem está logado —
 * sem processo (`null`) a pergunta é "pode editar algo?", e `proprio` conta
 * como sim.
 */
export function capacidades(matriz: MatrizPermissoes, sessao: Sessao, processo: Pick<Processo, 'corretorId' | 'analiseFin'> | null = null): Capacidades {
  const v = (k: PermChave): PermValor => matriz[k]?.[sessao.perfil] ?? 'nao'
  const proprio = processo === null || processo.corretorId === sessao.corretorId
  const editar = v('editar')
  const podeEditar = editar === 'sim' || (editar === 'proprio' && proprio)
  const livre = v('financeiroLivre')
  const financeiroLivre = livre === 'sim' || (livre === 'proprio' && proprio)
  const valores = v('valores') === 'sim'
  return {
    verTodos: v('verTodos') === 'sim',
    criar: v('criar') === 'sim',
    enviarDocs: v('enviarDocs') === 'sim',
    editar: podeEditar,
    conferir: v('conferir') === 'sim',
    juridico: v('juridico') === 'sim',
    valores,
    cobrancasAluguel: v('cobrancasAluguel') === 'sim' || valores,
    financeiroLivre,
    verFinanceiro: valores || financeiroLivre,
    editarFinanceiro: valores || (financeiroLivre && podeEditar && analiseEditavel(processo?.analiseFin)),
    arquivar: v('arquivar') === 'sim',
    apagarDocs: v('apagarDocs') === 'sim',
    consulta: v('consulta') === 'sim',
    auditoria: v('auditoria') === 'sim',
    convidar: v('convidar') === 'sim',
    admin: v('admin') === 'sim',
    vistorias: v('vistorias') === 'sim',
    publicarVistoria: v('publicarVistoria') === 'sim',
  }
}

export type ChaveMenu =
  | 'dashboard'
  | 'imoveis'
  | 'vendas'
  | 'locacao'
  | 'financeiro'
  | 'consulta'
  | 'arquivados'
  | 'auditoria'
  | 'usuarios'
  | 'config'
  | 'vistorias'
  | 'classificados'
  | 'classificadosFila'
  | 'classificadosDenuncias'
  | 'classificadosCadastrar'

export const MENU: { chave: ChaveMenu; rotulo: string; rota: string; pronto: boolean }[] = [
  { chave: 'dashboard', rotulo: 'Dashboard', rota: '/gestao', pronto: true },
  { chave: 'imoveis', rotulo: 'Imóveis', rota: '/gestao/imoveis', pronto: true },
  { chave: 'vendas', rotulo: 'Contratos de venda', rota: '/gestao/vendas', pronto: true },
  { chave: 'locacao', rotulo: 'Contratos de locação', rota: '/gestao/locacao', pronto: true },
  { chave: 'vistorias', rotulo: 'Vistorias', rota: '/gestao/vistorias', pronto: true },
  { chave: 'financeiro', rotulo: 'Financeiro', rota: '/gestao/financeiro', pronto: true },
  { chave: 'consulta', rotulo: 'Consulta cadastral', rota: '/gestao/consulta', pronto: true },
  { chave: 'arquivados', rotulo: 'Arquivados', rota: '/gestao/arquivados', pronto: true },
  { chave: 'auditoria', rotulo: 'Histórico de alterações', rota: '/gestao/auditoria', pronto: true },
  { chave: 'usuarios', rotulo: 'Usuários e permissões', rota: '/gestao/usuarios', pronto: true },
  { chave: 'config', rotulo: 'Configurações', rota: '/gestao/config', pronto: true },
  { chave: 'classificados', rotulo: 'Painel dos classificados', rota: '/gestao/classificados', pronto: true },
  { chave: 'classificadosFila', rotulo: 'Fila de moderação', rota: '/gestao/classificados/fila', pronto: true },
  { chave: 'classificadosDenuncias', rotulo: 'Denúncias', rota: '/gestao/classificados/denuncias', pronto: true },
  { chave: 'classificadosCadastrar', rotulo: 'Cadastrar anunciante', rota: '/gestao/classificados/cadastrar', pronto: true },
]

/** Chaves do grupo «Classificados»: dependem da flag do tenant além do perfil. */
export const CHAVES_CLASSIFICADOS: ChaveMenu[] = ['classificados', 'classificadosFila', 'classificadosDenuncias', 'classificadosCadastrar']

/** Item de menu visível para o perfil? Espelha `navOk` do protótipo. */
export function menuVisivel(matriz: MatrizPermissoes, perfil: Perfil, chave: ChaveMenu): boolean {
  // Antes do switch: o `default: true` abriria Dashboard, Imóveis e os contratos ao vistoriador, que no
  // painel só tem a lista das vistorias dele. A lista se recorta por atribuição, não pela permissão `vistorias`.
  if (perfil === 'vistoriador') return chave === 'vistorias'
  const v = (k: PermChave) => matriz[k]?.[perfil] === 'sim'
  switch (chave) {
    case 'vistorias':
      return v('vistorias')
    case 'financeiro':
      // Quem só cobra o aluguel precisa de porta de entrada, mas a tela esconde comissão e repasse de quem não tem `valores`.
      return v('valores') || v('cobrancasAluguel')
    case 'arquivados':
      return v('arquivar') || v('apagarDocs')
    case 'consulta':
      return v('consulta')
    case 'auditoria':
      return v('auditoria')
    case 'usuarios':
      // Jurídico convida mas não administra: vê a tela de usuários, não as configurações.
      return v('admin') || v('convidar')
    case 'config':
      return v('admin')
    case 'classificados':
    case 'classificadosFila':
    case 'classificadosDenuncias':
    case 'classificadosCadastrar':
      // Mesma permissão que o servidor exige em toda rota de moderação (`exigirModeracao`): moderar é decidir o que vai
      // ao ar e ver o contato dos anunciantes. Seguir `vistorias` mostraria o item à recepção e a tela daria 403.
      return v('admin')
    default:
      return true
  }
}

/**
 * Itens do menu para o perfil, já descontados os módulos que o tenant não contratou. Vistorias e classificados saem
 * por flag em `tenant_features`: a permissão existe na matriz de todo tenant, mas sem a flag o item levaria a um
 * aviso («não está ativo») ou a um 404. Fica aqui, e não no layout, para o teste cobrir a regra.
 */
export function itensDoMenu(matriz: MatrizPermissoes, perfil: Perfil, ligados: { vistorias: boolean; classificados: boolean }) {
  return MENU.filter(
    (m) =>
      (m.chave !== 'vistorias' || ligados.vistorias) &&
      (!CHAVES_CLASSIFICADOS.includes(m.chave) || ligados.classificados) &&
      menuVisivel(matriz, perfil, m.chave),
  )
}

/** Para onde a sessão vai ao entrar ou ao cair numa rota que não é dela. */
export const rotaInicial = (perfil: Perfil): string => (perfil === 'vistoriador' ? '/gestao/vistorias' : '/gestao')

/**
 * Matriz guardada antes de uma permissão ou de um perfil existir: a chave ou a célula que falta recebe o
 * padrão, nunca `undefined`. Por célula, e não por linha: a matriz salva com 4 perfis traria cada linha
 * sem a coluna `vistoriador`, e um spread raso deixaria essa célula `undefined`.
 */
export function matrizComPadrao(salva: Partial<MatrizPermissoes> | null | undefined): MatrizPermissoes {
  const m = matrizPadrao()
  for (const chave of Object.keys(m) as PermChave[]) {
    const linhaSalva = salva?.[chave]
    if (linhaSalva) m[chave] = { ...m[chave], ...linhaSalva }
  }
  return m
}

/**
 * «Só os próprios» exige ter um corretor: sem isto, perfil com `corretorId = null` (vistoriador, ou
 * recepção com `verTodos = proprio`) casaria `null === null` com todo registro sem corretor.
 */
const doCorretor = (sessao: Sessao, corretorId: string | null | undefined) => sessao.corretorId !== null && corretorId === sessao.corretorId

/** Processos que a sessão enxerga: corretor com `verTodos = proprio` só vê os seus. */
export function processosVisiveis(matriz: MatrizPermissoes, sessao: Sessao, processos: Processo[]): Processo[] {
  const todos = matriz.verTodos?.[sessao.perfil] === 'sim'
  return processos.filter((p) => !p.arquivado && (todos || doCorretor(sessao, p.corretorId)))
}

/** Locações que a sessão enxerga: mesma regra dos processos de venda. */
export function locacoesVisiveis(matriz: MatrizPermissoes, sessao: Sessao, locacoes: Locacao[]): Locacao[] {
  const todos = matriz.verTodos?.[sessao.perfil] === 'sim'
  return locacoes.filter((l) => !l.arquivado && (todos || doCorretor(sessao, l.corretorId)))
}

/** Arquivados da sessão (tela «Arquivados»): o mesmo escopo de `processosVisiveis`, só que os arquivados. */
export function processosArquivados(matriz: MatrizPermissoes, sessao: Sessao, processos: Processo[]): Processo[] {
  const todos = matriz.verTodos?.[sessao.perfil] === 'sim'
  return processos.filter((p) => p.arquivado && (todos || doCorretor(sessao, p.corretorId)))
}

export function locacoesArquivadas(matriz: MatrizPermissoes, sessao: Sessao, locacoes: Locacao[]): Locacao[] {
  const todos = matriz.verTodos?.[sessao.perfil] === 'sim'
  return locacoes.filter((l) => l.arquivado && (todos || doCorretor(sessao, l.corretorId)))
}

/**
 * Permissões que o Dono não pode tirar de si mesmo: sem `admin` ninguém mais consegue
 * abrir esta tela e devolver o acesso, e sem `convidar` a conta ficaria sem como chamar
 * outro administrador. A trava mora aqui, e não só na tela, para o backend herdá-la.
 */
export const PERMISSOES_FIXAS_DO_DONO: PermChave[] = ['admin', 'convidar']

/**
 * Chaves que a matriz pode mudar para o vistoriador; todas as outras ficam travadas em `nao`. `vistorias` fica
 * de fora de propósito: é a permissão de GERIR (atribuir, revisar, publicar dos outros). Ligada para ele, o
 * servidor o trataria como gestor e serviria as vistorias do tenant inteiro a um terceiro.
 */
const CHAVES_DO_VISTORIADOR: PermChave[] = ['publicarVistoria']

export const ROTULO_VALOR: Record<PermValor, string> = { sim: 'Sim', proprio: 'Só os próprios', nao: 'Não' }

/**
 * Valor imposto a uma célula da matriz, ou `null` se a matriz decide. `admin`
 * (usuários, permissões e configurações) é só do Dono: se a matriz pudesse dar
 * `admin` à Recepção ou ao Jurídico, quem convida passaria a reescrever as
 * permissões e a promover gente. Convidar é outra coisa — o Dono pode estender.
 */
export function valorFixo(chave: PermChave, perfil: Perfil): PermValor | null {
  if (perfil === 'dono') return PERMISSOES_FIXAS_DO_DONO.includes(chave) ? 'sim' : null
  // O vistoriador vê só as vistorias atribuídas a ele, e esse recorte é do perfil. Se a matriz pudesse dar
  // `verTodos` ou `valores` a ele, todo endpoint que só olha a matriz serviria locações inteiras a um
  // terceiro contratado. Só `publicarVistoria` segue configurável.
  if (perfil === 'vistoriador') return CHAVES_DO_VISTORIADOR.includes(chave) ? null : 'nao'
  return chave === 'admin' ? 'nao' : null
}

export const permissaoFixa = (chave: PermChave, perfil: Perfil): boolean => valorFixo(chave, perfil) !== null

export type ResultadoMatriz = { ok: true; matriz: MatrizPermissoes } | { ok: false; erro: string }

/** Muda uma célula da matriz, devolvendo cópia. Recusa valor que a permissão não admite e as travas do Dono. */
export function alterarPermissao(matriz: MatrizPermissoes, chave: PermChave, perfil: Perfil, valor: PermValor): ResultadoMatriz {
  const def = DEFINICOES_PERMISSAO.find((d) => d.chave === chave)
  if (!def) return { ok: false, erro: 'Permissão desconhecida.' }
  const fixo = valorFixo(chave, perfil)
  // A trava vem antes dos estados: `verTodos = nao` do vistoriador não está entre os estados da chave,
  // e a matriz inteira reenviada pela tela precisa passar com ele.
  if (fixo && valor === fixo) return { ok: true, matriz: { ...matriz, [chave]: { ...matriz[chave], [perfil]: valor } } }
  if (!def.estados.includes(valor)) return { ok: false, erro: `«${def.rotulo}» não aceita «${ROTULO_VALOR[valor]}».` }
  if (fixo && valor !== fixo) {
    if (perfil === 'vistoriador') return { ok: false, erro: 'O vistoriador só vê as vistorias atribuídas a ele; esta permissão não vale para o perfil.' }
    return {
      ok: false,
      erro:
        fixo === 'sim'
          ? 'O Dono não pode perder esta permissão: sem ela ninguém administraria o acesso.'
          : 'Só o Dono administra usuários, permissões e configurações.',
    }
  }
  return { ok: true, matriz: { ...matriz, [chave]: { ...matriz[chave], [perfil]: valor } } }
}
