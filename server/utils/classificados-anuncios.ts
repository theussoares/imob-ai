import type { SupabaseClient } from '@supabase/supabase-js'
import type { Tenant } from '~~/shared/models/tenant'
import {
  DIAS_NO_AR,
  LIMITE_ANUNCIOS,
  camposImediatos,
  camposModerados,
  contaParaLimite,
  tituloDoAnuncio,
  type Anunciante,
  type Anuncio,
  type AnuncioDoAnunciante,
  type CamposAnuncio,
  type FotoPendenteComUrl,
  type FotoPlanejada,
  type SituacaoAnuncio,
} from '~~/shared/models/classificados'
import {
  apagarAnuncio,
  atualizarAnuncioSe,
  atualizarImovelDoAnuncio,
  atualizarSituacao,
  atualizarWhatsappDoAnuncio,
  buscarAnuncioDoAnunciante,
  contarAnunciosNoLimite,
  criarAnuncio,
  lerSituacao,
  listarAnunciosDoAnunciante,
  renovarAnuncioSe,
  salvarPendencia,
} from '~~/server/repositories/classificados.repository'
import { avisarModeracao } from '~~/server/utils/classificados-aviso'
import { conferirPlanoDeFotos, lerCampos, lerFotosPlanejadas } from '~~/server/utils/classificados-campos'
import { BUCKET_PENDENTES, apagarPendentes, arquivosPendentes, caminhosPendentes, descartarPendentes, urlsAssinadas } from '~~/server/utils/classificados-fotos'

type Client = SupabaseClient

/**
 * Quem age: o próprio anunciante (`requireAnunciante`, sempre com `user`) ou a equipe em nome dele (`/gestao`), que
 * não passa pela conferência de e-mail. A dispensa é a marca explícita `emNome: true`, nunca a falta de `user`.
 * Alternativa descartada (a primeira versão): `user` opcional, com "ausente" querendo dizer "é a equipe". Uma sessão
 * montada sem `user` por engano pulava a conferência calada; agora o tipo não deixa, e `exigirEmailConfirmado` fecha.
 */
export type SessaoAnunciante = {
  tenant: Tenant
  anunciante: Pick<Anunciante, 'id' | 'criadoPor'>
} & ({ emNome?: false; user: { email_confirmed_at?: string | null } } | { emNome: true; user?: undefined })

const DIA_MS = 24 * 60 * 60 * 1000
const invalido = (msg: string) => createError({ statusCode: 400, statusMessage: msg })
const conflito = (msg: string) => createError({ statusCode: 409, statusMessage: msg })
const naoEncontrado = () => createError({ statusCode: 404, statusMessage: 'Anúncio não encontrado.' })

/**
 * Mandar anúncio para análise (ou ao ar) exige e-mail confirmado: sem isto, o
 * formulário vira um jeito de despejar anúncio na fila com e-mail alheio. Conta criada
 * pela equipe (`criadoPor`) é a exceção: o e-mail dela só é confirmado quando o dono
 * assume a conta, e o cadastro assistido existe justamente para quem não faz isso sozinho.
 */
function exigirEmailConfirmado(s: SessaoAnunciante): void {
  if (s.emNome === true) return
  if (s.user?.email_confirmed_at || (s.user && s.anunciante.criadoPor)) return
  throw createError({ statusCode: 403, statusMessage: 'Confirme seu e-mail antes de enviar anúncios. Procure o link na sua caixa de entrada.' })
}

/**
 * Transição PARA uma situação que conta no limite (em_analise, no_ar) só com vaga.
 * O anúncio que já conta (`situacaoAtual`) não ocupa uma segunda vaga, e a contagem
 * dele não entra em dobro. Conferir só na criação deixaria o limite de 3 ser burlado
 * por quem cria 3, tira um do ar, cria outro e renova o terceiro.
 *
 * Contar e gravar não são atômicos (PostgREST, sem transação): duas requisições
 * simultâneas podem passar juntas. Aceito: o teto é freio contra abuso, não contrato, e
 * a alternativa, uma RPC com lock, viraria migration só para isto.
 */
