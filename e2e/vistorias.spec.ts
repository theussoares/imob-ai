import { createHash, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, request as novoRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { LOCACAO_A } from './support/dados'
import { apiDoPortal, entrarNoPortal } from './support/portal'
import { service } from './support/supabase'
import { apagarAmbiente, criarAmbiente, type Ambiente } from './support/tenant'

/**
 * Vistorias de ponta a ponta, no banco e no bucket de verdade.
 *
 * Os testes de unidade cobrem as regras com `fakeSupabase`; o que só este spec mede é o caminho que nunca rodou
 * antes da produção: as tabelas e o trigger da 0067, a URL assinada do Storage, a conferência dos bytes, o
 * limite do bucket `gestao-vistorias` e o portal lendo o que o gestão gravou. Um tenant `e2e-*` próprio, como
 * os outros specs — nada encosta na `demo`.
 *
 * O login do gestão pede o código por e-mail, que um teste não recebe. As contas aqui são descartáveis e
 * ganham a sessão verificada direto em `gestao_sessions`, pela service role: é o mesmo registro que
 * `codigo.post.ts` grava depois do código certo. O que fica de fora é só o envio e a conferência do código,
 * cobertos em `test/server/gestao-otp*.test.ts`. Alternativa descartada: ler o código do log do dev server —
 * acopla o spec ao formato do log e não funciona contra um servidor reaproveitado.
 *
 * O decurso dos 5 dias e o expurgo NÃO rodam aqui: os dois vivem dentro de crons que percorrem todos os
 * tenants, e chamá-los de um teste mexeria em imobiliária real. Ficam nos testes de unidade.
 *
 * Serial: cada passo depende do estado que o anterior deixou (rascunho → revisão → publicada → contestada →
 * adendo → aceita).
 */
test.describe.configure({ mode: 'serial' })

const BASE = 'http://localhost:3000'
const MB = 1024 * 1024

/** Os primeiros bytes bastam: o servidor confere a família pela assinatura, não decodifica a imagem. */
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2048)])
/** `ftyp` no byte 4 é o que o servidor aceita como vídeo (MP4 e MOV). */
function video(tamanho: number): Buffer {
  const b = Buffer.alloc(tamanho)
  b.write('ftypisom', 4, 'ascii')
  return b
}

interface Equipe {
  userId: string
  membroId: string
  api: APIRequestContext
}

let amb: Ambiente
let dono: Equipe
let vistoriador: Equipe
let vistoriaId = ''
let versao = 0
let itemId = ''
let ambienteId = ''

/** Conta do gestão com sessão já verificada (ver o comentário do arquivo). */
async function criarEquipe(perfil: 'dono' | 'vistoriador'): Promise<Equipe> {
  const sb = service()
  const runId = amb.slug.slice(4)
  const email = `${perfil}-${runId}@e2e.invalid`
  const senha = `E2e!${randomUUID()}`
  const { data: conta, error: erroConta } = await sb.auth.admin.createUser({ email, password: senha, email_confirm: true })
  if (erroConta || !conta.user) throw new Error(`não criou a conta ${perfil}: ${erroConta?.message}`)
  const userId = conta.user.id

  const { data: membro, error: erroMembro } = await sb
    .from('gestao_members')
    .insert({ tenant_id: amb.tenantId, user_id: userId, email, nome: `${perfil} ${runId}`, perfil, convidado_por: 'E2E' })
    .select('id')
    .single()
  if (erroMembro || !membro) {
    await sb.auth.admin.deleteUser(userId)
    throw new Error(`não criou o membro ${perfil}: ${erroMembro?.message}`)
  }

  const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: login, error: erroLogin } = await anon.auth.signInWithPassword({ email, password: senha })
  if (erroLogin || !login.session) throw new Error(`login do ${perfil} falhou: ${erroLogin?.message}`)
  const token = login.session.access_token
  const sessionId = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')).session_id as string
  const { error: erroSessao } = await sb
    .from('gestao_sessions')
    .insert({ session_id: sessionId, tenant_id: amb.tenantId, user_id: userId })
  if (erroSessao) throw new Error(`não gravou a sessão do ${perfil}: ${erroSessao.message}`)

  const api = await novoRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { Authorization: `Bearer ${token}` } })
  return { userId, membroId: membro.id as string, api }
}

/** `?tenant=` em toda chamada: é o atalho de dev que resolve o tenant descartável sem domínio. */
const rota = (caminho: string) => `${caminho}${caminho.includes('?') ? '&' : '?'}tenant=${amb.slug}`

