import { randomUUID } from 'node:crypto'
import { service } from './supabase'
import { DOCUMENTOS, LOCACAO_A, LOCACAO_B, locacaoA, locacaoB, type ChaveDoc } from './dados'
import type { Locacao } from '../../layers/gestao/domain/types'

export interface Conta {
  userId: string
  email: string
  senha: string
}
export interface Cliente extends Conta {
  portalUserId: string
}
export interface Ambiente {
  slug: string
  tenantId: string
  inquilino: Cliente
  proprietario: Cliente
  fiador: Cliente
  documentos: Record<ChaveDoc, string>
}

/** Prefixo que a varredura procura. Mudar aqui sem mudar lá deixa lixo para sempre. */
const PREFIXO = 'e2e-'

/** Bucket dos arquivos do gestão (0061). O caminho começa pelo `tenant_id`, que é o que o portal confere antes de assinar. */
const BUCKET = 'gestao-docs'
/**
 * Bucket do portal antigo (`portal_documents`). O ambiente não grava mais nele, mas uma execução antiga
 * interrompida pode ter deixado arquivo ali sob o slug; a limpeza continua olhando, para a varredura não
 * perder esses restos só porque o código mudou.
 */
const BUCKET_ANTIGO = 'portal-docs'
/**
 * Fotos e vídeos das vistorias (0067), também sob `<tenant_id>/`. Só o spec de vistorias grava aqui, mas a
 * limpeza olha em toda execução: um `Ctrl+C` no meio dele deixaria mídia que a varredura nunca acharia.
 */
const BUCKET_VISTORIAS = 'gestao-vistorias'

/**
 * Senha de uso único, gerada pelo teste.
 *
 * É o que dispensa qualquer credencial humana: nada em `.env`, nada em
 * `storageState`, nada passando por conversa. A conta vive minutos e é apagada.
 */
function senhaDescartavel(): string {
  return `E2e!${randomUUID()}`
}

async function criarConta(email: string): Promise<Conta> {
  const senha = senhaDescartavel()
  const { data, error } = await service().auth.admin.createUser({
    email,
    password: senha,
    // Sem isto a conta nasce pendente de confirmação e o login recusa.
    email_confirm: true,
  })
  if (error || !data.user) throw new Error(`não criou a conta ${email}: ${error?.message}`)
  return { userId: data.user.id, email, senha }
}

/**
 * Cria o tenant descartável e tudo dentro dele: as duas flags, três clientes do portal, duas locações do
 * gestão, os documentos com arquivo de verdade no bucket e os vínculos.
 *
 * O tenant é próprio, e não a `demo`, por dois motivos: a `demo` é o que se mostra
 * ao cliente, e um teardown que falhe deixaria lixo numa base de demonstração; e
 * o `tenant_id` isola pelo mesmo mecanismo que o produto já garante, que é a
 * invariante número 1 do repositório.
 *
 * Tudo é gravado direto pela service role, e não pelo «Liberar Área do Cliente» do `/gestao`: o login do
 * gestão exige o segundo fator por e-mail, que um teste não recebe. A liberação em si (convite, e-mail já
 * cadastrado, vínculo repetido) está coberta em `test/server/gestao-portal-acesso.test.ts`; aqui o que se
 * mede é o portal servindo o que o vínculo permite.
 */
export async function criarAmbiente(): Promise<Ambiente> {
  const slug = `${PREFIXO}${randomUUID().slice(0, 8)}`
  try {
    return await montarAmbiente(slug)
  } catch (erro) {
    // Falha no meio deixa tenant, contas e arquivos para trás, e o `afterAll` dos specs não limpa: ele só
    // conhece o `amb` que o `beforeAll` não chegou a devolver. Foi o que aconteceu na primeira execução
    // desta suíte (02/12), com a 0065 ainda fora do banco: seis tenants presos até a varredura de uma hora.
    // A limpeza aqui é melhor-esforço; se ela também falhar, o erro original é o que importa no relatório.
    await apagarAmbiente(slug).catch((e) => console.error(`não limpei "${slug}" depois da falha:`, e))
    throw erro
  }
}