async function exigirVaga(db: Client, s: SessaoAnunciante, situacaoAtual: SituacaoAnuncio | null, destino: SituacaoAnuncio): Promise<void> {
  if (!contaParaLimite(destino) || (situacaoAtual && contaParaLimite(situacaoAtual))) return
  const n = await contarAnunciosNoLimite(db, s.tenant.id, s.anunciante.id)
  if (n >= LIMITE_ANUNCIOS) {
    throw conflito(`Você já tem ${LIMITE_ANUNCIOS} anúncios no ar ou em análise. Tire um do ar ou marque como alugado/vendido antes.`)
  }
}

/**
 * Junta as fotos pendentes (URL assinada de 5 min, bucket privado). `grande` só na
 * leitura de um anúncio: a lista assina a miniatura, e 15 fotos x 3 anúncios x 2
 * tamanhos seriam ~90 chamadas ao Storage por abertura do painel. Foto que não assina
 * (arquivo que sumiu) fica de fora com log, em vez de derrubar o painel inteiro.
 */
async function comUrls(db: Client, slug: string, anuncios: Anuncio[], grande: boolean): Promise<AnuncioDoAnunciante[]> {
  const saida: AnuncioDoAnunciante[] = []
  for (const a of anuncios) {
    const fotosPendentes: FotoPendenteComUrl[] = []
    for (const f of a.pendencia?.fotos ?? []) {
      if (f.origem !== 'pendente') continue
      try {
        const urls = await urlsAssinadas(db, grande ? [f.path, f.pathSm] : [f.pathSm])
        fotosPendentes.push({ path: f.path, pathSm: f.pathSm, urlSm: urls[f.pathSm]!, ...(grande ? { url: urls[f.path]! } : {}) })
      } catch (e) {
        logWarn('classificados.fotos.assinar', { tenant: slug, propertyId: a.propertyId, reason: errMessage(e) })
      }
    }
    saida.push({ ...a, fotosPendentes })
  }
  return saida
}

async function reler(db: Client, s: SessaoAnunciante, propertyId: string): Promise<AnuncioDoAnunciante> {
  const a = await buscarAnuncioDoAnunciante(db, s.tenant.id, s.anunciante.id, propertyId)
  if (!a) throw naoEncontrado()
  return (await comUrls(db, s.tenant.slug, [a], true))[0]!
}

export async function listarAnunciosDaSessao(db: Client, s: SessaoAnunciante): Promise<AnuncioDoAnunciante[]> {
  return comUrls(db, s.tenant.slug, await listarAnunciosDoAnunciante(db, s.tenant.id, s.anunciante.id), false)
}

/** O id vem da URL e passa SEMPRE por aqui: tenant e anunciante da sessão no where, outro dono é 404. */
export async function lerAnuncioDaSessao(db: Client, s: SessaoAnunciante, propertyId: string): Promise<AnuncioDoAnunciante> {
  return reler(db, s, propertyId)
}

/**
 * POST /anuncios. `fotos` não entra aqui: a foto pendente mora numa pasta com o id do
 * imóvel, que só existe depois deste insert. O cliente cria, sobe as fotos em
 * `/anuncios/[id]/fotos` e as inclui no plano por PUT. Um plano com fotos no POST não
 * teria caminho válido e é recusado em vez de ignorado, para o erro aparecer.
 */
export async function criarAnuncioDaSessao(db: Client, s: SessaoAnunciante, corpo: unknown): Promise<AnuncioDoAnunciante> {
  exigirEmailConfirmado(s)
  return criarAnuncioSemConferirEmail(db, s, corpo)
}