async function chamar(quem: Equipe, metodo: 'GET' | 'POST' | 'PUT', caminho: string, corpo?: unknown) {
  const r = await quem.api.fetch(rota(caminho), { method: metodo, data: corpo })
  const texto = await r.text()
  let json: any = texto
  try {
    json = JSON.parse(texto)
  } catch {
    // página de erro em HTML: fica como texto, para a mensagem da asserção mostrar o que veio
  }
  return { status: r.status(), json }
}

/** PUT direto na URL assinada do Storage, como o aparelho faz. Devolve o status do Storage. */
async function subir(uploadUrl: string, bytes: Buffer, mime: string): Promise<number> {
  const r = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': mime, 'x-upsert': 'false' }, body: new Uint8Array(bytes) })
  await r.text()
  return r.status
}

async function ligarVistorias(ligada: boolean) {
  const { error } = await service()
    .from('tenant_features')
    .upsert({ tenant_id: amb.tenantId, feature: 'vistorias', enabled: ligada }, { onConflict: 'tenant_id,feature' })
  if (error) throw new Error(`não mexi na flag vistorias: ${error.message}`)
}

/**
 * Página num contexto próprio (cada papel com o seu login), fechado no fim do teste. Sem fechar, as sessões do
 * portal ficariam abertas consultando a API enquanto os testes seguintes rodam.
 */
const contextos: BrowserContext[] = []
let navegador: Browser
async function abrir(opcoes: Parameters<Browser['newContext']>[0] = {}): Promise<Page> {
  const ctx = await navegador.newContext(opcoes)
  contextos.push(ctx)
  return ctx.newPage()
}
test.beforeEach(({ browser }) => {
  navegador = browser
})
test.afterEach(async () => {
  await Promise.all(contextos.splice(0).map((c) => c.close()))
})

test.beforeAll(async () => {
  test.setTimeout(120_000)
  amb = await criarAmbiente()
  dono = await criarEquipe('dono')
  vistoriador = await criarEquipe('vistoriador')
})

test.afterAll(async () => {
  await dono?.api.dispose()
  await vistoriador?.api.dispose()
  if (amb) await apagarAmbiente(amb.slug)
})

test('sem a flag `vistorias`, o módulo não existe para o tenant', async () => {
  const r = await chamar(dono, 'GET', '/api/gestao/vistorias')
  expect(r.status, JSON.stringify(r.json)).toBe(404)
  await ligarVistorias(true)
  const depois = await chamar(dono, 'GET', '/api/gestao/vistorias')
  expect(depois.status, JSON.stringify(depois.json)).toBe(200)
})

test('dono cria a entrada e atribui ao vistoriador; o laudo nasce da lista padrão', async () => {
  const r = await chamar(dono, 'POST', '/api/gestao/vistorias', { locacaoId: LOCACAO_A, tipo: 'entrada', vistoriadorId: vistoriador.membroId })
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  expect(r.json.estado).toBe('rascunho')
  expect(r.json.laudo.ambientes.length).toBeGreaterThan(3)
  vistoriaId = r.json.id
  versao = r.json.versao
  ambienteId = r.json.laudo.ambientes[0].id
  itemId = r.json.laudo.ambientes[0].itens[0].id

  // A segunda entrada solta na mesma locação é recusada: uma por tipo.
  const outra = await chamar(dono, 'POST', '/api/gestao/vistorias', { locacaoId: LOCACAO_A, tipo: 'entrada', vistoriadorId: vistoriador.membroId })
  expect(outra.status).toBe(409)
})

test('vistoriador grava o laudo com a versão lida; versão velha é conflito', async () => {
  const atual = await chamar(vistoriador, 'GET', `/api/gestao/vistorias/${vistoriaId}`)
  expect(atual.status, JSON.stringify(atual.json)).toBe(200)
  // A visão do vistoriador não traz o que é da gestão.
  expect(atual.json).not.toHaveProperty('eventos')
  const laudo = structuredClone(atual.json.laudo)
  const item = laudo.ambientes[0].itens[0]
  item.estado = 'bom'
  item.observacao = 'Pequeno risco no canto, registrado na foto.'

  const r = await chamar(vistoriador, 'PUT', `/api/gestao/vistorias/${vistoriaId}/laudo`, { laudo, versao })
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  expect(r.json.versao).toBe(versao + 1)

  const velha = await chamar(vistoriador, 'PUT', `/api/gestao/vistorias/${vistoriaId}/laudo`, { laudo, versao })
  expect(velha.status).toBe(409)
  versao = r.json.versao
})