async function montarAmbiente(slug: string): Promise<Ambiente> {
  const sb = service()
  const runId = slug.slice(PREFIXO.length)

  const { data: tenant, error: erroTenant } = await sb
    .from('tenants')
    .insert({ slug, name: `E2E ${runId}` })
    .select('id')
    .single()
  if (erroTenant || !tenant) throw new Error(`não criou o tenant: ${erroTenant?.message}`)
  const tenantId = tenant.id as string

  // As duas: sem `portal`, `requirePortalUser` devolve 403 antes de qualquer
  // asserção; sem `gestao`, a lista vem vazia de propósito (spec 2026-11-25).
  const { error: erroFeature } = await sb.from('tenant_features').insert([
    { tenant_id: tenantId, feature: 'portal', enabled: true },
    { tenant_id: tenantId, feature: 'gestao', enabled: true },
  ])
  if (erroFeature) throw new Error(`não ligou as flags: ${erroFeature.message}`)

  async function criarCliente(papel: 'inquilino' | 'proprietario' | 'fiador'): Promise<Cliente> {
    const conta = await criarConta(`${papel}-${runId}@e2e.invalid`)
    const { data, error } = await sb
      .from('portal_users')
      .insert({
        tenant_id: tenantId,
        user_id: conta.userId,
        name: `${papel} ${runId}`,
        email: conta.email,
        // Nasce confirmado: o vínculo foi criado aqui, não veio de conta de
        // terceiro. É a mesma regra do caso 1 em `portal-invite.repository.ts`.
        access_confirmed_at: new Date().toISOString(),
      })
      .select('id')
      .single()
    if (error || !data) {
      // A conta nasceu, mas ainda nenhuma linha em `portal_users` aponta para
      // ela — sem apagar aqui, ela vaza sem que nada no banco saiba que ela
      // existiu, e `apagarAmbiente` só acha contas pelos `user_id` do tenant.
      await sb.auth.admin.deleteUser(conta.userId)
      throw new Error(`não criou o cliente ${papel}: ${error?.message}`)
    }
    return { ...conta, portalUserId: data.id as string }
  }

  const inquilino = await criarCliente('inquilino')
  const proprietario = await criarCliente('proprietario')
  const fiador = await criarCliente('fiador')

  // Os documentos antes das locações: a cobrança da A aponta para o id do boleto. Um PDF mínimo basta — o
  // teste mede quem pode baixar, não o conteúdo —, mas o arquivo precisa existir para a URL assinada.
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')
  const documentos = {} as Record<ChaveDoc, string>
  for (const [chave, d] of Object.entries(DOCUMENTOS) as [ChaveDoc, (typeof DOCUMENTOS)[ChaveDoc]][]) {
    const caminho = `${tenantId}/e2e/${chave}.pdf`
    const { error: erroUp } = await sb.storage.from(BUCKET).upload(caminho, pdf, { contentType: 'application/pdf', upsert: true })
    if (erroUp) throw new Error(`não subiu ${chave}: ${erroUp.message}`)

    const { data, error } = await sb
      .from('gestao_documentos')
      .insert({
        tenant_id: tenantId,
        alvo_tipo: 'locacao',
        alvo_id: d.locacao === 'A' ? LOCACAO_A : LOCACAO_B,
        nome: d.nome,
        categoria: d.categoria,
        // `enviado`, e não `pendente`: o portal não entrega documento que ainda não teve arquivo confirmado.
        estado: 'enviado',
        tamanho: pdf.length,
        versao: 1,
        mime: 'application/pdf',
        storage_path: caminho,
        enviado_por: 'E2E',
        visivel_cliente: d.visivel,
      })
      .select('id')
      .single()
    if (error || !data) throw new Error(`não gravou ${chave}: ${error?.message}`)
    documentos[chave] = data.id as string
  }

  const a = locacaoA(
    {
      locatario: { nome: `Inquilino ${runId}`, cpf: '', email: inquilino.email },
      locador: { nome: `Proprietário ${runId}`, cpf: '', email: proprietario.email },
      fiador: { nome: `Fiador ${runId}`, cpf: '', email: fiador.email },
    },
    documentos.boleto,
  )
  for (const l of [a, locacaoB()]) await gravarLocacao(tenantId, l)

  const { error: erroVinculo } = await sb.from('gestao_portal_vinculos').insert([
    { tenant_id: tenantId, locacao_id: LOCACAO_A, papel: 'inquilino', pessoa_ref: 'locatario', portal_user_id: inquilino.portalUserId, criado_por: 'E2E' },
    { tenant_id: tenantId, locacao_id: LOCACAO_A, papel: 'proprietario', pessoa_ref: 'locador', portal_user_id: proprietario.portalUserId, criado_por: 'E2E' },
    { tenant_id: tenantId, locacao_id: LOCACAO_A, papel: 'fiador', pessoa_ref: 'fiador:0', portal_user_id: fiador.portalUserId, criado_por: 'E2E' },
  ])
  if (erroVinculo) throw new Error(`não gravou os vínculos: ${erroVinculo.message}`)

  return { slug, tenantId, inquilino, proprietario, fiador, documentos }
}

