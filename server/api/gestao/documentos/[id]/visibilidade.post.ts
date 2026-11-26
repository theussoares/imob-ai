import { exigirPermissao, requireGestaoMember } from '~~/server/utils/gestao-auth'
import { auditarDocumento } from '~~/server/utils/gestao-documento-evento'
import { alterarVisibilidade } from '~~/server/utils/gestao-documentos'

/** Liga/desliga o documento da locação na Área do Cliente (`enviarDocs`). Corpo: `{ visivel: boolean }`. */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  exigirPermissao(ctx, 'enviarDocs')
  const id = idDeRota(getRouterParam(event, 'id'))
  const corpo = (await readBody(event)) as { visivel?: unknown } | null
  const doc = await alterarVisibilidade(ctx, id, corpo?.visivel)
  await auditarDocumento(ctx, doc.visivelCliente ? 'Liberou o documento na Área do Cliente' : 'Ocultou o documento da Área do Cliente', doc.id)
  return doc
})