test('foto do item sobe pela URL assinada e é confirmada com o hash dos bytes', async () => {
  const midiaId = randomUUID()
  const pedido = { id: midiaId, alvoTipo: 'item', alvoId: itemId, tipo: 'foto', mime: 'image/jpeg', tamanho: JPEG.length, capturadaEm: new Date().toISOString() }
  const reserva = await chamar(vistoriador, 'POST', `/api/gestao/vistorias/${vistoriaId}/midias`, pedido)
  expect(reserva.status, JSON.stringify(reserva.json)).toBe(200)
  expect(reserva.json.jaConfirmada).toBe(false)
  expect(await subir(reserva.json.uploadUrl, JPEG, 'image/jpeg')).toBe(200)

  const conf = await chamar(vistoriador, 'POST', `/api/gestao/vistorias/${vistoriaId}/midias/${midiaId}/confirmar`)
  expect(conf.status, JSON.stringify(conf.json)).toBe(200)
  expect(conf.json.sha256).toBe(createHash('sha256').update(JPEG).digest('hex'))

  // Reenvio do mesmo id (a fila do aparelho repete): resposta, não erro.
  const repetida = await chamar(vistoriador, 'POST', `/api/gestao/vistorias/${vistoriaId}/midias`, pedido)
  expect(repetida.json).toEqual({ jaConfirmada: true })
})

test('arquivo que não é foto é recusado na confirmação e sai do bucket', async () => {
  const midiaId = randomUUID()
  const falso = Buffer.from('isto não é um JPEG, é texto com a extensão errada')
  const reserva = await chamar(vistoriador, 'POST', `/api/gestao/vistorias/${vistoriaId}/midias`, {
    id: midiaId, alvoTipo: 'item', alvoId: itemId, tipo: 'foto', mime: 'image/jpeg', tamanho: falso.length,
  })
  expect(reserva.status, JSON.stringify(reserva.json)).toBe(200)
  expect(await subir(reserva.json.uploadUrl, falso, 'image/jpeg')).toBe(200)
  const conf = await chamar(vistoriador, 'POST', `/api/gestao/vistorias/${vistoriaId}/midias/${midiaId}/confirmar`)
  expect(conf.status).toBe(422)
  expect(conf.json.data?.motivo).toBe('formato')
  const { data } = await service().storage.from('gestao-vistorias').list(`${amb.tenantId}/${vistoriaId}`, { search: midiaId })
  expect(data ?? []).toHaveLength(0)
})

/**
 * O limite de 50 MB do bucket nunca tinha sido medido: a 0067 o declara, mas o Storage aplica o MENOR entre o
 * do bucket e o global do projeto. Um vídeo de 60 s do celular passa de 40 MB fácil; se o global fosse menor,
 * a fila do aparelho receberia recusa sem explicação.
 */
test('limite do bucket: 45 MB entra, 51 MB é recusado pelo Storage', async () => {
  test.setTimeout(180_000)
  const pedido = (tamanho: number) => ({ id: randomUUID(), alvoTipo: 'item', alvoId: itemId, tipo: 'video', mime: 'video/mp4', tamanho })

  // A API recusa antes do Storage o que se declara acima de 50 MB.
  const grande = await chamar(vistoriador, 'POST', `/api/gestao/vistorias/${vistoriaId}/midias`, pedido(51 * MB))
  expect(grande.status).toBe(422)

  const ok = await chamar(vistoriador, 'POST', `/api/gestao/vistorias/${vistoriaId}/midias`, pedido(45 * MB))
  expect(ok.status, JSON.stringify(ok.json)).toBe(200)
  expect(await subir(ok.json.uploadUrl, video(45 * MB), 'video/mp4')).toBe(200)

  // Quem mente o tamanho na reserva esbarra no bucket.
  const mentiroso = await chamar(vistoriador, 'POST', `/api/gestao/vistorias/${vistoriaId}/midias`, pedido(10 * MB))
  expect(mentiroso.status, JSON.stringify(mentiroso.json)).toBe(200)
  const status = await subir(mentiroso.json.uploadUrl, video(51 * MB), 'video/mp4')
  expect(status, `o Storage aceitou 51 MB (status ${status})`).toBeGreaterThanOrEqual(400)
})

