import { documentoServeAoPapel, ROTULO_CATEGORIA } from '~~/layers/gestao/domain/documentos'
import type { CategoriaDocumento } from '~~/layers/gestao/domain/types'
import type { DocumentoPortal, ImovelPortal, LocacaoPortal } from '../models/portal-gestao'
import type { ResumoVistoriaPortal } from '../models/portal-vistoria'
import { proximoRepasse, resumoFiador, separarCobrancas } from './portal-financeiro'

/**
 * Visão geral e Documentos da Área do Cliente. Puras pelo mesmo motivo de `portal-financeiro.ts`: os testes
 * não montam Vue, e os atalhos e a lista de Documentos dependem de recortes que pedem teste.
 */

/** «Olá, Maria», e não o nome completo do cadastro: a saudação é para a pessoa, não para o contrato. */
export function primeiroNome(nome: string | null | undefined): string {
  return (nome ?? '').trim().split(/\s+/)[0] ?? ''
}

export interface GrupoDocumentos {
  categoria: string
  rotulo: string
  documentos: DocumentoPortal[]
}

/**
 * Documentos da locação agrupados por categoria, SEM a financeira. O repositório já a deixa de fora
 * (`listarVisiveisAoCliente`); repetir aqui é deliberado: boleto e comprovante só podem chegar ao cliente
 * pela cobrança, que diz de qual mês são e se já foram conferidos, e uma mudança no filtro do servidor não
 * pode fazê-los aparecer soltos nesta tela.
 */
export function documentosDoPortal(docs: readonly DocumentoPortal[]): GrupoDocumentos[] {
  const grupos = new Map<string, DocumentoPortal[]>()
  for (const d of docs) {
    if (d.categoria === 'financeiro') continue
    grupos.set(d.categoria, [...(grupos.get(d.categoria) ?? []), d])
  }
  return [...grupos.entries()]
    .map(([categoria, documentos]) => ({
      categoria,
      rotulo: ROTULO_CATEGORIA[categoria as CategoriaDocumento] ?? 'Outros',
      documentos: [...documentos].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    }))
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))
}

export function tamanhoArquivo(bytes: number): string {
  if (!(bytes > 0)) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
}

/**
 * Extensão que a pessoa reconhece como tipo de arquivo: 1 a 5 letras ou dígitos depois do último ponto, com nome
 * antes dele. «Contrato.backup-antigo» não é tipo, é nome com ponto no meio; mostrar «BACKUP-ANTIGO» como selo
 * confunde mais do que «ARQUIVO». «JPEG» vira «JPG» para a mesma foto não aparecer com dois rótulos.
 */
function extensaoDe(nome: string): string | null {
  // O nome antes do ponto precisa ter algo além de espaço: «" .pdf"» casaria com nome « » e o nome visível
  // ficaria em branco. O `trim` evita o inverso, «Contrato.pdf » (espaço no fim) cair em ARQUIVO.
  const m = /^(.*\S.*)\.([A-Za-z0-9]{1,5})$/.exec(nome.trim())
  if (!m) return null
  const ext = m[2]!.toUpperCase()
  return ext === 'JPEG' ? 'JPG' : ext
}

export function tipoDoArquivo(nome: string): string {
  return extensaoDe(nome) ?? 'ARQUIVO'
}

/** Só tira o que `tipoDoArquivo` reconheceu, e nunca devolve vazio: «.pdf» fica «.pdf». */
export function nomeSemExtensao(nome: string): string {
  const limpo = nome.trim()
  return extensaoDe(limpo) ? limpo.slice(0, limpo.lastIndexOf('.')) : limpo
}

export function linhaDoArquivo(d: Pick<DocumentoPortal, 'nome' | 'tamanho'>): string {
  return [tipoDoArquivo(d.nome), tamanhoArquivo(d.tamanho)].filter(Boolean).join(' · ')
}

/**
 * Símbolo junto do texto: a situação do contrato não pode depender só da cor do selo. «Encerrado» leva «i»
 * (informativo, o mesmo da legenda de símbolos do Início) e não «✓»: o contrato encerrado não é uma confirmação
 * de sucesso, e o «✓» o faria parecer o «Ativo» a quem não distingue o texto.
 */
