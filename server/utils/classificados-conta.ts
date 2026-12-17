import type { SupabaseClient } from '@supabase/supabase-js'
import {
  apagarAnuncio,
  apagarAnunciante,
  buscarAnunciantePorUsuario,
  listarArquivosDosAnuncios,
} from '~~/server/repositories/classificados.repository'
import { apagarFotosPublicas, apagarPendentes, arquivosPendentes } from '~~/server/utils/classificados-fotos'

type Client = SupabaseClient

/** O GoTrue recusa signup/convite de e-mail CONFIRMADO com `email_exists`; a mensagem é o plano B de versões antigas. */
export function emailJaRegistrado(e: { code?: string; message?: string }): boolean {
  return e.code === 'email_exists' || e.code === 'user_already_exists' || /already.*registered/i.test(e.message ?? '')
}

/**
 * Folga para o relógio do GoTrue (outro servidor) andar à frente ou atrás deste: sem ela um usuário que a chamada
 * acabou de criar pareceria antigo. Um usuário antigo de verdade tem horas ou dias, bem além dos 10 s.
 */
const FOLGA_RELOGIO_MS = 10_000

/** Marco tirado ANTES de `generateLink`: usuário com `created_at` anterior a ele já existia. */
export const marcoAntesDeCriar = (): number => Date.now() - FOLGA_RELOGIO_MS

/**
 * O usuário que `generateLink` devolveu nasceu nesta chamada? Para e-mail existente e NÃO confirmado (cadastro
 * anterior sem clique no link, convite pendente da equipe, cliente da Área do Cliente que nunca ativou) o GoTrue não
 * recusa: devolve sucesso com o id DELE. Sem esta pergunta, o rollback de quem chama apagaria a conta alheia e, se o
 * insert passasse, a conta ganharia papel de anunciante com nome e WhatsApp de quem digitou. Sem `created_at` a
 * resposta é "não": na dúvida, o usuário é tratado como de outra pessoa.
 */
export function criadoNestaChamada(user: { created_at?: string | null } | null | undefined, marco: number): boolean {
  const t = user?.created_at ? Date.parse(user.created_at) : NaN
  return Number.isFinite(t) && t >= marco
}

/**
 * Desfaz o usuário do Auth que a chamada acabou de criar quando a linha do anunciante não foi gravada; sem isto ele
 * ficaria preso ("e-mail já registrado" e nenhuma conta de anunciante). Usado pelo cadastro público e pelo cadastro
 * em nome, que tinham cada um a sua versão, e a do cadastro público não tinha guarda nenhuma.
 *
 * NÃO apaga, e devolve `false`, quando:
 *  - o insert falhou por duplicidade (23505): a linha (tenant, usuário) existe, logo outra chamada (um segundo
 *    cadastro em paralelo, a equipe cadastrando o mesmo e-mail) chegou antes. A janela de 10 s de
 *    `criadoNestaChamada` não distingue as duas, e apagar levaria, em cascata, a linha e os anúncios de lá;
 *  - existe anunciante DESTE tenant para o usuário, mesmo sem 23505 (o erro pode ter sido outro com a linha já
 *    gravada por quem correu junto). `temOutroPapel` não olha o próprio tenant, de propósito;
 *  - o usuário tem outro papel na plataforma (`temOutroPapel`);
 *  - qualquer uma dessas leituras falha: na dúvida não se apaga conta nenhuma.
 * Cada "não apaga" vira `<rótulo>.desfazer_usuario_mantido` com o motivo e o id do usuário: o usuário mantido pode
 * ficar sem linha de anunciante, sem conseguir se recadastrar nem recuperar a senha, e sem o log o suporte não teria
 * por onde achá-lo (N3 da re-revisão de 17/12). Nunca o e-mail, nem a mensagem do erro de leitura, que pode citá-lo.
 */
export async function desfazerUsuarioCriado(
  db: Client,
  tenant: { id: string; slug: string },
  userId: string,
  erroDoInsert: unknown,
  rotulo: string,
): Promise<boolean> {
  const manter = (motivo: 'duplicidade' | 'anunciante_do_tenant' | 'outro_papel' | 'leitura_falhou') => {
    logWarn(`${rotulo}.desfazer_usuario_mantido`, { tenant: tenant.slug, userId, motivo })
    return false
  }
  if ((erroDoInsert as { code?: string } | null)?.code === '23505') return manter('duplicidade')
  try {
    if (await buscarAnunciantePorUsuario(db, tenant.id, userId)) return manter('anunciante_do_tenant')
    if (await temOutroPapel(db, tenant.id, userId)) return manter('outro_papel')
  } catch {
    return manter('leitura_falhou')
  }
  const { error } = await db.auth.admin.deleteUser(userId)
  if (error) {
    logError(`${rotulo}.desfazer_usuario_falhou`, { tenant: tenant.slug })
    return false
  }
  return true
}