/**
 * Grava a locação na forma da linha de `gestao_locacoes` (0062). Não usa `toLocacaoRow` porque o mapper
 * importa pelo alias `~~`, que o Playwright não resolve; o servidor passa o `dados` pelo Zod na leitura, e
 * é isso que acusa se o domínio mudar e esta montagem ficar para trás — o teste falha no detalhe, não passa
 * em silêncio.
 */
async function gravarLocacao(tenantId: string, l: Locacao): Promise<void> {
  const { error } = await service().from('gestao_locacoes').insert({
    tenant_id: tenantId,
    id: l.id,
    corretor_id: null,
    imovel_id: null,
    status: l.status,
    arquivado: l.arquivado,
    etapa: l.etapa,
    versao: 1,
    encerrada_em: l.encerradaEm ?? null,
    dados: l,
  })
  if (error) throw new Error(`não gravou a locação ${l.id}: ${error.message}`)
}

/**
 * Remove tudo sob `prefixo` no bucket, descendo nas pastas. O Storage lista um nível por vez e devolve
 * pasta como item sem `id`; remover só o primeiro nível deixaria os arquivos de `tenant/e2e/` para trás.
 */
async function esvaziar(bucket: string, prefixo: string): Promise<void> {
  const sb = service()
  const { data, error } = await sb.storage.from(bucket).list(prefixo, { limit: 1000 })
  if (error) throw new Error(`não listei ${bucket}/${prefixo}: ${error.message}`)
  const arquivos: string[] = []
  for (const item of data ?? []) {
    const caminho = `${prefixo}/${item.name}`
    if (item.id === null) await esvaziar(bucket, caminho)
    else arquivos.push(caminho)
  }
  if (arquivos.length) {
    const { error: erroRemove } = await sb.storage.from(bucket).remove(arquivos)
    if (erroRemove) throw new Error(`não removi ${arquivos.length} arquivo(s) de ${bucket}/${prefixo}: ${erroRemove.message}`)
  }
}

/** Sobrou algo sob `prefixo`? Erro de listagem conta como «sobrou»: não saber não é o mesmo que vazio. */
async function sobrouNoBucket(bucket: string, prefixo: string): Promise<string | null> {
  const { data, error } = await service().storage.from(bucket).list(prefixo, { limit: 1000 })
  if (error) return `não consegui confirmar se ${bucket}/${prefixo} esvaziou: ${error.message}`
  return (data ?? []).length ? `${bucket}/${prefixo} não ficou vazio (${data!.length} item(ns))` : null
}