export const SELO_CONTRATO: Record<'ativo' | 'encerrado', { simbolo: string; texto: string }> = {
  ativo: { simbolo: '✓', texto: 'Ativo' },
  encerrado: { simbolo: 'i', texto: 'Encerrado' },
}

/**
 * O título do imóvel muitas vezes já é o endereço; repeti-lo logo abaixo é ruído. Compara sem espaço sobrando e
 * sem diferença de caixa.
 */
export function enderecoAbaixoDoTitulo(imovel: Pick<ImovelPortal, 'titulo' | 'endereco'>): string | null {
  const normaliza = (t: string) => t.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')
  const endereco = imovel.endereco.trim()
  if (!endereco || normaliza(endereco) === normaliza(imovel.titulo)) return null
  return endereco
}

// ---- Acesso rápido ----

export interface AcessoRapido {
  chave: string
  titulo: string
  /** O estado do assunto agora («1 aluguel em atraso»), e não «Acessar»: é o que faz o cartão valer o clique. */
  linha: string
  rota: string
  /** Âncora dentro da página, para o atalho de um trecho (pagos, vistoria) cair nele e não no topo. */
  hash?: string
  /** Nome em `AppIcon`. */
  icone: string
  /** Só atraso acende: o destaque do topo já mostra o vencimento, e alerta em tudo vira ruído. */
  alerta: boolean
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`
/** dd/mm a partir de ISO, sem `Date`: «2026-12-10» à meia-noite UTC viraria 09/12 no fuso do Brasil. */
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const mesAno = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`

/**
 * Cartões do «Acesso rápido» da Visão geral, por papel, a partir do detalhe que o servidor já recortou.
 *
 * Inspirado no portal de outra imobiliária que o usuário trouxe em 02/12 (spec
 * `2026-12-02-portal-acesso-rapido-design.md`). Lá todo cartão diz só «Acessar»; aqui cada um diz o estado.
 * Só monta atalho para o que o papel tem no tipo: o fiador não tem cobranças nem boleto, então não há como
 * esta função oferecer «Boletos» a ele — o recorte continua sendo do mapper, isto só escolhe o desenho.
 */
export function acessosRapidos(d: LocacaoPortal, vistoriasDoModulo: readonly ResumoVistoriaPortal[] = []): AcessoRapido[] {
  // O servidor já tira do fiador o laudo de vistoria (e o módulo de vistorias lhe devolve lista vazia); a regra
  // se repete aqui para o cartão não oferecer um atalho que a política diz não existir, se um laudo chegar por engano.
  const docs = d.documentos.filter((x) => x.categoria !== 'financeiro' && documentoServeAoPapel(x.categoria, d.papel))
  const vistorias = docs.filter((x) => x.categoria === 'vistoria').length
  const doModulo = documentoServeAoPapel('vistoria', d.papel) ? vistoriasDoModulo : []

  const imovel: AcessoRapido = {
    chave: 'imovel',
    titulo: d.papel === 'fiador' ? 'Imóvel garantido' : d.papel === 'proprietario' ? 'Meu imóvel' : 'Imóvel alugado',
    linha: d.encerrada ? 'Contrato encerrado' : d.contrato ? `Contrato até ${mesAno(d.contrato.fim)}` : d.imovel.titulo,
    rota: '/area-cliente/imovel',
    icone: 'home',
    alerta: false,
  }
  const documentos: AcessoRapido = {
    chave: 'documentos',
    titulo: 'Contrato e documentos',
    linha: docs.length ? plural(docs.length, 'arquivo', 'arquivos') : 'Nenhum arquivo ainda',
    rota: '/area-cliente/documentos',
    icone: 'contract',
    alerta: false,
  }
  // Com o módulo de vistorias (a lista só vem não vazia com a flag ligada e um laudo publicado), o cartão leva à
  // tela de vistorias; sem ele, ao documento de vistoria que a imobiliária anexou, como antes do módulo. Sem
  // alerta mesmo com resposta pendente: a regra do cartão é que só atraso acende, e o prazo já está na frase.
  const aResponder = d.papel === 'inquilino' && doModulo.some((v) => v.estado === 'publicada')
  const vistoria: AcessoRapido[] = doModulo.length
    ? [{ chave: 'vistoria', titulo: 'Vistoria', linha: aResponder ? 'Aguardando sua resposta' : plural(doModulo.length, 'vistoria', 'vistorias'), rota: '/area-cliente/vistorias', icone: 'eye', alerta: false }]
    : vistorias
      ? [{ chave: 'vistoria', titulo: 'Vistoria', linha: plural(vistorias, 'laudo', 'laudos'), rota: '/area-cliente/documentos', hash: '#doc-vistoria', icone: 'eye', alerta: false }]
      : []
  // Inquilino de locação encerrada devolveu o imóvel: «Solicitar serviço» (reparo) não tem objeto, e o que
  // sobra para ele é falar com a imobiliária, como o proprietário e o fiador.
  const pedeServico = d.papel === 'inquilino' && !d.encerrada
  const solicitacoes: AcessoRapido = {
    chave: 'solicitacoes',
    titulo: pedeServico ? 'Solicitar serviço' : 'Falar com a imobiliária',
    linha: pedeServico ? 'Reparos e outros pedidos' : 'WhatsApp e e-mail',
    rota: '/area-cliente/solicitacoes',
    icone: pedeServico ? 'tool' : 'mail',
    alerta: false,
  }

  if (d.papel === 'inquilino') {
    const { emAberto, historico } = separarCobrancas(d.cobrancas)
    const atrasadas = emAberto.filter((c) => c.situacao === 'atrasada').length
    const conferindo = emAberto.some((c) => c.situacao === 'em-conferencia')
    const proxima = emAberto[0]
    const boletos: AcessoRapido = {
      chave: 'boletos',
      titulo: 'Boletos e pagamento',
      linha: atrasadas
        ? `${plural(atrasadas, 'aluguel', 'aluguéis')} em atraso`
        : conferindo
          ? 'Comprovante em conferência'
          : proxima
            ? `Próximo vence ${diaMes(proxima.vencimento)}`
            : 'Nenhum aluguel em aberto',
      rota: '/area-cliente/financeiro',
      icone: 'receipt',
      alerta: atrasadas > 0,
    }
    const hist: AcessoRapido[] = historico.length
      ? [{ chave: 'historico', titulo: 'Histórico de pagamentos', linha: plural(historico.length, 'aluguel pago', 'aluguéis pagos'), rota: '/area-cliente/financeiro', hash: '#fin-hist', icone: 'clock', alerta: false }]
      : []
    return [boletos, ...hist, imovel, documentos, ...vistoria, solicitacoes]
  }

  if (d.papel === 'proprietario') {
    const pendentes = d.repasses.filter((r) => !r.feito).length
    const ultimo = proximoRepasse(d.repasses)
    const atrasados = d.cobrancas.filter((c) => c.situacao === 'atrasada').length
    return [
      {
        chave: 'repasses',
        titulo: 'Repasses',
        linha: pendentes
          ? plural(pendentes, 'repasse a receber', 'repasses a receber')
          : ultimo?.repasse.data
            ? `Último em ${diaMes(ultimo.repasse.data)}`
            : 'Nenhum repasse ainda',
        rota: '/area-cliente/financeiro',
        hash: '#ext-rep',
        icone: 'receipt',
        alerta: false,
      },
      {
        chave: 'aluguel',
        titulo: 'Aluguel do inquilino',
        linha: atrasados ? `${plural(atrasados, 'mês', 'meses')} em atraso` : d.cobrancas.length ? 'Em dia' : 'Nenhuma cobrança ainda',
        rota: '/area-cliente/financeiro',
        hash: '#ext-mes',
        icone: 'calendar',
        alerta: atrasados > 0,
      },
      imovel,
      documentos,
      ...vistoria,
      solicitacoes,
    ]
  }

  const s = d.situacao
  return [
    {
      chave: 'situacao',
      titulo: 'Situação da locação',
      linha: s.emDia ? resumoFiador(s).titulo : `${plural(s.mesesEmAtraso, 'mês', 'meses')} em atraso`,
      rota: '/area-cliente/financeiro',
      icone: s.emDia ? 'check' : 'alert',
      alerta: !s.emDia,
    },
    imovel,
    documentos,
    ...vistoria,
    solicitacoes,
  ]
}