/**
 * O usuário do Auth tem outro papel na plataforma? O pool de Auth é um só (painel,
 * Área do Cliente, gestão e classificados), então apagar o usuário de quem também é
 * membro ou cliente de QUALQUER imobiliária derrubaria o acesso dele lá.
 *
 * ⚠️ Estas consultas NÃO filtram por tenant, de propósito, e é a única exceção ao
 * invariante 1 deste fluxo: a pergunta é "esta conta existe em algum outro lugar?",
 * e filtrar pelo tenant dos classificados responderia sempre "não". Só lê a
 * existência (`user_id`, limit 1); nada sai no payload.
 *
 * Erro de leitura LANÇA: na dúvida, não se apaga conta nenhuma.
 */
export async function temOutroPapel(db: Client, tenantId: string, userId: string): Promise<boolean> {
  // O mesmo usuário pode ser anunciante de outro tenant (índice único é por tenant + usuário): apagar o Auth
  // levaria, em cascata, a linha e os anúncios de lá, e deixaria imóveis e fotos órfãos.
  const { data: outros, error: e0 } = await db
    .from('classificados_anunciantes')
    .select('user_id')
    .eq('user_id', userId)
    .neq('tenant_id', tenantId)
    .limit(1)
  if (e0) throw e0
  if (outros?.length) return true
  for (const tabela of ['tenant_members', 'gestao_members', 'portal_users']) {
    const { data, error } = await db.from(tabela).select('user_id').eq('user_id', userId).limit(1)
    if (error) throw error
    if (data?.length) return true
  }
  return false
}

/**
 * Exclusão de conta de anunciante (LGPD). É o caminho para o qual o comentário da
 * migration 0076 aponta: o cascade do banco não alcança `properties`, nem fotos
 * públicas, nem o bucket privado, então tudo é apagado aqui, explicitamente.
 *
 * Ordem pensada para a nova tentativa funcionar se algo cair no meio: (1) decide
 * se o Auth fica (erro de leitura aborta antes de apagar qualquer coisa); (2)
 * arquivos, que se refazem sozinhos (listar de novo e apagar é idempotente);
 * (3) imóveis; (4) o usuário do Auth, ANTES da linha do anunciante: o cascade da FK
 * leva a linha junto, e se o Auth falhar a linha continua lá, o login continua
 * valendo e o anunciante consegue tentar de novo. Apagar a linha antes deixaria
 * conta no Auth sem como entrar para pedir a exclusão outra vez.
 *
 * Falha de Storage só vira log (sem dado pessoal): não pode impedir a exclusão do
 * dado em banco, que é o que identifica a pessoa. Foto órfã sem linha não tem a quem
 * pertencer; a pasta é do slug do tenant e fica visível para limpeza.
 */
export async function excluirContaAnunciante(
  db: Client,
  tenant: { id: string; slug: string },
  userId: string,
  anuncianteId: string,
): Promise<{ authApagado: boolean }> {
  const manterAuth = await temOutroPapel(db, tenant.id, userId)

  const anuncios = await listarArquivosDosAnuncios(db, tenant.id, anuncianteId)

  await apagarFotosPublicas(db, tenant.slug, anuncios.map((a) => a.propertyId), { anuncianteId })

  for (const a of anuncios) {
    const pendentes = [...a.fotosPendentes]
    // Também o que subiu e ainda não entrou na lista (envio sem salvar a edição).
    const prefixo = `${tenant.slug}/${a.propertyId}`
    try {
      pendentes.push(...(await arquivosPendentes(db, tenant.slug, a.propertyId)))
    } catch (e) {
      logWarn('classificados.conta.listar_pendentes', { tenant: tenant.slug, propertyId: a.propertyId, reason: errMessage(e) })
    }
    await apagarPendentes(db, pendentes.filter((p) => p.startsWith(`${prefixo}/`) && !p.includes('..')))
  }

  for (const a of anuncios) await apagarAnuncio(db, tenant.id, a.propertyId)

  if (!manterAuth) {
    const { error } = await db.auth.admin.deleteUser(userId)
    if (error) throw error
  }
  await apagarAnunciante(db, tenant.id, anuncianteId)

  logWarn('classificados.conta.excluida', { tenant: tenant.slug, anuncianteId, authApagado: !manterAuth, anuncios: anuncios.length })
  return { authApagado: !manterAuth }
}