/**
 * Apaga o tenant e tudo que pendura nele.
 *
 * ⚠️ O cascade de `tenant_id` leva locações, vínculos, documentos e clientes, mas
 * **não leva os objetos do bucket** — storage não participa de foreign key. Por
 * isso os arquivos saem antes, explicitamente. Confiar no cascade aqui deixaria
 * PDF órfão acumulando a cada execução.
 */
export async function apagarAmbiente(slug: string): Promise<void> {
  if (!slug.startsWith(PREFIXO)) {
    throw new Error(`recusando apagar "${slug}": não é tenant de teste`)
  }
  const sb = service()

  // Falhar aberto aqui é o pior lugar do arquivo para falhar. `error` descartado
  // faz "a consulta falhou" parecer "não há tenant" — a função dá `return`, quem
  // chamou lê sucesso, e `varrerAmbientesAntigos` incrementa `apagados` por um
  // ambiente que não apagou nada do banco.
  const { data: tenant, error: erroBusca } = await sb
    .from('tenants')
    .select('id')
    .eq('slug', slug)
    .maybeSingle()
  if (erroBusca) {
    throw new Error(`não consegui checar se o tenant "${slug}" existe: ${erroBusca.message}`)
  }
  // Os restos do portal antigo ficam sob o SLUG, não sob o id: saem mesmo que a linha do tenant já não
  // exista, porque nada mais no banco os acharia.
  await esvaziar(BUCKET_ANTIGO, slug)
  if (!tenant) return
  await esvaziar(BUCKET, tenant.id as string)
  await esvaziar(BUCKET_VISTORIAS, tenant.id as string)

  // Confere que os buckets ficaram mesmo vazios ANTES de apagar qualquer coisa
  // que dependa da linha de `tenants` existir — e é por isso que essa linha
  // morre por ÚLTIMA nesta função, nunca antes dela.
  //
  // A linha é o ÍNDICE que `varrerAmbientesAntigos` usa para achar sobra: ela
  // consulta só `public.tenants`, nunca lista o bucket inteiro — a raiz guarda
  // documento de imobiliárias reais, e listar tudo ali seria varredura ampla
  // demais para um utilitário de teste (alternativa descartada). Sem a linha,
  // um arquivo que sobrou por falha de rede ou rate limit do Storage fica
  // invisível para sempre.
  //
  // "Não sei" conta como "não está vazio" (ver `sobrouNoBucket`): falhar
  // fechado custa só uma nova tentativa na próxima chamada; o outro lado é o
  // vazamento indescobrível.
  for (const sobra of [
    await sobrouNoBucket(BUCKET_ANTIGO, slug),
    await sobrouNoBucket(BUCKET, tenant.id as string),
    await sobrouNoBucket(BUCKET_VISTORIAS, tenant.id as string),
  ]) {
    if (sobra) throw new Error(`${sobra} — mantendo a linha do tenant "${slug}" para a próxima chamada tentar de novo`)
  }

  // As contas do Auth não penduram em `tenant_id` — saem uma a uma, pelos
  // `user_id` que o tenant conhece, antes de o cascade apagar as linhas que os
  // apontam.
  //
  // MESMA forma do vazamento do bucket acima, e o mesmo remédio. Antes, os dois
  // `select` caíam em `?? []` — o que transforma "a consulta falhou, não sei se
  // tem linha" em "não tem nenhuma linha" — e o retorno de `deleteUser` (que
  // não lança, devolve `{ error }`) era descartado sem ninguém olhar. Com as
  // duas coisas juntas, uma rede instável podia deixar a conta de Auth viva e,
  // mesmo assim, a função seguia até apagar a linha de `tenants` — o índice que
  // `varrerAmbientesAntigos` usa. Um vazamento que a PRÓXIMA chamada ainda acha
  // (porque a linha do tenant sobrevive) é recuperável; sem tenant, não há mais
  // nada no banco que aponte para aquela conta.
  const { data: clientes, error: erroClientes } = await sb
    .from('portal_users')
    .select('user_id')
    .eq('tenant_id', tenant.id)
  if (erroClientes) {
    throw new Error(
      `não consegui listar os clientes de "${slug}" para confirmar que as contas saem: ${erroClientes.message}`,
    )
  }
  const { data: membros, error: erroMembros } = await sb
    .from('tenant_members')
    .select('user_id')
    .eq('tenant_id', tenant.id)
  if (erroMembros) {
    throw new Error(
      `não consegui listar os membros de "${slug}" para confirmar que as contas saem: ${erroMembros.message}`,
    )
  }

  // As contas do gestão (`gestao_members`) também: o spec de vistorias cria dono e vistoriador com login de
  // verdade. Sem esta lista elas sobreviveriam ao tenant — a FK de `gestao_members.user_id` aponta para o Auth,
  // não o contrário, e o cascade do tenant apaga a linha que era o único caminho até a conta.
  const { data: equipe, error: erroEquipe } = await sb
    .from('gestao_members')
    .select('user_id')
    .eq('tenant_id', tenant.id)
  if (erroEquipe) {
    throw new Error(
      `não consegui listar a equipe do gestão de "${slug}" para confirmar que as contas saem: ${erroEquipe.message}`,
    )
  }

  for (const u of [...clientes, ...membros, ...equipe]) {
    if (!u.user_id) continue
    const { error: erroDelete } = await sb.auth.admin.deleteUser(u.user_id)
    // 404 conta como sucesso: é o estado de uma reexecução desta função depois
    // de uma falha parcial anterior (a conta já saiu, a linha de `tenants`
    // não chegou a sair). Qualquer outro erro para aqui, com a linha do
    // tenant intacta para a próxima chamada — manual ou da varredura —
    // tentar de novo.
    if (erroDelete && erroDelete.status !== 404) {
      throw new Error(`não apaguei a conta ${u.user_id} de "${slug}": ${erroDelete.message}`)
    }
  }

  // Último passo, e o índice de que `varrerAmbientesAntigos` depende (ver o
  // comentário acima). `supabase-js` não lança aqui, devolve `{ error }` — igual
  // ao `deleteUser` de cima, que já é tratado. Descartar este `error` faz FK,
  // timeout ou erro transitório passar como remoção bem-sucedida: `apagados++`
  // conta uma linha que continua no banco, e o log da varredura mente sobre o
  // que de fato saiu.
  const { error: erroDeleteTenant } = await sb.from('tenants').delete().eq('id', tenant.id)
  if (erroDeleteTenant) {
    throw new Error(`não apaguei a linha do tenant "${slug}": ${erroDeleteTenant.message}`)
  }
}

