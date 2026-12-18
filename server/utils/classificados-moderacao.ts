import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  DESFECHOS_DENUNCIA,
  DIAS_NO_AR,
  podeAprovar,
  tituloDoAnuncio,
  normalizarWhatsapp,
  type Anunciante,
  type Anuncio,
  type AnuncioDoAnunciante,
  type AnuncioNaFila,
  type DenunciaAnuncio,
  type DesfechoDenuncia,
  type FotoPendenteComUrl,
} from '~~/shared/models/classificados'
import { FORMATO_EMAIL } from '~~/shared/utils/portal-entrada'
import {
  atualizarImovelDoAnuncio,
  atualizarAnuncioSe,
  atualizarSituacao,
  buscarAnuncio,
  buscarAnunciantePorEmail,
  buscarAnunciantePorId,
  buscarAnunciantesDaFila,
  buscarDenuncia,
  criarAnunciante,
  emailDoAnunciante,
  listarDenunciasAbertas,
  listarFila,
  resolverDenuncias,
  usuarioDoAnunciante,
} from '~~/server/repositories/classificados.repository'
import { linkDeAcesso } from '~~/server/utils/auth-link'
import { CHAVES_DO_TITULO, confirmarNoArOuEsconder, criarAnuncioSemConferirEmail, editarAnuncioDaSessao, type SessaoAnunciante } from '~~/server/utils/classificados-anuncios'
import { criadoNestaChamada, desfazerUsuarioCriado, emailJaRegistrado, marcoAntesDeCriar } from '~~/server/utils/classificados-conta'
import { adicionarFotosAnuncio, descartarPendentes, promoverFotos, urlsAssinadas } from '~~/server/utils/classificados-fotos'
import { emailAnuncioAprovado, emailAnuncioRecusado, emailAssumirConta, type CorpoEmail } from '~~/server/utils/email-templates'
import { exigirClassificados } from '~~/server/utils/entitlement'
import { exigirPermissao, type ContextoGestao } from '~~/server/utils/gestao-auth'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { enviarEmail } from '~~/server/utils/mailer'
import { portalOrigin } from '~~/server/utils/portal-origin'

type Client = SupabaseClient
type Ctx = Pick<ContextoGestao, 'db' | 'tenant' | 'membro'>

const DIA_MS = 24 * 60 * 60 * 1000
const MOTIVO_MAX = 500
const NOME_MAX = 120
const EMAIL_MAX = 254
const invalido = (msg: string) => createError({ statusCode: 400, statusMessage: msg })
const conflito = (msg: string) => createError({ statusCode: 409, statusMessage: msg })
const naoEncontrado = (msg = 'Anúncio não encontrado.') => createError({ statusCode: 404, statusMessage: msg })

/**
 * Condições de toda rota de moderação, DEPOIS de `requireGestaoMember(event)` (que cada rota chama à vista, para o
 * guardrail de gestão enxergar a autenticação): recurso `classificados` ligado no tenant (404, como a rota que não
 * existe) e permissão `admin` da matriz (403, só o dono). O tenant é o do contexto autenticado: um membro de OUTRA
 * imobiliária não tem linha em `gestao_members` deste host e cai no 401 de `requireGestaoMember`, e mesmo que
 * tivesse, toda query abaixo carrega o `tenant_id` do contexto, nunca o do corpo ou da URL.
 *
 * Moderar é decidir o que vai ao ar e ver o contato dos anunciantes: não é o `convidar`/`criar` do dia a dia da
 * imobiliária, por isso `admin` e não uma permissão mais larga.
 */
export async function exigirModeracao(ctx: ContextoGestao): Promise<ContextoGestao> {
  await exigirClassificados(ctx.tenant.id)
  exigirPermissao(ctx, 'admin')
  return ctx
}

/** Anúncio que o moderador pode decidir: novo (em análise) ou no ar com edição esperando. */
const esperaModeracao = (a: Pick<Anuncio, 'situacao' | 'pendencia'>) =>
  a.situacao === 'em_analise' || (a.situacao === 'no_ar' && a.pendencia !== null)

async function anuncioDoTenant(ctx: Ctx, propertyId: string): Promise<Anuncio> {
  const a = await buscarAnuncio(ctx.db as Client, ctx.tenant.id, propertyId)
  if (!a) throw naoEncontrado()
  return a
}