/**
 * O mesmo cadastro, sem a exigência de e-mail confirmado: é o caminho do moderador que anuncia em nome do
 * proprietário (`anunciantes/[id]/anuncios`), cuja conta ainda nem foi assumida. Limite de 3, validação de campos e
 * aviso à moderação continuam valendo; só a confirmação do e-mail, que prova quem está digitando, sai. Quem chama
 * é a /gestao autenticada e decide o `anunciante` por tenant, nunca a partir do corpo.
 */
export async function criarAnuncioSemConferirEmail(db: Client, s: SessaoAnunciante, corpo: unknown): Promise<AnuncioDoAnunciante> {
  const b = (corpo ?? {}) as { campos?: unknown; fotos?: unknown }
  const campos = lerCampos(b.campos, { parcial: false })
  if (b.fotos !== undefined && (!Array.isArray(b.fotos) || b.fotos.length)) {
    throw invalido('Crie o anúncio primeiro; as fotos são enviadas em seguida.')
  }
  await exigirVaga(db, s, null, 'em_analise')
  const novo = await criarAnuncio(db, s.tenant.id, s.anunciante.id, campos)
  await avisarModeracao(s.tenant, 'anuncio', novo.propertyId)
  return reler(db, s, novo.propertyId)
}

export const CHAVES_DO_TITULO: (keyof CamposAnuncio)[] = ['type', 'purpose', 'bedrooms', 'neighborhood']

/**
 * PUT /anuncios/[id].
 *
 * - `encerrado`: 409. Não volta; o caminho é criar outro.
 * - `em_analise`/`recusado`: ninguém viu esta versão, então tudo vai direto para o imóvel;
 *   `recusado` volta a `em_analise` (e, por entrar numa situação que conta, respeita o
 *   limite). As FOTOS ainda viram plano pendente: elas só chegam ao `property-images`
 *   quando o moderador aprova (`promoverFotos`).
 * - `no_ar`/`fora_do_ar`: só o preço vai direto. O resto fica em `pendencia` e o público
 *   segue vendo a versão aprovada. Alternativa descartada: aplicar direto e remoderar
 *   depois, que deixaria o telefone de um golpe no ar até alguém olhar.
 */