/**
 * Varre restos de execuções anteriores.
 *
 * A segunda rede, e a que importa: o teardown não roda quando alguém dá `Ctrl+C`
 * no meio, e uma única execução interrompida deixaria tenant órfão permanente no
 * banco dos clientes reais. Uma hora é folga suficiente para não atropelar uma
 * execução em curso em outra máquina.
 */
export async function varrerAmbientesAntigos(): Promise<number> {
  const limite = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  // Esta é a ÚNICA rede quando o teardown de um spec não roda (`Ctrl+C`,
  // processo morto no meio). `data ?? []` descartando `error` transforma "não
  // sei se há órfão" em "não há órfão": o `for` abaixo não itera, a função
  // devolve `0`, e como `global-setup.ts` só loga quando `apagados > 0`, a
  // varredura inteira passa sem NENHUMA saída — um tenant órfão de ontem
  // continua no banco dos clientes reais e ninguém percebe que a rede de
  // proteção não rodou. Lança em vez de engolir, para não confundir "varri e
  // não achei nada" com "não consegui olhar".
  const { data, error: erroVarredura } = await service()
    .from('tenants')
    .select('slug')
    .like('slug', `${PREFIXO}%`)
    .lt('created_at', limite)
  if (erroVarredura) {
    throw new Error(`varredura não conseguiu listar tenants órfãos: ${erroVarredura.message}`)
  }

  // Um ambiente preso não pode travar a limpeza dos outros — é para isso que
  // a varredura existe. `apagarAmbiente` agora lança quando o bucket não
  // ficou vazio; sem o try/catch aqui, esse throw se propagaria pelo `for` e
  // abortaria a passada inteira no primeiro ambiente problemático. Como a
  // query acima não tem `.order()`, a ordem não é garantida — um único órfão
  // travado bloquearia a limpeza de TODOS os outros, em toda execução, para
  // sempre. O erro vai para o log (não é engolido); o retorno conta só o que
  // de fato saiu, então uma varredura parcial aparece como um número menor do
  // que o total de candidatos, nunca como sucesso silencioso.
  let apagados = 0
  for (const t of data ?? []) {
    const slug = t.slug as string
    try {
      await apagarAmbiente(slug)
      apagados++
    } catch (erro) {
      console.error(`varredura não conseguiu apagar "${slug}":`, erro)
    }
  }
  return apagados
}