/**
 * E-mail ao anunciante, depois de a decisão já estar gravada. Nunca lança e nunca desfaz: o anúncio JÁ foi aprovado
 * ou recusado, e o pior caso de um e-mail perdido é o anunciante ver o resultado no painel. O log leva só ids e o
 * NOME do erro: a mensagem de um erro de SMTP costuma repetir o endereço do destinatário.
 */
async function avisarAnunciante(ctx: Ctx, a: Anuncio, montar: (origem: string) => CorpoEmail): Promise<void> {
  const { tenant } = ctx
  try {
    const para = await emailDoAnunciante(ctx.db as Client, tenant.id, a.anuncianteId)
    if (!para) {
      logWarn('classificados.moderacao.sem_email', { tenant: tenant.slug, propertyId: a.propertyId, anuncianteId: a.anuncianteId })
      return
    }
    const corpo = montar(await portalOrigin(ctx.db as ReturnType<typeof serviceSupabase>, tenant))
    await enviarEmail({
      para,
      ...corpo,
      remetente: { nome: tenant.name, endereco: await remetenteDoTenant(tenant), replyTo: tenant.email },
    })
  } catch (e) {
    logWarn('classificados.moderacao.email_falhou', {
      tenant: tenant.slug, propertyId: a.propertyId, anuncianteId: a.anuncianteId, erro: e instanceof Error ? e.name : 'desconhecido',
    })
  }
}

/**
 * Fila para o moderador: anúncios novos e edições de anúncios no ar, com o contato do anunciante (o moderador
 * confere o número por ligação) e as fotos pendentes em URL assinada de 5 min (bucket privado). Isto é
 * /gestao: o contato do anunciante NUNCA entra em rota pública nem na do próprio anunciante.
 * Foto que não assina fica de fora com log, em vez de derrubar a fila inteira.
 */
export async function filaDeModeracao(ctx: Ctx): Promise<AnuncioNaFila[]> {
  const db = ctx.db as Client
  const anuncios = await listarFila(db, ctx.tenant.id)
  const anunciantes = await buscarAnunciantesDaFila(db, ctx.tenant.id, anuncios.map((a) => a.anuncianteId))
  const saida: AnuncioNaFila[] = []
  for (const a of anuncios) {
    const fotosPendentes: FotoPendenteComUrl[] = []
    for (const f of a.pendencia?.fotos ?? []) {
      if (f.origem !== 'pendente') continue
      try {
        const urls = await urlsAssinadas(db, [f.path, f.pathSm])
        fotosPendentes.push({ path: f.path, pathSm: f.pathSm, url: urls[f.path]!, urlSm: urls[f.pathSm]! })
      } catch (e) {
        logWarn('classificados.moderacao.assinar_foto', { tenant: ctx.tenant.slug, propertyId: a.propertyId, reason: errMessage(e) })
      }
    }
    saida.push({ ...a, anunciante: anunciantes.get(a.anuncianteId) ?? null, fotosPendentes, assinatura: assinaturaDeModeracao(a) })
  }
  return saida
}

