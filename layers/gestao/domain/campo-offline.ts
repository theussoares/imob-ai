import type { MatrizPermissoes, Sessao } from './types'
import type { VistoriaDaSessao, VistoriaDoVistoriador } from './vistoria-respostas'

/**
 * O que o app do vistoriador pode abrir SEM REDE neste aparelho.
 *
 * Com rede, o middleware do /gestao pergunta se o recurso está ligado e a sessão nasce do cookie HttpOnly
 * renovado no servidor. Sem rede, as duas perguntas falham: o app reaberto no imóvel (o iOS mata o app em
 * segundo plano, inclusive enquanto a câmera está aberta) cairia em «Página não encontrada» ou no login, com
 * a vistoria inteira guardada no aparelho (spike da Task 12, achado 5).
 *
 * A marca é gravada pela tela de campo quando ela abre COM rede e sessão: quem é o membro, a sessão que o
 * servidor deu, e as vistorias abertas. Sem rede, ela abre só a lista e o campo dessas vistorias, só para o
 * vistoriador, e por 24 horas. Não é credencial: nada sai do aparelho com ela. A fila só envia depois que a
 * rede volta e a sessão é refeita pelo cookie (`useCampoOffline`). O que ela permite é ler e acrescentar à
 * fila local, que já está no IndexedDB desta origem.
 *
 * Alternativas descartadas: guardar o token de acesso (qualquer script da página o leria, ver
 * `tokensGestao.ts`); abrir o /gestao inteiro sem rede (as outras telas dependem do servidor para tudo).
 */
export type VistoriaNoAparelho = { id: string; rotulo: string }
export type MarcaCampo = { membroId: string; sessao: Sessao; vistorias: VistoriaNoAparelho[]; ate: number }

/** Um dia de trabalho de campo. Mais que isso, quem saiu do aparelho há dias continuaria «entrando» nele. */
export const VALIDADE_MARCA_MS = 24 * 60 * 60 * 1000
export const CHAVE_MARCA_CAMPO = 'gestao-campo'

const CAMPO = /^\/gestao\/vistorias\/([^/]+)\/campo\/?$/
const LISTA = /^\/gestao\/vistorias\/?$/

export const vistoriaDoCampo = (path: string): string | null => {
  const m = CAMPO.exec(path)
  return m ? decodeURIComponent(m[1]!) : null
}

export function lembrarVistoria(
  marca: MarcaCampo | null,
  dados: { membroId: string; sessao: Sessao; vistoria: VistoriaNoAparelho },
  agora: number,
): MarcaCampo {
  // Outro membro neste aparelho: a lista de quem saiu não é dele.
  const anteriores = marca?.membroId === dados.membroId ? marca.vistorias.filter((v) => v.id !== dados.vistoria.id) : []
  return { membroId: dados.membroId, sessao: dados.sessao, vistorias: [...anteriores, dados.vistoria], ate: agora + VALIDADE_MARCA_MS }
}

export function rotaSemRede(marca: MarcaCampo | null, path: string, agora: number): boolean {
  if (!marca || marca.ate <= agora) return false
  if (LISTA.test(path)) return true
  const id = vistoriaDoCampo(path)
  return !!id && marca.vistorias.some((v) => v.id === id)
}

const texto = (v: unknown): v is string => typeof v === 'string' && v.length > 0

/** O localStorage é editável por quem tem o aparelho: só a forma exata, e só o perfil de vistoriador, viram marca. */
export function lerMarca(bruto: string | null): MarcaCampo | null {
  if (!bruto) return null
  try {
    const m = JSON.parse(bruto) as Partial<MarcaCampo>
    const s = m.sessao
    if (!texto(m.membroId) || typeof m.ate !== 'number' || !Array.isArray(m.vistorias)) return null
    if (!s || s.perfil !== 'vistoriador' || !texto(s.nome)) return null
    if (!m.vistorias.every((v) => texto(v?.id) && typeof v.rotulo === 'string')) return null
    return {
      membroId: m.membroId,
      sessao: { perfil: 'vistoriador', nome: s.nome, corretorId: null },
      vistorias: m.vistorias.map((v) => ({ id: v.id, rotulo: v.rotulo })),
      ate: m.ate,
    }
  } catch {
    return null
  }
}

/**
 * No login (2º fator cumprido) e no F5 com rede, a marca de OUTRO membro sai do aparelho. Sem isso, A abria o
 * campo e fechava o app sem «Sair» (o normal num app de campo), B entrava, e sem rede o app reabria como A:
 * o que se fotografava entrava na fila com dono A e subia com o token de A no próximo login dele.
 * Esperar que B abrisse o campo (quando `lembrarVistoria` troca o dono) não basta: um gestor nunca abre.
 */
export function apagarMarcaNoLogin(bruto: string | null, membroId: string): boolean {
  if (bruto === null) return false
  return lerMarca(bruto)?.membroId !== membroId
}

export type RespostaSessao = { membro: { id: string }; sessao: Sessao; matriz: MatrizPermissoes }

/**
 * A rede voltou com a aba numa sessão vinda da marca. A conferência é contra o membro QUE A ABA MOSTRA, não
 * contra a marca: outra aba pode ter regravado a marca para outra pessoa, e esta viraria aquela sem aviso.
 *
 * A renovação já guardou o token de quem é dono do cookie antes de se saber quem é. Se não for o da tela, o
 * token é solto aqui: senão a tela de A continuaria chamando o servidor como B (resolver conflito, abrir o
 * detalhe com as ações de gestão de B). Soltar só na memória, sem revogar: a sessão é de B, não nossa.
 */
export async function reconectarSessao(d: {
  membroDaTela: string | null
  renovar: () => Promise<'ok' | 'recusada' | 'sem-rede'>
  lerSessao: () => Promise<RespostaSessao>
  soltarToken: () => void
}): Promise<{ resultado: 'ok'; resposta: RespostaSessao } | { resultado: 'entrar' | 'sem-rede' }> {
  const renovada = await d.renovar()
  if (renovada !== 'ok') return { resultado: renovada === 'recusada' ? 'entrar' : 'sem-rede' }
  let r: RespostaSessao
  try {
    r = await d.lerSessao()
  } catch (e) {
    if ((e as { response?: unknown })?.response === undefined) return { resultado: 'sem-rede' }
    d.soltarToken()
    return { resultado: 'entrar' }
  }
  if (!d.membroDaTela || r.membro.id !== d.membroDaTela) {
    d.soltarToken()
    return { resultado: 'entrar' }
  }
  return { resultado: 'ok', resposta: r }
}

/**
 * O que da vistoria fica no IndexedDB para abrir sem rede: lista fechada, a visão do vistoriador. A resposta
 * da gestão traz eventos (com nome de quem agiu), adendos e datas de e-mail, e ficaria no aparelho sem prazo
 * se um gestor abrisse o campo pela URL. Lista fechada, e não «tira os campos da gestão»: campo novo na
 * resposta não escorrega para o aparelho sem alguém decidir.
 */
export function copiaParaAparelho(v: VistoriaDaSessao): VistoriaDoVistoriador {
  const c: VistoriaDoVistoriador = {
    id: v.id,
    tipo: v.tipo,
    estado: v.estado,
    locacaoId: v.locacaoId,
    imovel: { endereco: v.imovel.endereco },
    laudo: v.laudo,
    versao: v.versao,
    podeEditar: v.podeEditar,
    acoes: v.acoes,
  }
  if (v.entradaVigente) c.entradaVigente = v.entradaVigente
  if ('motivoDevolucao' in v && v.motivoDevolucao) c.motivoDevolucao = v.motivoDevolucao
  return c
}