test('publicar exige o inquilino com a Área do Cliente ativada', async () => {
  const envio = await chamar(vistoriador, 'POST', `/api/gestao/vistorias/${vistoriaId}/acoes`, { acao: 'enviarRevisao', versao })
  expect(envio.status, JSON.stringify(envio.json)).toBe(200)
  expect(envio.json.estado).toBe('em_revisao')
  versao = envio.json.versao

  const semConta = await chamar(dono, 'POST', `/api/gestao/vistorias/${vistoriaId}/acoes`, { acao: 'publicar', versao })
  expect(semConta.status, JSON.stringify(semConta.json)).toBe(409)

  // O inquilino «ativa» a conta: primeiro acesso registrado.
  const { error } = await service()
    .from('portal_users')
    .update({ first_login_at: new Date().toISOString() })
    .eq('tenant_id', amb.tenantId)
    .eq('id', amb.inquilino.portalUserId)
  if (error) throw new Error(error.message)

  const pub = await chamar(dono, 'POST', `/api/gestao/vistorias/${vistoriaId}/acoes`, { acao: 'publicar', versao })
  expect(pub.status, JSON.stringify(pub.json)).toBe(200)
  expect(pub.json.estado).toBe('publicada')
  expect(pub.json.publicadaEm).toBeTruthy()
  // O prazo só corre com e-mail que saiu. Sem MAIL_API_KEY o dev simula o envio e o prazo fica nulo; com a
  // chave, sai e-mail de verdade (para `@e2e.invalid`, que o provedor descarta) e o prazo abre. O spec não sabe
  // qual dos dois é o servidor que está de pé (`reuseExistingServer`), então aceita os dois, mas cada um
  // com o valor exato: nulo, ou entre 4 e 6 dias à frente.
  if (pub.json.prazoAte !== null) {
    const dias = (new Date(pub.json.prazoAte).getTime() - Date.now()) / 86_400_000
    expect(dias, `prazoAte ${pub.json.prazoAte}`).toBeGreaterThan(4)
    expect(dias, `prazoAte ${pub.json.prazoAte}`).toBeLessThan(6)
  }
  versao = pub.json.versao
})

test('publicada fica travada: laudo e mídia de item recusados com motivo', async () => {
  const atual = await chamar(dono, 'GET', `/api/gestao/vistorias/${vistoriaId}`)
  const laudo = await chamar(vistoriador, 'PUT', `/api/gestao/vistorias/${vistoriaId}/laudo`, { laudo: atual.json.laudo, versao: atual.json.versao })
  expect(laudo.status).toBe(409)
  expect(laudo.json.data?.motivo).toBe('publicada')

  const midia = await chamar(vistoriador, 'POST', `/api/gestao/vistorias/${vistoriaId}/midias`, {
    id: randomUUID(), alvoTipo: 'item', alvoId: itemId, tipo: 'foto', mime: 'image/jpeg', tamanho: JPEG.length,
  })
  expect(midia.status).toBe(409)
  expect(midia.json.data?.motivo).toBe('publicada')
})