/** JSON com as chaves em ordem: o mesmo conteúdo dá a mesma assinatura, venha o jsonb em que ordem vier. */
function estavel(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(estavel).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${estavel(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v ?? null)
}

/**
 * Resumo do que o moderador revisa: situação, campos aprovados (WhatsApp incluso), pendência e fotos. A fila manda
 * isto junto do anúncio, e conferir e aprovar exigem a mesma assinatura de volta.
 *
 * Por quê: num anúncio em análise o anunciante grava direto no imóvel, sem pendência, e as condições de `aprovar`
 * (situação, WhatsApp, número conferido, `enviadaEm`) não enxergam troca de descrição ou preço. Sem a assinatura, o
 * golpista trocava o texto depois de o moderador ler e o clique em "aprovar" publicava o que ninguém viu; e "número
 * conferido" gravava o número da hora do clique, não o que o moderador ligou. Alternativa descartada: uma coluna de
 * versão incrementada a cada edição, que pedia migration e um carimbo em cada caminho de escrita, e esquecer um deles
 * reabria o buraco. A assinatura sai do próprio conteúdo, então não depende de quem escreveu.
 *
 * `numeroConferido` fica de fora de propósito: conferir não muda o que o moderador viu, e a assinatura da fila
 * continua valendo para o aprovar logo depois.
 */
export function assinaturaDeModeracao(a: Anuncio): string {
  const visto = { situacao: a.situacao, campos: a.campos, pendencia: a.pendencia, fotos: a.fotos }
  return createHash('sha256').update(estavel(visto)).digest('hex')
}

/** Confere a assinatura do corpo contra o anúncio relido; diferente (ou ausente) é 409 e nada é gravado. */
function exigirMesmaVersao(a: Anuncio, corpo: unknown, msg: string): void {
  const assinatura = (corpo as { assinatura?: unknown } | null)?.assinatura
  if (typeof assinatura !== 'string' || assinatura !== assinaturaDeModeracao(a)) throw conflito(msg)
}

const MUDOU_NA_ANALISE = 'O anunciante alterou o anúncio enquanto você analisava. Veja o que mudou e confira o número de novo.'

/**
 * Grava o número que o moderador confirmou: o WhatsApp EFETIVO, ou seja, o da edição pendente se houver. A conferência
 * vale para um número só (`podeAprovar`): se o anunciante trocar depois, precisa conferir de novo.
 *
 * O corpo traz a assinatura do que a fila mostrou (`assinaturaDeModeracao`, que inclui o WhatsApp): o número gravado
 * é, então, o mesmo para o qual o moderador ligou. Sem isso, um número trocado durante a ligação era marcado como
 * conferido sem ninguém ter falado com ele. A escrita é condicional ao que foi lido, para a troca que chega entre a
 * leitura e a gravação também dar 409.
 */
export async function conferirNumero(ctx: Ctx, propertyId: string, corpo: unknown): Promise<Anuncio> {
  const a = await anuncioDoTenant(ctx, propertyId)
  if (!esperaModeracao(a)) throw conflito('Este anúncio não está esperando moderação.')
  exigirMesmaVersao(a, corpo, MUDOU_NA_ANALISE)
  const gravou = await atualizarAnuncioSe(
    ctx.db as Client, ctx.tenant.id, propertyId,
    { numeroConferido: a.pendencia?.campos.whatsapp ?? a.campos.whatsapp, numeroConferidoEm: new Date().toISOString() },
    { situacao: a.situacao, numeroConferido: a.numeroConferido, whatsapp: a.campos.whatsapp, enviadaEm: a.pendencia?.enviadaEm ?? null },
  )
  if (!gravou) throw conflito(MUDOU_NA_ANALISE)
  return anuncioDoTenant(ctx, propertyId)
}

/**
 * Aprova: aplica a pendência (campos no imóvel, WhatsApp na lateral, fotos pelo plano), zera a pendência e põe no ar.
 *
 * Concorrência: o anunciante pode editar enquanto o moderador aprova. A primeira escrita e a que publica são
 * condicionais ao que foi conferido (`atualizarAnuncioSe`); o que mudou no meio dá 409 e o anúncio fica como estava.
 *
 * Ordem das escritas, a mesma do cron e do `renovar`: primeiro o que não expõe nada (campos, WhatsApp, fotos),
 * depois a situação, e por ÚLTIMO o imóvel `active`. Se qualquer passo cai, o erro deixa o anúncio escondido e a
 * nova tentativa de aprovar recomeça de forma idempotente; a ordem inversa poderia publicar o imóvel de um
 * anúncio que o banco ainda diz estar em análise. Num anúncio que JÁ está no ar (aprovação de edição) a falha
 * no meio pode deixar parte da edição visível com a pendência ainda na fila: aceito, é a versão que o moderador
 * já ia aprovar, e aprovar de novo termina o serviço.
 *
 * O slug de `promoverFotos` é o do contexto autenticado, e o plano (dado do anunciante) é conferido lá dentro
 * contra a pasta `<slug>/<propertyId>/`. As fotos soltas (subidas e fora de qualquer plano) NÃO são apagadas aqui: o
 * anunciante pode estar subindo as da próxima edição agora; o descarte delas é do ciclo e das ações do anunciante.
 */
export async function aprovar(ctx: Ctx, propertyId: string, corpo: unknown): Promise<Anuncio> {
  const db = ctx.db as Client
  const { tenant } = ctx
  const a = await anuncioDoTenant(ctx, propertyId)
  if (!esperaModeracao(a)) throw conflito('Este anúncio não está esperando moderação.')
  // Antes de tudo: o conteúdo é o que o moderador viu? A edição que chegar DEPOIS desta leitura zera o número
  // conferido (`editarAnuncioDaSessao`) e cai nas escritas condicionais abaixo.
  exigirMesmaVersao(a, corpo, MUDOU_NA_ANALISE)
  if (!podeAprovar(a)) throw conflito('Confira o número do anunciante antes de aprovar.')

  const agora = new Date()
  const now = agora.toISOString()
  const { whatsapp, ...doImovel } = a.pendencia?.campos ?? {}
  const efetivo = whatsapp ?? a.campos.whatsapp
  const visto = { situacao: a.situacao, numeroConferido: a.numeroConferido, enviadaEm: a.pendencia?.enviadaEm ?? null }
  const mudou = () => conflito('O anúncio mudou durante a aprovação. Confira o número e aprove de novo.')

  // 1º passo, antes de qualquer outra escrita: grava o WhatsApp efetivo NA CONDIÇÃO do que o moderador viu. Se o
  // anunciante trocou o número (ou reenviou a edição) depois da leitura, nada foi tocado e a resposta é 409.
  if (!(await atualizarAnuncioSe(db, tenant.id, propertyId, { whatsapp: efetivo }, { ...visto, whatsapp: a.campos.whatsapp }))) throw mudou()

  if (Object.keys(doImovel).length) {
    const mexeNoTitulo = CHAVES_DO_TITULO.some((k) => k !== 'whatsapp' && (doImovel as Record<string, unknown>)[k] !== undefined)
    await atualizarImovelDoAnuncio(db, tenant.id, propertyId, {
      campos: doImovel,
      titulo: mexeNoTitulo ? tituloDoAnuncio({ ...a.campos, ...doImovel }) : undefined,
    })
  }
  if (a.pendencia?.fotos) await promoverFotos(db, tenant.id, tenant.slug, propertyId, a.pendencia.fotos)

  // Publicar também é condicional: edição reenviada durante o passo acima muda `enviadaEm` e não vai ao ar sem nova conferência.
  const publicou = await atualizarAnuncioSe(
    db, tenant.id, propertyId,
    {
      situacao: 'no_ar',
      pendencia: null,
      publicadoEm: a.publicadoEm ?? now,
      expiraEm: new Date(agora.getTime() + DIAS_NO_AR * DIA_MS).toISOString(),
      motivoRecusa: null,
      recusadoEm: null,
      removidoPorAbusoEm: null,
      saiuDoArEm: null,
    },
    { ...visto, whatsapp: efetivo },
  )
  if (!publicou) throw mudou()
  await atualizarImovelDoAnuncio(db, tenant.id, propertyId, { status: 'active' })
  // Retirada por denúncia entre a publicação e o `active`: o imóvel volta a `draft` e ninguém recebe "aprovado".
  if (!(await confirmarNoArOuEsconder(db, tenant.id, propertyId))) throw mudou()

  const aprovado = await anuncioDoTenant(ctx, propertyId)
  await avisarAnunciante(ctx, aprovado, (origem) =>
    emailAnuncioAprovado({ nomeSite: tenant.name, codigo: aprovado.code, link: `${origem}/anunciar/${propertyId}` }),
  )
  return aprovado
}

function lerMotivo(corpo: unknown): string {
  const motivo = (corpo as { motivo?: unknown } | null)?.motivo
  const texto = typeof motivo === 'string' ? motivo.trim() : ''
  if (!texto) throw invalido('Informe o motivo da recusa.')
  if (texto.length > MOTIVO_MAX) throw invalido(`O motivo aceita até ${MOTIVO_MAX} caracteres.`)
  return texto
}

/**
 * Recusa. Edição de um anúncio no ar: descarta SÓ a edição (pendência e fotos pendentes, pelo mesmo helper do
 * anunciante e do cron) e o anúncio segue no ar com a versão aprovada; recusar o anúncio inteiro por causa de uma
 * edição tiraria do ar um anúncio bom. Anúncio novo: vira `recusado` (o anunciante pode corrigir e reenviar; sem
 * reenvio o ciclo o apaga 30 dias depois de `recusadoEm`). Anúncio no ar sem edição não passa por aqui: o caminho
 * para tirá-lo é a denúncia. A pendência é zerada ANTES de apagar os arquivos: se o Storage falhar sobra arquivo
 * privado (logado), nunca uma pendência apontando para o vazio.
 */
export async function recusar(ctx: Ctx, propertyId: string, corpo: unknown): Promise<Anuncio> {
  const db = ctx.db as Client
  const { tenant } = ctx
  const motivo = lerMotivo(corpo)
  const a = await anuncioDoTenant(ctx, propertyId)
  if (!esperaModeracao(a)) throw conflito('Este anúncio não está esperando moderação.')

  const edicao = a.situacao === 'no_ar'
  if (edicao) {
    await atualizarSituacao(db, tenant.id, propertyId, { pendencia: null })
    await descartarPendentes(db, tenant.slug, a)
  } else {
    await atualizarSituacao(db, tenant.id, propertyId, { situacao: 'recusado', recusadoEm: new Date().toISOString(), motivoRecusa: motivo })
  }

  const depois = await anuncioDoTenant(ctx, propertyId)
  await avisarAnunciante(ctx, depois, (origem) =>
    emailAnuncioRecusado({ nomeSite: tenant.name, codigo: depois.code, motivo, link: `${origem}/anunciar/${propertyId}`, edicao }),
  )
  return depois
}

export const listarDenuncias = (ctx: Ctx): Promise<DenunciaAnuncio[]> => listarDenunciasAbertas(ctx.db as Client, ctx.tenant.id)

/** Texto mostrado ao anunciante cujo anúncio saiu por denúncia; o conteúdo da denúncia NUNCA é repassado (quem denuncia é anônimo). */
const MOTIVO_REMOVIDO_POR_DENUNCIA = 'Anúncio removido após análise de uma denúncia.'

/**
 * Dá desfecho a uma denúncia.
 *
 * - `manter`: o anúncio fica como está e só a denúncia some da fila.
 * - `tirar_do_ar`: o anúncio vira `recusado`, e NÃO `fora_do_ar`. `renovar` só exige que o anúncio já tenha sido
 *   publicado (`publicadoEm`), então um `fora_do_ar` por denúncia voltaria ao ar com um clique do anunciante,
 *   e o golpe denunciado estaria de volta. `recusado` só volta por edição, que passa de novo pela moderação, e o
 *   ciclo o apaga em 30 dias. Alternativa descartada: um marcador de bloqueio próprio, que pediria coluna nova
 *   (migration) para algo que `recusado` já expressa. O imóvel sai de `active` ANTES de a situação mudar, pela mesma
 *   regra de "o que tira do público vem primeiro". Também recusa quem ainda está `fora_do_ar` ou `em_analise`.
 *   `removidoPorAbusoEm` guarda a marca: se o anunciante editar e reenviar, `recusado` vira `em_analise` e limpa motivo e
 *   data, mas a marca fica e aparece na fila, para o moderador saber que é reincidência. Só aprovar a zera.
 *   Edição pendente e fotos pendentes vão junto. As demais denúncias abertas do mesmo anúncio perdem o objeto e
 *   são encerradas na mesma operação.
 */
export async function resolverDenuncia(ctx: Ctx, denunciaId: string, corpo: unknown): Promise<{ ok: true }> {
  const db = ctx.db as Client
  const { tenant } = ctx
  const desfecho = (corpo as { desfecho?: unknown } | null)?.desfecho
  if (!(DESFECHOS_DENUNCIA as readonly unknown[]).includes(desfecho)) throw invalido('Desfecho inválido.')

  const denuncia = await buscarDenuncia(db, tenant.id, denunciaId)
  if (!denuncia) throw naoEncontrado('Denúncia não encontrada.')
  if (denuncia.resolvidaEm) throw conflito('Esta denúncia já foi resolvida.')

  const agora = new Date().toISOString()
  if ((desfecho as DesfechoDenuncia) === 'manter') {
    await resolverDenuncias(db, tenant.id, { id: denuncia.id }, agora)
    return { ok: true }
  }

  const a = await buscarAnuncio(db, tenant.id, denuncia.propertyId)
  if (a && (a.situacao === 'em_analise' || a.situacao === 'no_ar' || a.situacao === 'fora_do_ar')) {
    await atualizarImovelDoAnuncio(db, tenant.id, a.propertyId, { status: 'draft' })
    await atualizarSituacao(db, tenant.id, a.propertyId, {
      situacao: 'recusado', recusadoEm: agora, removidoPorAbusoEm: agora, motivoRecusa: MOTIVO_REMOVIDO_POR_DENUNCIA, pendencia: null,
    })
    // De novo, de propósito: um renovar/aprovar que conferiu a situação antes do `recusado` pode ter gravado `active`
    // entre o `draft` acima e a situação, e a releitura dele (`confirmarNoArOuEsconder`) ainda viu `no_ar`. Este
    // segundo `draft` vem depois do `recusado`, então nenhuma intercalação termina com o imóvel público. O primeiro
    // fica: é o que esconde o anúncio já, se a escrita da situação falhar.
    await atualizarImovelDoAnuncio(db, tenant.id, a.propertyId, { status: 'draft' })
    await descartarPendentes(db, tenant.slug, a)
    await avisarAnunciante(ctx, a, (origem) =>
      emailAnuncioRecusado({ nomeSite: tenant.name, codigo: a.code, motivo: MOTIVO_REMOVIDO_POR_DENUNCIA, link: `${origem}/anunciar/${a.propertyId}` }),
    )
  }
  await resolverDenuncias(db, tenant.id, { propertyId: denuncia.propertyId }, agora)
  return { ok: true }
}

/**
 * Cadastro de anunciante em nome do proprietário (atendimento assistido).
 *
 * O usuário nasce por `generateLink({ type: 'invite' })`: o convite de uso único é o link do e-mail "assumir conta",
 * e o aceite dos termos acontece quando o dono abre a tela (`conta/assumir`); até lá `termosAceitosEm` fica nulo.
 * `consentimentoVerbal: true` é obrigatório: é o registro de que o proprietário autorizou o cadastro, com a data.
 *
 * Usuário que JÁ existia nunca é tocado, e há três barreiras: (1) anunciante deste tenant com o e-mail é 409 antes
 * de chamar o Auth (é o caso de repetir o convite cujo e-mail não saiu: o registro do primeiro convite segue de
 * pé; alternativa descartada, reenviar um convite novo para o mesmo usuário, que exigiria regenerar o link por uma
 * rota própria só para este caso raro); (2) o GoTrue devolve `email_exists` para usuário CONFIRMADO, e é 409; (3)
 * para usuário NÃO confirmado (convite de gestão pendente, cliente da Área do Cliente, convite anterior) o GoTrue
 * devolve sucesso com o id DELE, então `created_at` de antes desta chamada também é 409. Sem (3) o rollback abaixo
 * apagaria a conta alheia (e, em cascata, o anunciante e os anúncios do primeiro convite), ou, se o insert passasse,
 * a conta ganharia papel de anunciante sem o dono saber. O rollback (`desfazerUsuarioCriado`, o mesmo do cadastro
 * público) só apaga usuário criado por esta chamada, sem 23505, sem anunciante deste tenant (o proprietário que se
 * cadastrou pelo site segundos antes cai na janela de 10 s) e sem outro papel; na dúvida, não apaga.
 *
 * O 409 diz que o e-mail já tem conta: quem chama é a equipe autenticada, que precisa saber para orientar o
 * proprietário (o cadastro público responde 202 igual para tudo, para não virar verificador de contas).
 *
 * O link NUNCA volta na resposta: com ele, a equipe poderia assumir a conta no lugar do dono. Se o e-mail falha,
 * `emailEnviado: false` e é preciso pedir outro. Nada aqui registra o e-mail em log.
 */
export async function criarAnuncianteEmNome(ctx: Ctx, corpo: unknown): Promise<{ anunciante: Anunciante; emailEnviado: boolean }> {
  const db = ctx.db as Client
  const { tenant, membro } = ctx
  const b = (corpo ?? {}) as Record<string, unknown>
  const nome = typeof b.nome === 'string' ? b.nome.trim() : ''
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
  const whatsapp = typeof b.whatsapp === 'string' ? normalizarWhatsapp(b.whatsapp) : null
  if (!nome || nome.length > NOME_MAX) throw invalido(`Informe o nome (até ${NOME_MAX} caracteres).`)
  if (!FORMATO_EMAIL.test(email) || email.length > EMAIL_MAX) throw invalido('E-mail inválido.')
  if (!whatsapp) throw invalido('WhatsApp inválido. Informe DDD e número.')
  if (b.consentimentoVerbal !== true) throw invalido('É preciso confirmar o consentimento verbal do proprietário.')

  if (await buscarAnunciantePorEmail(db, tenant.id, email)) throw conflito('Já existe um anunciante com este e-mail.')

  const origem = await portalOrigin(db as ReturnType<typeof serviceSupabase>, tenant)
  const destino = `${origem}/anunciar/assumir`
  const marco = marcoAntesDeCriar()
  const { data, error } = await db.auth.admin.generateLink({ type: 'invite', email, options: { redirectTo: destino } })
  if (error) {
    if (emailJaRegistrado(error)) throw conflito('Já existe uma conta com este e-mail.')
    logError('classificados.moderacao.convite_falhou', { tenant: tenant.slug, code: (error as { code?: string }).code })
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível criar a conta. Tente novamente.' })
  }
  const userId = data?.user?.id
  const link = linkDeAcesso(destino, data?.properties)

  if (userId && !criadoNestaChamada(data?.user, marco)) throw conflito('Já existe uma conta com este e-mail.')

  if (!userId || !link) {
    logError('classificados.moderacao.convite_sem_link', { tenant: tenant.slug })
    if (userId) await desfazerUsuarioCriado(db, tenant, userId, null, 'classificados.moderacao')
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível criar a conta. Tente novamente.' })
  }

  let anunciante: Anunciante
  try {
    anunciante = await criarAnunciante(db, tenant.id, {
      userId,
      nome,
      email,
      whatsapp,
      termosAceitosEm: null,
      criadoPor: membro.userId,
      consentimentoVerbalEm: new Date().toISOString(),
    })
  } catch (e) {
    // Sem a linha o usuário ficaria preso: e-mail "já registrado" e nenhuma conta de anunciante.
    logError('classificados.moderacao.anunciante_falhou', { tenant: tenant.slug, code: (e as { code?: string }).code })
    await desfazerUsuarioCriado(db, tenant, userId, e, 'classificados.moderacao')
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível criar a conta. Tente novamente.' })
  }

  return { anunciante, emailEnviado: await enviarConviteAssumir(ctx, email, link, anunciante.id) }
}

/** O e-mail "assumir conta". Falha não lança: quem chama devolve `emailEnviado: false` e a equipe reenvia. */
async function enviarConviteAssumir(ctx: Ctx, email: string, link: string, anuncianteId: string): Promise<boolean> {
  const { tenant } = ctx
  try {
    const r = await enviarEmail({
      para: email,
      ...emailAssumirConta({ nomeSite: tenant.name, link }),
      remetente: { nome: tenant.name, endereco: await remetenteDoTenant(tenant), replyTo: tenant.email },
    })
    return r.enviado
  } catch (e) {
    logWarn('classificados.moderacao.assumir_email_falhou', { tenant: tenant.slug, anuncianteId, erro: e instanceof Error ? e.name : 'desconhecido' })
    return false
  }
}

/**
 * Reenvia o convite de assumir conta (B11). O link é de uso único e expira, e a spec diz "expirou, gera outro".
 *
 * Só para conta criada em nome do dono (`criadoPor`) e ainda não assumida (`termosAceitosEm` nulo): o anunciante que
 * se cadastrou sozinho usa "esqueci a senha", e o que já assumiu não precisa de convite. O anunciante sai do id da URL
 * filtrado pelo tenant do contexto (404 se for de outro); e-mail e tenant do corpo são ignorados, e o convite vai ao
 * e-mail GRAVADO, nunca a um digitado agora: senão a equipe poderia mandar a posse da conta para outro endereço.
 *
 * O GoTrue gera convite novo para usuário existente e NÃO confirmado (o token anterior deixa de valer) e recusa o
 * confirmado com `email_exists`, que vira 409. O id devolvido tem de ser o do anunciante: se não for, o e-mail da
 * linha aponta para outra conta do pool e nada é enviado. Alternativa descartada: link de recuperação de senha, que
 * pularia a tela de assumir (aceite dos termos) e confirmaria o e-mail sem o aceite registrado.
 */
export async function reenviarConvite(ctx: Ctx, anuncianteId: string): Promise<{ emailEnviado: boolean }> {
  const db = ctx.db as Client
  const { tenant } = ctx
  const anunciante = await buscarAnunciantePorId(db, tenant.id, anuncianteId)
  if (!anunciante) throw naoEncontrado('Anunciante não encontrado.')
  if (!anunciante.criadoPor) throw conflito('Esta conta foi criada pelo próprio anunciante. Ele pode usar "Esqueci a senha".')
  if (anunciante.termosAceitosEm) throw conflito('Esta conta já foi assumida pelo proprietário.')
  const userId = await usuarioDoAnunciante(db, tenant.id, anunciante.id)

  const origem = await portalOrigin(db as ReturnType<typeof serviceSupabase>, tenant)
  const destino = `${origem}/anunciar/assumir`
  const { data, error } = await db.auth.admin.generateLink({ type: 'invite', email: anunciante.email, options: { redirectTo: destino } })
  if (error) {
    if (emailJaRegistrado(error)) throw conflito('Esta conta já foi assumida pelo proprietário.')
    logError('classificados.moderacao.reenvio_falhou', { tenant: tenant.slug, anuncianteId: anunciante.id, code: (error as { code?: string }).code })
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível gerar o convite. Tente novamente.' })
  }
  if (!userId || data?.user?.id !== userId) {
    logError('classificados.moderacao.reenvio_outro_usuario', { tenant: tenant.slug, anuncianteId: anunciante.id })
    throw conflito('O e-mail deste anunciante pertence a outra conta. Fale com o suporte.')
  }
  const link = linkDeAcesso(destino, data?.properties)
  if (!link) {
    logError('classificados.moderacao.convite_sem_link', { tenant: tenant.slug })
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível gerar o convite. Tente novamente.' })
  }
  return { emailEnviado: await enviarConviteAssumir(ctx, anunciante.email, link, anunciante.id) }
}

/**
 * Anúncio criado pela /gestao para um anunciante do tenant. O anunciante vem da URL, mas passa por
 * `buscarAnunciantePorId` com o tenant do contexto: id de outro tenant é 404. Cria como na rota do anunciante
 * (em análise, limite de 3, sem fotos no POST) e sem exigir e-mail confirmado nem aceite dos termos: o
 * proprietário ainda não assumiu a conta, que é a razão do cadastro assistido.
 */
export async function criarAnuncioEmNome(ctx: Ctx, anuncianteId: string, corpo: unknown): Promise<AnuncioDoAnunciante> {
  const anunciante = await buscarAnunciantePorId(ctx.db as Client, ctx.tenant.id, anuncianteId)
  if (!anunciante) throw naoEncontrado('Anunciante não encontrado.')
  return criarAnuncioSemConferirEmail(
    ctx.db as Client,
    { emNome: true, tenant: ctx.tenant, anunciante: { id: anunciante.id, criadoPor: anunciante.criadoPor } },
    corpo,
  )
}

/** Anunciante da URL no tenant do contexto, ou 404; a sessão "em nome" (`emNome: true`) que as funções de anúncio recebem. */
async function sessaoEmNome(ctx: Ctx, anuncianteId: string): Promise<SessaoAnunciante> {
  const anunciante = await buscarAnunciantePorId(ctx.db as Client, ctx.tenant.id, anuncianteId)
  if (!anunciante) throw naoEncontrado('Anunciante não encontrado.')
  return { emNome: true, tenant: ctx.tenant, anunciante: { id: anunciante.id, criadoPor: anunciante.criadoPor } }
}

/**
 * Foto enviada pela /gestao para o anúncio de um anunciante. Mesma função do upload do anunciante
 * (`adicionarFotosAnuncio`): teto de 15, validação de bytes, bucket privado; ela confere o anúncio por tenant E
 * anunciante antes de escrever. Os três ids vêm do contexto e da URL, nunca do corpo.
 */
export async function adicionarFotosEmNome(ctx: Ctx, anuncianteId: string, propertyId: string, corpo: unknown) {
  const s = await sessaoEmNome(ctx, anuncianteId)
  return adicionarFotosAnuncio(ctx.db as Client, { id: ctx.tenant.id, slug: ctx.tenant.slug }, s.anunciante.id, propertyId, corpo)
}

/** Edição em nome do anunciante: a mesma regra do PUT dele (preço direto, o resto em pendência, plano de fotos), sem a conferência de e-mail. */
export async function editarAnuncioEmNome(ctx: Ctx, anuncianteId: string, propertyId: string, corpo: unknown): Promise<AnuncioDoAnunciante> {
  return editarAnuncioDaSessao(ctx.db as Client, await sessaoEmNome(ctx, anuncianteId), propertyId, corpo)
}
