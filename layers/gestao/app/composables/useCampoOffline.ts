import {
  CHAVE_MARCA_CAMPO,
  apagarMarcaNoLogin,
  lembrarVistoria,
  lerMarca,
  reconectarSessao,
  rotaSemRede,
  type MarcaCampo,
  type RespostaSessao,
  type VistoriaNoAparelho,
} from '../../domain/campo-offline'
import type { MatrizPermissoes } from '../../domain/types'
import { renovar, soltarToken, tokenAtual } from '../services/tokensGestao'

const ler = (): MarcaCampo | null => {
  try {
    return lerMarca(localStorage.getItem(CHAVE_MARCA_CAMPO))
  } catch {
    return null
  }
}

/** Login e F5 com rede: a marca de outro membro sai do aparelho (por quê em `apagarMarcaNoLogin`). */
export function esquecerMarcaDeOutro(membroId: string) {
  try {
    if (apagarMarcaNoLogin(localStorage.getItem(CHAVE_MARCA_CAMPO), membroId)) localStorage.removeItem(CHAVE_MARCA_CAMPO)
  } catch {
    /* localStorage bloqueado: também não havia marca para abrir sem rede */
  }
}

/**
 * O app do vistoriador reaberto sem rede (regras em `domain/campo-offline.ts`). Só `http`: no demo a sessão
 * já mora no localStorage e o recurso responde ligado sem perguntar ao servidor.
 *
 * `semRede`: a sessão desta aba veio da marca, sem token. Enquanto for `true`, a fila não envia (sem token o
 * servidor responderia 401, e o 401 derruba a sessão e apaga a marca — justo quando o sinal está oscilando).
 * Quando a rede volta, `reconectar` refaz a sessão pelo cookie e confere que é o mesmo membro.
 */
export function useCampoOffline() {
  const http = useGestaoHttp()
  const semRede = useState<boolean>('gestao:sem-rede', () => false)
  const membroId = useState<string | null>('gestao:membro-id', () => null)
  const { sessao } = useGestaoSessao()

  /** Chamado pela tela de campo depois de abrir a vistoria COM rede e sessão do servidor. */
  function lembrar(vistoria: VistoriaNoAparelho) {
    if (!http || semRede.value || !membroId.value || sessao.value?.perfil !== 'vistoriador') return
    try {
      localStorage.setItem(CHAVE_MARCA_CAMPO, JSON.stringify(lembrarVistoria(ler(), { membroId: membroId.value, sessao: sessao.value, vistoria }, Date.now())))
    } catch {
      /* localStorage bloqueado: o campo só abre com rede neste aparelho */
    }
  }

  /** Middleware, quando o servidor não respondeu: abre a rota se a marca deste aparelho cobre. */
  function entrarSemRede(path: string): boolean {
    if (!http || !import.meta.client) return false
    const marca = ler()
    if (!marca || !rotaSemRede(marca, path, Date.now())) return false
    if (!sessao.value) {
      sessao.value = marca.sessao
      membroId.value = marca.membroId
      semRede.value = true
    }
    return true
  }

  const vistorias = (): VistoriaNoAparelho[] => ler()?.vistorias ?? []

  /**
   * Rede de volta: renova pelo cookie e lê `/sessao` (regras em `reconectarSessao`). Falha de rede deixa como
   * está (tenta no próximo `online`/volta ao app). `'entrar'`: a tela manda ao login, e a fila espera no
   * IndexedDB.
   */
  async function reconectar(): Promise<'ok' | 'sem-rede' | 'entrar'> {
    if (!semRede.value) return 'ok'
    const r = await reconectarSessao({
      membroDaTela: membroId.value,
      renovar,
      lerSessao: () => $fetch<RespostaSessao>('/api/gestao/sessao', { headers: { authorization: `Bearer ${tokenAtual()}` } }),
      soltarToken,
    })
    if (r.resultado !== 'ok') return r.resultado
    sessao.value = r.resposta.sessao
    membroId.value = r.resposta.membro.id
    useState<MatrizPermissoes | null>('gestao:matriz').value = r.resposta.matriz
    semRede.value = false
    return 'ok'
  }

  return { semRede, lembrar, entrarSemRede, vistorias, reconectar }
}