test('portal: inquilino vê e contesta com foto; proprietário vê sem a contestação; fiador não vê nada', async () => {
  test.setTimeout(120_000)
  const base = `/api/portal/locacoes/${LOCACAO_A}`

  const pInq = await abrir()
  await entrarNoPortal(pInq, amb.slug, amb.inquilino)
  const lista = await apiDoPortal(pInq, `${base}/vistorias?papel=inquilino`)
  expect(lista.status, JSON.stringify(lista.corpo)).toBe(200)
  expect((lista.corpo as any[]).map((v) => v.id)).toEqual([vistoriaId])

  const det = await apiDoPortal(pInq, `${base}/vistorias/${vistoriaId}?papel=inquilino`)
  expect(det.status, JSON.stringify(det.corpo)).toBe(200)
  const d = det.corpo as any
  expect(d.papel).toBe('inquilino')
  expect(d.podeResponder).toBe(true)
  // A foto do vistoriador chega ao inquilino, com o hash que prova o arquivo.
  expect(d.midias.some((m: any) => m.alvoId === itemId && m.sha256)).toBe(true)

  // Foto da contestação: reserva, envio direto ao Storage, confirmação.
  const fotoId = randomUUID()
  const reserva = await apiDoPortal(pInq, `${base}/vistorias/${vistoriaId}/midias`, {
    method: 'POST',
    body: { id: fotoId, alvoTipo: 'contestacao', alvoId: itemId, tipo: 'foto', mime: 'image/jpeg', tamanho: JPEG.length },
  })
  expect(reserva.status, JSON.stringify(reserva.corpo)).toBe(200)
  expect(await subir((reserva.corpo as any).uploadUrl, JPEG, 'image/jpeg')).toBe(200)
  const conf = await apiDoPortal(pInq, `${base}/vistorias/${vistoriaId}/midias/${fotoId}/confirmar`, { method: 'POST' })
  expect(conf.status, JSON.stringify(conf.corpo)).toBe(200)

  // A foto do LAUDO não serve de prova do inquilino.
  const fotoDoLaudo = d.midias.find((m: any) => m.alvoId === itemId).id
  const prova = await apiDoPortal(pInq, `${base}/vistorias/${vistoriaId}/contestar`, {
    method: 'POST',
    body: { itens: [{ itemId, texto: 'O risco é maior do que o descrito.', midiaIds: [fotoDoLaudo] }] },
  })
  expect(prova.status).toBe(422)

  const contest = await apiDoPortal(pInq, `${base}/vistorias/${vistoriaId}/contestar`, {
    method: 'POST',
    body: { itens: [{ itemId, texto: 'O risco é maior do que o descrito.', midiaIds: [fotoId] }] },
  })
  expect(contest.status, JSON.stringify(contest.corpo)).toBe(200)
  expect((contest.corpo as any).estado).toBe('contestada')
  expect((contest.corpo as any).contestacao.itens[0].midiaIds).toEqual([fotoId])

  const pProp = await abrir()
  await entrarNoPortal(pProp, amb.slug, amb.proprietario)
  const prop = await apiDoPortal(pProp, `${base}/vistorias/${vistoriaId}?papel=proprietario`)
  expect(prop.status, JSON.stringify(prop.corpo)).toBe(200)
  expect((prop.corpo as any).papel).toBe('proprietario')
  expect(prop.corpo).not.toHaveProperty('contestacao')
  expect((prop.corpo as any).midias.some((m: any) => m.alvoTipo === 'contestacao')).toBe(false)

  const pFia = await abrir()
  await entrarNoPortal(pFia, amb.slug, amb.fiador)
  const fiaLista = await apiDoPortal(pFia, `${base}/vistorias?papel=fiador`)
  expect(fiaLista.status).toBe(200)
  expect(fiaLista.corpo).toEqual([])
  const fiaDet = await apiDoPortal(pFia, `${base}/vistorias/${vistoriaId}?papel=fiador`)
  expect(fiaDet.status).toBe(404)
})

test('gestão vê a contestação, publica o adendo e o inquilino aceita o laudo corrigido', async () => {
  const g = await chamar(dono, 'GET', `/api/gestao/vistorias/${vistoriaId}`)
  expect(g.json.estado).toBe('contestada')
  expect(g.json.eventos.some((e: any) => e.tipo === 'contestada')).toBe(true)
  expect(g.json.eventos.some((e: any) => e.tipo === 'aberta_pelo_inquilino')).toBe(true)

  const adendo = await chamar(dono, 'POST', `/api/gestao/vistorias/${vistoriaId}/acoes`, {
    acao: 'publicarAdendo',
    versao: g.json.versao,
    dados: { correcoes: [{ itemId, campos: { estado: 'regular' }, justificativa: 'Revisto com o inquilino pela foto da contestação.' }] },
  })
  expect(adendo.status, JSON.stringify(adendo.json)).toBe(200)
  expect(adendo.json.estado).toBe('publicada')
  expect(adendo.json.adendos).toHaveLength(1)
  // O original não muda: a correção mora no adendo.
  expect(adendo.json.laudo.ambientes[0].itens[0].estado).toBe('bom')

  const p = await abrir()
  await entrarNoPortal(p, amb.slug, amb.inquilino)
  const base = `/api/portal/locacoes/${LOCACAO_A}`
  const det = await apiDoPortal(p, `${base}/vistorias/${vistoriaId}?papel=inquilino`)
  const vig = (det.corpo as any).laudo.ambientes.find((a: any) => a.id === ambienteId).itens.find((i: any) => i.id === itemId)
  expect(vig.estado).toBe('regular')

  const aceite = await apiDoPortal(p, `${base}/vistorias/${vistoriaId}/aceitar`, { method: 'POST' })
  expect(aceite.status, JSON.stringify(aceite.corpo)).toBe(200)
  expect((aceite.corpo as any).estado).toBe('aceita')
  expect((aceite.corpo as any).desfecho?.tipo).toBe('aceite')

  const deNovo = await apiDoPortal(p, `${base}/vistorias/${vistoriaId}/aceitar`, { method: 'POST' })
  expect(deNovo.status).toBe(409)
})