export async function editarAnuncioDaSessao(db: Client, s: SessaoAnunciante, propertyId: string, corpo: unknown): Promise<AnuncioDoAnunciante> {
  const { tenant, anunciante } = s
  const anuncio = await buscarAnuncioDoAnunciante(db, tenant.id, anunciante.id, propertyId)
  if (!anuncio) throw naoEncontrado()
  if (anuncio.situacao === 'encerrado') throw conflito('Anúncio encerrado; crie um novo.')
  exigirEmailConfirmado(s)

  const b = (corpo ?? {}) as { campos?: unknown; fotos?: unknown }
  if (b.campos === undefined && b.fotos === undefined) throw invalido('Nada para alterar.')
  const recebidos = lerCampos(b.campos ?? {}, { parcial: true, finalidadeAtual: anuncio.campos.purpose })
  let plano: FotoPlanejada[] | undefined
  let noBucket: string[] = []
  if (b.fotos !== undefined) {
    plano = lerFotosPlanejadas(b.fotos)
    noBucket = await arquivosPendentes(db, tenant.slug, propertyId)
    conferirPlanoDeFotos(plano, { slug: tenant.slug, propertyId, fotosAtuais: anuncio.fotos, arquivosNoBucket: new Set(noBucket) })
  }
  const now = new Date().toISOString()
  // Plano salvo é a verdade sobre o que fica no bucket: entra na limpeza tanto o que o plano anterior citava quanto o
  // que subiu e nunca entrou num plano (envio abandonado). Só o plano anterior deixava esses arquivos para sempre.
  const antes = [...caminhosPendentes(anuncio), ...noBucket]
  const doPlano = new Set((plano ?? []).flatMap((f) => (f.origem === 'pendente' ? [f.path, f.pathSm] : [])))

  if (anuncio.situacao === 'em_analise' || anuncio.situacao === 'recusado') {
    const voltando = anuncio.situacao === 'recusado'
    if (voltando) await exigirVaga(db, s, anuncio.situacao, 'em_analise')
    // PRIMEIRO zera o número conferido, condicionado ao que foi lido, e só depois escreve no imóvel. Esta versão vai
    // direto para `properties`, sem pendência, e é a única coisa que as escritas condicionais de `aprovar` enxergam:
    // a aprovação em curso cai no 409 em vez de publicar texto que o moderador não leu, e a edição que perde a
    // corrida para a aprovação (situação já `no_ar`) para aqui, antes de mexer num anúncio que já está no ar.
    const leu = { situacao: anuncio.situacao, numeroConferido: anuncio.numeroConferido, whatsapp: anuncio.campos.whatsapp, enviadaEm: anuncio.pendencia?.enviadaEm ?? null }
    if (!(await atualizarAnuncioSe(db, tenant.id, propertyId, { numeroConferido: null, numeroConferidoEm: null }, leu))) {
      throw conflito('O anúncio mudou enquanto você editava. Atualize a página e confira a situação dele.')
    }
    if (plano) await salvarPendencia(db, tenant.id, anunciante.id, propertyId, { campos: {}, fotos: plano, enviadaEm: now })
    const { whatsapp, ...doImovel } = recebidos
    const mexeNoTitulo = CHAVES_DO_TITULO.some((k) => recebidos[k] !== undefined)
    await atualizarImovelDoAnuncio(db, tenant.id, propertyId, {
      campos: doImovel,
      titulo: mexeNoTitulo ? tituloDoAnuncio({ ...anuncio.campos, ...recebidos }) : undefined,
    })
    if (whatsapp) await atualizarWhatsappDoAnuncio(db, tenant.id, anunciante.id, propertyId, whatsapp)
    if (voltando) await atualizarSituacao(db, tenant.id, propertyId, { situacao: 'em_analise', motivoRecusa: null, recusadoEm: null })
    if (plano) await apagarPendentes(db, antes.filter((c) => !doPlano.has(c)))
    if (voltando) await avisarModeracao(tenant, 'anuncio', propertyId)
    return reler(db, s, propertyId)
  }

  // no_ar / fora_do_ar
  const imediatos = camposImediatos(recebidos)
  const campos = { ...anuncio.pendencia?.campos }
  const moderados = camposModerados(recebidos)
  for (const [k, v] of Object.entries(moderados) as [keyof CamposAnuncio, never][]) {
    // Voltar ao valor aprovado desfaz a edição pendente daquele campo, em vez de mandar uma não-edição à fila.
    if (v === anuncio.campos[k]) delete campos[k]
    else (campos as Record<string, unknown>)[k] = v
  }
  const fotos = plano ?? anuncio.pendencia?.fotos ?? null
  const mudouPendencia = Object.keys(moderados).length > 0 || plano !== undefined
  const temPendencia = Object.keys(campos).length > 0 || fotos !== null

  if (imediatos.price !== undefined) await atualizarImovelDoAnuncio(db, tenant.id, propertyId, { campos: imediatos })
  if (mudouPendencia) {
    if (temPendencia) await salvarPendencia(db, tenant.id, anunciante.id, propertyId, { campos, fotos, enviadaEm: now })
    else await atualizarSituacao(db, tenant.id, propertyId, { pendencia: null })
    // O que se mantém sai do plano FINAL (`fotos`), não do enviado: editar só texto não traz `plano`, e o plano
    // salvo continua citando os arquivos. Apagá-los deixaria a pendência apontando para o vazio e a aprovação
    // quebraria ao baixar. Sem pendência nenhuma, nada se mantém.
    const mantem = new Set(temPendencia ? (fotos ?? []).flatMap((f) => (f.origem === 'pendente' ? [f.path, f.pathSm] : [])) : [])
    await apagarPendentes(db, antes.filter((c) => !mantem.has(c)))
    // Só `no_ar` entra na fila de moderação: a pendência de um `fora_do_ar` espera a renovação, e avisar agora
    // mandaria o moderador abrir uma fila onde o item não aparece.
    if (temPendencia && !anuncio.pendencia && anuncio.situacao === 'no_ar') await avisarModeracao(tenant, 'edicao', propertyId)
  }
  return reler(db, s, propertyId)
}

