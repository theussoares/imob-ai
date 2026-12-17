import type { SupabaseClient } from '@supabase/supabase-js'
import {
  apagarAnuncio,
  apagarAnunciante,
  listarArquivosDosAnuncios,
  listarUrlsDasFotos,
} from '~~/server/repositories/classificados.repository'
import { BUCKET_PENDENTES, apagarPendentes, caminhoPublico, removerLogando } from '~~/server/utils/classificados-fotos'
import { BUCKET_FOTOS_IMOVEL } from '~~/server/utils/gestao-fotos'

type Client = SupabaseClient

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
async function temOutroPapel(db: Client, tenantId: string, userId: string): Promise<boolean> {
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

  const urls = await listarUrlsDasFotos(db, anuncios.map((a) => a.propertyId))
  const publicas = urls.map((u) => caminhoPublico(u, tenant.slug)).filter((c): c is string => !!c)
  await removerLogando(db, BUCKET_FOTOS_IMOVEL, [...new Set(publicas)], 'classificados.conta.apagar_fotos', { tenant: tenant.slug, anuncianteId })

  for (const a of anuncios) {
    const pendentes = [...a.fotosPendentes]
    // Também o que subiu e ainda não entrou na lista (envio sem salvar a edição).
    const prefixo = `${tenant.slug}/${a.propertyId}`
    try {
      const { data, error } = await db.storage.from(BUCKET_PENDENTES).list(prefixo, { limit: 100 })
      if (error) throw error
      for (const o of (data ?? []) as { name: string; id: string | null }[]) if (o.id) pendentes.push(`${prefixo}/${o.name}`)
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