test('problema relatado: inquilino registra com foto, só a gestão vê e marca como visto', async () => {
  const base = `/api/portal/locacoes/${LOCACAO_A}`
  const p = await abrir()
  await entrarNoPortal(p, amb.slug, amb.inquilino)

  const oc = await apiDoPortal(p, `${base}/ocorrencias`, { method: 'POST', body: { texto: 'Goteira no teto do banheiro desde a chuva de ontem.' } })
  expect(oc.status, JSON.stringify(oc.corpo)).toBe(200)
  const ocId = (oc.corpo as any).id

  const fotoId = randomUUID()
  const reserva = await apiDoPortal(p, `${base}/ocorrencias/${ocId}/midias`, {
    method: 'POST',
    body: { id: fotoId, tipo: 'foto', mime: 'image/jpeg', tamanho: JPEG.length },
  })
  expect(reserva.status, JSON.stringify(reserva.corpo)).toBe(200)
  expect(await subir((reserva.corpo as any).uploadUrl, JPEG, 'image/jpeg')).toBe(200)
  const conf = await apiDoPortal(p, `${base}/ocorrencias/${ocId}/midias/${fotoId}/confirmar`, { method: 'POST' })
  expect(conf.status, JSON.stringify(conf.corpo)).toBe(200)

  const pProp = await abrir()
  await entrarNoPortal(pProp, amb.slug, amb.proprietario)
  const doProp = await apiDoPortal(pProp, `${base}/ocorrencias?papel=proprietario`)
  expect(doProp.status).toBe(404)

  // O vistoriador não vê a fila de problemas: 403, não lista vazia, que esconderia um filtro errado.
  const doVist = await chamar(vistoriador, 'GET', '/api/gestao/vistorias/ocorrencias')
  expect(doVist.status, JSON.stringify(doVist.json)).toBe(403)

  const fila = await chamar(dono, 'GET', '/api/gestao/vistorias/ocorrencias?naoVistas=true')
  expect(fila.status, JSON.stringify(fila.json)).toBe(200)
  const daFila = fila.json.find((o: any) => o.id === ocId)
  expect(daFila.midias).toHaveLength(1)

  const visto = await chamar(dono, 'POST', `/api/gestao/vistorias/ocorrencias/${ocId}/visto`)
  expect(visto.status, JSON.stringify(visto.json)).toBe(200)
  expect(visto.json.vistoEm).toBeTruthy()

  // Depois de visto o relato não aceita mais foto.
  const tarde = await apiDoPortal(p, `${base}/ocorrencias/${ocId}/midias`, {
    method: 'POST',
    body: { id: randomUUID(), tipo: 'foto', mime: 'image/jpeg', tamanho: JPEG.length },
  })
  expect(tarde.status).toBeGreaterThanOrEqual(400)
})

test('telas do portal abrem com a vistoria aceita (desktop e celular)', async () => {
  for (const [nome, viewport] of [['desktop', { width: 1280, height: 900 }], ['celular', { width: 375, height: 812 }]] as const) {
    // A abertura animada do portal cobre a tela inteira nos primeiros segundos e sairia no print no lugar da
    // vistoria. Ela já se desliga com movimento reduzido, então o teste pede isso em vez de clicar em "Pular".
    const p = await abrir({ viewport, reducedMotion: 'reduce' })
    await entrarNoPortal(p, amb.slug, amb.inquilino)
    await p.goto(`/area-cliente/vistorias?tenant=${amb.slug}`)
    await p.waitForLoadState('networkidle')
    await p.screenshot({ path: `test-results/vistorias-lista-${nome}.png`, fullPage: true })
    await p.goto(`/area-cliente/vistorias/${vistoriaId}?tenant=${amb.slug}`)
    await p.waitForLoadState('networkidle')
    await expect(p.getByText(/^Aceita em \d{2}\/\d{2}/).first()).toBeVisible()
    await p.screenshot({ path: `test-results/vistorias-detalhe-${nome}.png`, fullPage: true })
    const largura = await p.evaluate(() => document.documentElement.scrollWidth)
    expect(largura, 'rolagem lateral na página da vistoria').toBeLessThanOrEqual(viewport.width)
  }
})