const MUDOU_NA_RENOVACAO = 'O anúncio mudou enquanto era renovado. Atualize a página e confira a situação dele.'

/**
 * Reconferência depois de pôr o imóvel `active` (renovar e aprovar): se a situação já não é `no_ar`, uma retirada por
 * denúncia chegou entre a escrita condicional e o `active`, e o imóvel volta a `draft`. A escrita condicional sozinha
 * não basta: ela barra quem leu antes da retirada, mas o `active` que vem depois dela é outro UPDATE, em outra
 * tabela, e sobrava `recusado` com o imóvel público (M-N1 da auditoria de 17/12). Alternativa descartada: uma RPC que
 * grave o `active` exigindo a lateral `no_ar` na mesma transação, que fecharia no banco mas pede migration nova. A
 * intercalação que esta releitura não vê (o `recusado` chega depois dela) quem fecha é a retirada, que esconde o
 * imóvel de novo depois de gravar a situação (`resolverDenuncia`).
 */
export async function confirmarNoArOuEsconder(db: Client, tenantId: string, propertyId: string): Promise<boolean> {
  if ((await lerSituacao(db, tenantId, propertyId)) === 'no_ar') return true
  await atualizarImovelDoAnuncio(db, tenantId, propertyId, { status: 'draft' })
  return false
}

export type AcaoAnuncio = 'tirar_do_ar' | 'renovar' | 'alugado' | 'vendido'
const ACOES: AcaoAnuncio[] = ['tirar_do_ar', 'renovar', 'alugado', 'vendido']

/**
 * POST /anuncios/[id]/acao. Ordem das escritas: o que TIRA o anúncio do público (imóvel
 * `draft`/`rented`/`sold`) vem antes da situação; o que PÕE no ar (imóvel `active`) vem
 * depois. Se a segunda escrita cair, o erro deixa o anúncio escondido, nunca exposto
 * sem estar no ar de fato. Quem sai do ar ou encerra grava `saiuDoArEm`: dele conta o
 * prazo de 60 dias para apagar.
 */
