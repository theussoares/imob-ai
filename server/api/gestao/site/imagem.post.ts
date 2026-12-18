import { exigirPermissao, requireGestaoMember } from '~~/server/utils/gestao-auth'
import { caminhoImagemSite, DESTINO_IMAGEM_SITE, lerImagemSite } from '~~/server/utils/gestao-site-imagem'

/**
 * Envia uma imagem do site (logo, logo escura, ícone ou foto do hero) para o Storage e devolve a URL pública.
 * NÃO altera o tenant: quem grava a URL é o `PUT /api/gestao/site`, quando a pessoa salva. Assim enviar e
 * desistir não deixa o site apontando para uma imagem que ninguém confirmou (o arquivo órfão fica no bucket).
 *
 * Permissão `site`. Tenant e pasta vêm da sessão, nunca do corpo. Ver o porquê do data URL em
 * `server/utils/gestao-site-imagem.ts`.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  exigirPermissao(ctx, 'site')

  const lido = lerImagemSite(await readBody(event))
  if (!lido.ok) throw createError({ statusCode: 422, statusMessage: lido.erro })

  const destino = DESTINO_IMAGEM_SITE[lido.alvo]
  const caminho = caminhoImagemSite(ctx.tenant.slug, destino.prefixo, Date.now(), lido.ext)
  const { error } = await ctx.db.storage.from(destino.bucket).upload(caminho, lido.bytes, {
    upsert: false,
    cacheControl: '31536000',
    contentType: lido.tipo,
  })
  if (error) {
    logError('gestao.site_imagem_falhou', { tenant: ctx.tenant.slug, alvo: lido.alvo, erro: error.message })
    throw createError({ statusCode: 502, statusMessage: 'Não foi possível enviar a imagem. Tente de novo.' })
  }
  return { url: ctx.db.storage.from(destino.bucket).getPublicUrl(caminho).data.publicUrl }
})
