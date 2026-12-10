import sharp from 'sharp'
import { svgIconeGestao } from '~~/server/utils/gestao-icone'
import { getHostname } from '~~/server/utils/tenant'
import { ICONES_GESTAO_ARQUIVOS, ehArquivoIconeGestao } from '~~/shared/pwa-gestao-icone'
import { isAdminHost } from '~~/shared/utils/admin-host'
import { letraDoIcone } from '~~/shared/utils/nome-curto'

/**
 * Ícone do app de vistoria em PNG, com a letra da imobiliária deste host.
 *
 * Rota, e não arquivo em `public/`, porque a letra varia por tenant. PNG porque o Chrome exige PNG nos
 * ícones de instalação e o iPhone só aceita PNG no `apple-touch-icon`.
 *
 * Sem conferir a flag de vistorias, pelo mesmo motivo do manifest: lê-la exigiria sessão, e o ícone só
 * mostra uma letra do nome que o site público já mostra. O tenant vem do middleware.
 *
 * 404 no host do painel, como o manifest do gestão: o /gestao não mora lá.
 */
export default defineEventHandler(async (event) => {
  const arquivo = getRouterParam(event, 'arquivo')
  if (!ehArquivoIconeGestao(arquivo) || isAdminHost(getHostname(event))) {
    throw createError({ statusCode: 404, statusMessage: 'Ícone não encontrado.' })
  }

  const { tamanho, forma } = ICONES_GESTAO_ARQUIVOS[arquivo]
  const letra = letraDoIcone(event.context.tenant?.name)
  const png = await sharp(Buffer.from(svgIconeGestao(letra, forma))).resize(tamanho, tamanho).png().toBuffer()

  setHeader(event, 'content-type', 'image/png')
  // Um dia, e não `immutable`: a URL leva a letra (`?v=`), mas a rota responde pelo host, e um ícone
  // guardado para sempre sobreviveria a qualquer troca de desenho.
  setHeader(event, 'cache-control', 'public, max-age=86400')
  return png
})