export async function agirNoAnuncio(db: Client, s: SessaoAnunciante, propertyId: string, corpo: unknown): Promise<AnuncioDoAnunciante | { apagado: true }> {
  const { tenant, anunciante } = s
  const b = (corpo ?? {}) as { acao?: unknown; peloSite?: unknown }
  if (!ACOES.includes(b.acao as AcaoAnuncio)) throw invalido('Ação inválida.')
  const acao = b.acao as AcaoAnuncio
  if (b.peloSite !== undefined && typeof b.peloSite !== 'boolean') throw invalido('Valor inválido para "peloSite".')

  const anuncio = await buscarAnuncioDoAnunciante(db, tenant.id, anunciante.id, propertyId)
  if (!anuncio) throw naoEncontrado()
  const situacao = anuncio.situacao
  const agora = new Date()
  const now = agora.toISOString()
  const recusar = (por: string) => conflito(`Não é possível ${por} um anúncio ${ROTULO_SITUACAO[situacao]}.`)

  if (acao === 'tirar_do_ar' && situacao === 'em_analise') {
    // Nunca aprovado: "tirar do ar" é cancelar o envio, e o anúncio é apagado. Alternativa descartada: virar
    // `fora_do_ar`, que era um beco (não renova, porque nunca foi moderado; não reenvia pela edição) e que o ciclo
    // depois registrava em `classificados_encerrados` como se tivesse ido ao ar.
    // Já publicado (voltou à análise depois de derrubado por denúncia): 409. Sair daqui para `fora_do_ar` deixaria o
    // anúncio renovável sem a moderação rever o que mudou, que é o caminho do H2 da auditoria.
    if (anuncio.publicadoEm) throw conflito('Este anúncio está em nova análise e não pode sair agora. Aguarde a resposta da moderação.')
    await descartarPendentes(db, tenant.slug, anuncio)
    await apagarAnuncio(db, tenant.id, propertyId)
    return { apagado: true }
  }
  if (acao === 'tirar_do_ar') {
    if (situacao !== 'no_ar') throw recusar('tirar do ar')
    await atualizarImovelDoAnuncio(db, tenant.id, propertyId, { status: 'draft' })
    // A edição pendente acaba aqui: sem isto o anúncio fora do ar voltaria à fila de moderação com ela.
    await atualizarSituacao(db, tenant.id, propertyId, { situacao: 'fora_do_ar', saiuDoArEm: now, pendencia: null })
    await descartarPendentes(db, tenant.slug, anuncio)
  } else if (acao === 'renovar') {
    if (situacao !== 'no_ar' && situacao !== 'fora_do_ar') throw recusar('renovar')
    // Renovar põe no ar sem moderação, então só vale para a versão que a moderação aprovou por último: publicada,
    // sem remoção por denúncia esperando revisão e com o WhatsApp igual ao conferido. Olhar só `publicadoEm` (como
    // antes) deixava o anúncio derrubado por golpe voltar com um número novo que ninguém conferiu (H2 da auditoria).
    if (!anuncio.publicadoEm) throw conflito('Este anúncio ainda não foi aprovado e não pode ser renovado.')
    if (anuncio.removidoPorAbusoEm || !anuncio.numeroConferido || anuncio.numeroConferido !== anuncio.campos.whatsapp) {
      throw conflito('Este anúncio precisa passar de novo pela moderação antes de voltar ao ar.')
    }
    exigirEmailConfirmado(s)
    await exigirVaga(db, s, situacao, 'no_ar')
    const renovou = await renovarAnuncioSe(
      db, tenant.id, anunciante.id, propertyId,
      { expiraEm: new Date(agora.getTime() + DIAS_NO_AR * DIA_MS).toISOString(), saiuDoArEm: null },
      { situacao, numeroConferido: anuncio.numeroConferido, whatsapp: anuncio.campos.whatsapp },
    )
    if (!renovou) throw conflito(MUDOU_NA_RENOVACAO)
    await atualizarImovelDoAnuncio(db, tenant.id, propertyId, { status: 'active' })
    if (!(await confirmarNoArOuEsconder(db, tenant.id, propertyId))) throw conflito(MUDOU_NA_RENOVACAO)
    // Uma edição que esperava no fora_do_ar (ali não era avisada: não está na fila) passa a esperar no ar. Sem este
    // aviso o item entraria na fila sem ninguém saber, e o público continuaria vendo a versão antiga até alguém abri-la.
    if (anuncio.pendencia) await avisarModeracao(tenant, 'edicao', propertyId)
  } else {
    if (situacao !== 'no_ar' && situacao !== 'fora_do_ar') throw recusar('encerrar')
    await atualizarImovelDoAnuncio(db, tenant.id, propertyId, { status: acao === 'alugado' ? 'rented' : 'sold' })
    await atualizarSituacao(db, tenant.id, propertyId, {
      situacao: 'encerrado',
      encerramento: acao,
      peloSite: typeof b.peloSite === 'boolean' ? b.peloSite : null,
      saiuDoArEm: now,
      pendencia: null,
    })
    await descartarPendentes(db, tenant.slug, anuncio)
  }
  return reler(db, s, propertyId)
}

const ROTULO_SITUACAO: Record<SituacaoAnuncio, string> = {
  em_analise: 'em análise',
  recusado: 'recusado',
  no_ar: 'no ar',
  fora_do_ar: 'fora do ar',
  encerrado: 'encerrado',
}