/**
 * Troca um link de convite por tokens de sessão, do lado do servidor.
 *
 * Existe para a tela `definir-senha` ser exercitada de verdade sem depender de
 * e-mail nem da allowlist de Redirect URLs do Supabase — que é configuração fora
 * deste repositório e apontaria para o domínio do tenant, não para o localhost.
 *
 * `generateLink` devolve o `hashed_token`; `verifyOtp` o troca por sessão. Com os
 * dois tokens em mãos, a página é aberta no ramo `tipo === 'tokens'`, que é o
 * mesmo caminho do fluxo implícito real.
 *
 * O tipo é `recovery`, não `invite`: `criarAmbiente` já criou a conta de
 * inquilino/proprietário/fiador via `admin.createUser` (para o login com senha
 * de `audiencia.spec.ts` funcionar), e `generateLink({type:'invite'})` recusa
 * com "already registered" quando o e-mail já tem conta — é o mesmo motivo
 * documentado em `portal-invite.repository.ts` (`obterAcesso`). `recovery` é o
 * tipo certo para conta que já existe, e devolve o mesmo par de tokens no
 * fluxo implícito: a página não distingue de onde o token veio, só que
 * `tipo === 'tokens'`.
 */
export async function tokensDeConvite(
  email: string,
): Promise<{ accessToken: string; refreshToken: string }> {
  // Mesmo hábito do prefixo `e2e-` em `apagarAmbiente`: esta é a única função
  // de suporte que cria sessão REAL no Auth de produção para um e-mail
  // arbitrário, sem checagem nenhuma. Hoje só é chamada com `@e2e.invalid`,
  // mas nada além da disciplina de quem escreve o próximo teste impede um
  // e-mail de cliente de verdade passar aqui amanhã — e o filtro redundante é
  // exatamente o que esta branch já consagrou para `apagarAmbiente`: barreira
  // que não depende de ninguém lembrar.
  if (!email.endsWith('@e2e.invalid')) {
    throw new Error(`recusando gerar sessão para "${email}": não é e-mail de teste`)
  }

  const sb = service()
  const { data, error } = await sb.auth.admin.generateLink({ type: 'recovery', email })
  if (error || !data.properties?.hashed_token) {
    throw new Error(`não gerou o convite de ${email}: ${error?.message}`)
  }

  const { data: sessao, error: erroOtp } = await sb.auth.verifyOtp({
    type: 'recovery',
    token_hash: data.properties.hashed_token,
  })
  if (erroOtp || !sessao.session) {
    throw new Error(`não trocou o token de ${email}: ${erroOtp?.message}`)
  }

  return {
    accessToken: sessao.session.access_token,
    refreshToken: sessao.session.refresh_token,
  }
}
