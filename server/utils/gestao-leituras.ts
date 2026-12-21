import { z } from 'zod'
import { hojeISO } from '~~/layers/gestao/domain/avisos-locacao'
import {
  proximoIdConsulta,
  mascararDocumento,
  FINALIDADES,
  PRODUTOS,
  RESERVA_EXPIRA_MS,
  ROTULO_PRODUTO,
  ROTULO_STATUS_CONSULTA,
  type ConsultaFeita,
  type Finalidade,
} from '~~/layers/gestao/domain/consulta'
import { tipoDeDocumento } from '~~/shared/utils/cpf-cnpj'
import { corteDeRetencaoDeConsultas } from '~~/shared/models/consulta'
import { cifrar, decifrar, hmacDeDocumento } from '~~/server/utils/cofre'
import { CODIGO_RESPOSTA_INVALIDA, consultarRedeBusca, type RespostaRedeBusca } from '~~/server/services/consulta/rede-busca'
import { lerConta, lerContaPublica, removerConta, salvarConta, type ContaRedeBuscaPublica } from '~~/server/repositories/gestao-rede-busca-conta.repository'
import { resumoDashboard, type ResumoDashboard } from '~~/layers/gestao/domain/dashboard'
import {
  competenciasDisponiveis,
  pendenciasFinanceiras,
  resumoLocacoes,
  resumoVendas,
  type RespostaFinanceiro,
  type RespostaFinanceiroCobrancas,
} from '~~/layers/gestao/domain/financeiro'
import {
  buscarConsulta,
  buscarReaproveitavel,
  encerrarOrfasDoDocumento,
  existeEmAndamento,
  finalizarConsulta,
  listarConsultas,
  registrarResultadoNaoGravado,
  reservarConsulta,
  ultimoIdConsulta,
} from '~~/server/repositories/gestao-consulta.repository'
import { listarDocumentosDosContratos } from '~~/server/repositories/gestao-documento.repository'
import { buscarLocacao, listarTodasLocacoes } from '~~/server/repositories/gestao-locacao.repository'
import { buscarVenda, listarTodasVendas } from '~~/server/repositories/gestao-venda.repository'
import { registrarEvento, listarEventos } from '~~/server/repositories/gestao-evento.repository'
import { exigirPermissao, type ContextoGestao } from '~~/server/utils/gestao-auth'
import { agoraBrasil } from '~~/server/utils/gestao-tempo'
import { filaCobrancas } from '~~/layers/gestao/domain/fila-cobrancas'
import { capacidades } from '~~/layers/gestao/domain/permissions'
import { encargosDaConfig } from '~~/layers/gestao/domain/configuracoes'
import { lerSettings } from '~~/server/repositories/gestao-settings.repository'

/**
 * Leituras agregadas do gestão (financeiro, dashboard, auditoria, consulta cadastral).
 *
 * Os endpoints ficam finos e chamam `requireGestaoMember` eles mesmos (o guardrail
 * varre o endpoint, não o serviço); a regra — permissão, escopo do corretor, recorte —
 * mora aqui para testar sem subir o Nitro. `tenant_id` sai só de `ctx.membro.tenantId`.
 * As contas são as funções puras de `layers/gestao/domain`, as mesmas do protótipo.
 */

/** Mesma regra de vendas e locações: sem `verTodos` o membro só vê o que é do seu corretor. */
function escopoCorretor(ctx: ContextoGestao): { corretorId?: string | null } {
  return ctx.matriz.verTodos?.[ctx.membro.perfil] === 'sim' ? {} : { corretorId: ctx.membro.brokerId }
}

/** «Hoje» é o de Brasília no servidor: o cliente não escolhe a data dos atrasos. */
const hoje = () => hojeISO(agoraBrasil())

/** Só as locações ativas do escopo do membro (a mesma regra de `contratosVisiveis`, sem ler vendas). */
async function locacoesVisiveis(ctx: ContextoGestao) {
  const l = await listarTodasLocacoes(ctx.db, ctx.membro.tenantId, { arquivadas: false, corretorId: escopoCorretor(ctx).corretorId })
  return { locacoes: l.locacoes.map((x) => x.locacao), truncado: l.truncado }
}

/** Vendas e locações ativas do escopo do membro, já no modelo de domínio. */
async function contratosVisiveis(ctx: ContextoGestao) {
  const e = escopoCorretor(ctx)
  const tenantId = ctx.membro.tenantId
  // Corretor sem vínculo (`null`) não tem «os meus»: nada, e não tudo.
  const semVinculo = e.corretorId === null
  const [v, l] = await Promise.all([
    semVinculo
      ? { vendas: [], truncado: false }
      : listarTodasVendas(ctx.db, { tenantId, ...(e.corretorId ? { corretorId: e.corretorId } : {}) }, { arquivado: false }),
    listarTodasLocacoes(ctx.db, tenantId, { arquivadas: false, corretorId: e.corretorId }),
  ])
  // Totais precisam de TODOS os contratos: lê em blocos de 1000 até `LIMITE_BUSCA` (5000 por tipo) e só
  // então avisa. Alternativa descartada: somar no banco — o valor mora no `jsonb` e a conta é a do domínio
  // (`resumoVendas`...); uma segunda implementação em SQL divergiria dela.
  return { processos: v.vendas.map((x) => x.processo), locacoes: l.locacoes.map((x) => x.locacao), truncado: v.truncado || l.truncado }
}

// ---------------------------------------------------------------- financeiro

export type { RespostaFinanceiro, RespostaFinanceiroCobrancas }

const COMPETENCIA = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * `valores`: tudo e mais a fila. Só `cobrancasAluguel`: a fila e mais nada. Sem nenhuma das duas: 403.
 * A fila não leva taxa, repasse nem comissão (cada item é só identificação e data), mas o recorte
 * principal é este: o ramo de quem só cobra nem chega a calcular `resumoVendas` ou `resumoLocacoes`,
 * e as vendas nem são lidas. Alternativa descartada: calcular tudo e apagar campos no fim; um campo
 * novo no resumo vazaria por padrão.
 */
export async function financeiro(ctx: ContextoGestao, competencia: string): Promise<RespostaFinanceiro | RespostaFinanceiroCobrancas> {
  // `cobrancasAluguel` já inclui quem tem `valores` (ver `capacidades`): é a porta de entrada das duas.
  const cap = capacidades(ctx.matriz, ctx.sessao)
  if (!cap.cobrancasAluguel) {
    throw createError({ statusCode: 403, statusMessage: 'Seu perfil não tem permissão para isso.' })
  }
  if (competencia && !COMPETENCIA.test(competencia)) {
    throw createError({ statusCode: 422, statusMessage: 'Competência inválida (use aaaa-mm).' })
  }

  if (!cap.valores) {
    // Mesmo escopo de corretor das demais leituras: sem `verTodos`, só as locações dele.
    const l = await locacoesVisiveis(ctx)
    return { fila: filaCobrancas(l.locacoes), truncado: l.truncado }
  }

  const { processos, locacoes, truncado } = await contratosVisiveis(ctx)
  const h = hoje()
  const enc = encargosDaConfig((await lerSettings(ctx.db, ctx.membro.tenantId)).config)
  return {
    vendas: resumoVendas(processos),
    locacoes: resumoLocacoes(locacoes, h, competencia, enc),
    competencias: competenciasDisponiveis(locacoes),
    pendencias: pendenciasFinanceiras(locacoes, h, enc),
    fila: filaCobrancas(locacoes),
    truncado,
  }
}

// ----------------------------------------------------------------- dashboard

/**
 * Só contagens e avisos, sem R$ (ver `dashboard.ts`): por isso não precisa de recorte
 * de `valores`. O recorte que importa é o de corretor, feito em `contratosVisiveis`; a
 * contagem de documentos recebe só os ids que ele enxerga.
 */
export async function dashboard(ctx: ContextoGestao): Promise<ResumoDashboard & { truncado: boolean }> {
  const { processos, locacoes, truncado } = await contratosVisiveis(ctx)
  const ids = [...processos.map((p) => p.id), ...locacoes.map((l) => l.id)]
  // Todos os documentos dos contratos visíveis (não só os «para conferir»): as pendências
  // documentais da venda saem da mesma lista. Sem isso o painel dizia «Nada pendente» com a
  // venda mostrando 9 documentos faltando.
  const { docs: documentos } = await listarDocumentosDosContratos(ctx.db, ctx.membro.tenantId, ids)
  return { ...resumoDashboard(processos, locacoes, documentos, hoje()), truncado }
}

// ------------------------------------------------------------------ auditoria

export async function auditoria(ctx: ContextoGestao, filtro: { quem?: string; de?: string; ate?: string }) {
  exigirPermissao(ctx, 'auditoria')
  const eventos = await listarEventos(ctx.db, ctx.membro.tenantId, filtro)
  return {
    // O uuid do autor fica no banco: a tela mostra o nome.
    eventos: eventos.map(({ atorUserId: _u, ...e }) => e),
    pessoas: [...new Set(eventos.map((e) => e.atorNome))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
  }
}

// ------------------------------------------------------------------ consultas

const ID_CONTRATO = /^[VL]-\d{4}-\d{4,}$/
const ID_CONSULTA = /^C-\d{4,}$/

// A tela manda '' quando o contrato é «Nenhum» (valor do <select>). Recusar '' derrubava
// a consulta sem contrato — o caso mais comum — com um 422 que não dizia o porquê.
const contratoOpcional = z.preprocess((v) => (v === '' ? null : v), z.string().regex(ID_CONTRATO).nullish())

const corpoConsultaSchema = z.object({
  documento: z.string().min(1).max(30),
  finalidade: z.enum(FINALIDADES),
  contratoId: contratoOpcional,
  produto: z.union([z.literal(PRODUTOS[0]), z.literal(PRODUTOS[1])]),
  confirmarNova: z.boolean().optional(),
})

const corpoReutilizarSchema = z.object({
  finalidade: z.enum(FINALIDADES),
  contratoId: contratoOpcional,
})

/** Id de rota da consulta conferido (C-NNNN). Fora do formato = 404, igual a «não existe», como `idDeVenda`. */
export function idDeConsulta(valor: string | null | undefined): string {
  const id = (valor || '').trim()
  if (!ID_CONSULTA.test(id)) throw createError({ statusCode: 404, statusMessage: 'Consulta não encontrada.' })
  return id
}

export async function consultas(ctx: ContextoGestao): Promise<ConsultaFeita[]> {
  exigirPermissao(ctx, 'consulta')
  return listarConsultas(ctx.db, ctx.membro.tenantId)
}

/**
 * O contrato citado precisa ser do tenant E visível ao membro (404 igual a «não existe»),
 * senão o histórico viraria canal para sondar ids.
 */
async function exigirContratoVisivel(ctx: ContextoGestao, contratoId: string): Promise<void> {
  const tenantId = ctx.membro.tenantId
  const e = escopoCorretor(ctx)
  const achou =
    e.corretorId === null
      ? false
      : contratoId.startsWith('V-')
        ? !!(await buscarVenda(ctx.db, { tenantId, ...(e.corretorId ? { corretorId: e.corretorId } : {}) }, contratoId))
        : !!(await buscarLocacao(ctx.db, tenantId, contratoId, e))
  if (!achou) throw createError({ statusCode: 404, statusMessage: 'Contrato não encontrado.' })
}

/** Resposta da Rede Busca → o que a linha grava. Só o código 0 é cobrado; timeout fica «a conferir». */
function desfecho(r: RespostaRedeBusca) {
  switch (r.tipo) {
    case 'concluida':
      return { status: 'concluida', faturavel: 'sim', codigo: 0, mensagem: null, ...r.resultado, xml: r.xml } as const
    case 'sem-dados':
      return { status: 'sem-dados', faturavel: 'nao', codigo: r.codigo, mensagem: 'Documento não disponível na base.', situacao: null, score: null, restricoes: [], xml: r.xml } as const
    case 'credencial-invalida':
      return { status: 'credencial-invalida', faturavel: 'nao', codigo: r.codigo, mensagem: 'Revise o login da Rede Busca em Configurações.', situacao: null, score: null, restricoes: [], xml: r.xml } as const
    case 'erro':
      // Resposta que o parser não leu: com o esquema ainda PROVISÓRIO, o caso mais provável é
      // uma consulta concluída num formato diferente — e cobrada. Gravar «não» e mostrar só
      // «formato inesperado» levava a pessoa a repetir e pagar de novo. É o timeout outra vez.
      if (r.codigo === CODIGO_RESPOSTA_INVALIDA) {
        return { status: 'erro', faturavel: 'indefinido', codigo: r.codigo, mensagem: 'A resposta da Rede Busca veio num formato que não conseguimos ler. A consulta pode ter sido cobrada; não repita sem conferir.', situacao: null, score: null, restricoes: [], xml: r.xml } as const
      }
      return { status: 'erro', faturavel: 'nao', codigo: r.codigo, mensagem: r.mensagem, situacao: null, score: null, restricoes: [], xml: r.xml } as const
    case 'nao-concluida':
      return { status: 'nao-concluida', faturavel: 'indefinido', codigo: null, mensagem: 'Consulta não concluída. Ela pode ter sido cobrada; não repita sem conferir.', situacao: null, score: null, restricoes: [], xml: null } as const
  }
}

/**
 * Consulta cadastral REAL na Rede Busca (spec 2026-12-17-consulta-rede-busca).
 *
 * A ordem importa e cada passo protege um custo:
 *
 * 1. Validar e checar o contrato antes de tudo: nada é gravado para pedido inválido.
 * 2. HMAC antes de tudo que grava: sem a chave do cofre, falha com 503 aqui, e não deixa
 *    uma reserva que viraria «talvez cobrada» sem chamada nenhuma.
 * 3. «Em andamento?» ANTES de «já consultado?»: se a outra aba terminar entre as duas
 *    leituras, esta ainda cai numa delas. Na ordem inversa passava pelas duas e pagava de
 *    novo sem o aviso.
 * 4. «Já consultado em 6 meses?» é decisão do SERVIDOR (409), não só da tela: duas abas ou
 *    um script não pagam duas vezes. `confirmarNova` é o «sim, pagar». O 409 leva só quem,
 *    quando e qual produto — o resultado sai por `reutilizarConsulta`, que registra quem viu.
 * 5. Login e senha só depois: reaproveitar não precisa da Rede Busca, e o 422 «configure o
 *    login» não pode esconder a consulta que já existe.
 * 6. Órfã do documento encerrada e reserva `em-andamento`, que o índice único da 0076 deixa
 *    uma só: a outra chamada simultânea recebe 409 em vez de pagar de novo.
 * 7. Uma chamada, nunca repetida — no timeout a Rede Busca pode ter cobrado.
 *
 * O documento inteiro só existe em memória aqui: ao banco vão máscara e HMAC; o XML,
 * cifrado. `tenant_id` só de `ctx.membro.tenantId`.
 */
export async function consultar(ctx: ContextoGestao, corpo: unknown): Promise<ConsultaFeita> {
  exigirPermissao(ctx, 'consulta')
  const parsed = corpoConsultaSchema.safeParse(corpo)
  if (!parsed.success) throw createError({ statusCode: 422, statusMessage: 'Informe produto, documento e finalidade da consulta.' })
  const { documento, finalidade, contratoId, produto, confirmarNova } = parsed.data
  const tenantId = ctx.membro.tenantId

  const tipo = tipoDeDocumento(documento)
  if (!tipo) throw createError({ statusCode: 422, statusMessage: 'Informe um CPF ou CNPJ válido.' })
  if (contratoId) await exigirContratoVisivel(ctx, contratoId)

  const documentoHmac = hmacDeDocumento(documento)

  const agoraReal = new Date()
  const desde = new Date(agoraReal.getTime() - RESERVA_EXPIRA_MS).toISOString()
  if (await existeEmAndamento(ctx.db, tenantId, { produto, documentoHmac, desdeIso: desde })) {
    throw createError({ statusCode: 409, statusMessage: 'Já existe uma consulta deste documento em andamento.' })
  }
  if (!confirmarNova) {
    const existente = await buscarReaproveitavel(ctx.db, tenantId, { produto, documentoHmac }, agoraReal)
    if (existente) {
      const semResultado: ConsultaFeita = { ...existente, situacao: null, score: null, restricoes: [] }
      throw createError({ statusCode: 409, statusMessage: 'Este documento já foi consultado.', data: { consultaExistente: semResultado } })
    }
  }

  const conta = await lerConta(ctx.db, tenantId)
  if (!conta) throw createError({ statusCode: 422, statusMessage: 'Configure o login da Rede Busca em Configurações.' })
  const senha = decifrar(conta.senhaCifrada, 'consulta')

  await encerrarOrfasDoDocumento(ctx.db, tenantId, { produto, documentoHmac, antesDeIso: desde })

  const ultimo = await ultimoIdConsulta(ctx.db, tenantId)
  const id = proximoIdConsulta(ultimo ? [{ id: ultimo } as ConsultaFeita] : [])
  const documentoMascarado = mascararDocumento(documento)
  const reservou = await reservarConsulta(ctx.db, tenantId, {
    id, documentoMascarado, tipo, finalidade: finalidade as Finalidade, contratoId: contratoId || null, produto, documentoHmac,
    ator: { userId: ctx.membro.userId, nome: ctx.membro.nome },
  })
  if (reservou === 'duplicada') throw createError({ statusCode: 409, statusMessage: 'Outra consulta foi feita ao mesmo tempo. Tente de novo.' })

  const d = desfecho(await consultarRedeBusca({ credencial: { login: conta.login, senha }, documento, produto, rastro: { tenantId, consultaId: id } }))
  const xmlCifrado = d.xml ? cifrar(d.xml, 'consulta') : null
  let consulta: ConsultaFeita
  try {
    consulta = await finalizarConsulta(ctx.db, tenantId, id, {
      status: d.status, faturavel: d.faturavel, codigo: d.codigo, mensagem: d.mensagem,
      situacao: d.situacao, score: d.score, restricoes: [...d.restricoes], xmlCifrado,
    })
  } catch (e) {
    // A Rede Busca já respondeu — e pode ter cobrado. Grava ao menos a cobrança e o XML
    // (que o runbook abre para entender a recusa); o log diz se isso deu certo, com o código
    // que voltou e o motivo da recusa do banco.
    const xmlGuardado = await registrarResultadoNaoGravado(ctx.db, tenantId, id, { faturavel: d.faturavel, codigo: d.codigo, xmlCifrado }).catch(() => false)
    logError('gestao.consulta_finalizar_falhou', {
      tenantId, consultaId: id, produto, status: d.status, codigo: d.codigo, faturavel: d.faturavel, xmlGuardado, reason: errMessage(e),
    })
    throw createError({
      statusCode: 500,
      statusMessage: `A consulta ${id} foi feita, mas o resultado não foi gravado. Ela pode ter sido cobrada; não repita sem falar com o suporte.`,
    })
  }

  await registrarEvento(ctx.db, tenantId, {
    atorUserId: ctx.membro.userId,
    atorNome: ctx.membro.nome,
    acao: `Consulta cadastral ${id} ${ROTULO_PRODUTO[produto]} (${finalidade}) — ${documentoMascarado} — ${ROTULO_STATUS_CONSULTA[consulta.status]}`,
    alvoTipo: 'consulta',
    alvoId: id,
  })
  return consulta
}

/**
 * «Usar a consulta já feita»: não chama a Rede Busca e não cria linha — não houve
 * chamada, e a conferência da fatura não pode ver uma a mais. A finalidade nova fica no
 * evento de auditoria. Funciona sem login configurado: não precisa da Rede Busca.
 */
export async function reutilizarConsulta(ctx: ContextoGestao, id: string, corpo: unknown): Promise<ConsultaFeita> {
  exigirPermissao(ctx, 'consulta')
  const parsed = corpoReutilizarSchema.safeParse(corpo)
  if (!parsed.success) throw createError({ statusCode: 422, statusMessage: 'Informe a finalidade da consulta.' })
  const { finalidade, contratoId } = parsed.data
  const tenantId = ctx.membro.tenantId
  if (contratoId) await exigirContratoVisivel(ctx, contratoId)

  const achada = await buscarConsulta(ctx.db, tenantId, id)
  if (!achada) throw createError({ statusCode: 404, statusMessage: 'Consulta não encontrada.' })
  const { consulta, quandoIso } = achada
  const dentroDoPrazo = quandoIso >= corteDeRetencaoDeConsultas(new Date()).toISOString()
  if (consulta.status !== 'concluida' || consulta.expurgada || !dentroDoPrazo || consulta.provedor !== 'rede-busca') {
    throw createError({ statusCode: 409, statusMessage: 'Esta consulta não pode mais ser reaproveitada. Faça uma nova.' })
  }

  await registrarEvento(ctx.db, tenantId, {
    atorUserId: ctx.membro.userId,
    atorNome: ctx.membro.nome,
    acao: `Consulta cadastral ${id} reutilizada (${finalidade}) — ${consulta.documentoMascarado}${contratoId ? ` — ${contratoId}` : ''}`,
    alvoTipo: 'consulta',
    alvoId: id,
  })
  return consulta
}

// -------------------------------------------------------- login da Rede Busca

const corpoContaSchema = z.object({
  login: z.string().trim().min(1).max(200),
  // Sem trim: espaço pode fazer parte da senha. Vazio/ausente = manter a atual.
  senha: z.string().max(200).optional(),
})

/** Só `admin`: o login gasta dinheiro da imobiliária a cada consulta. A senha nunca sai. */
export async function contaConsulta(ctx: ContextoGestao): Promise<ContaRedeBuscaPublica | null> {
  exigirPermissao(ctx, 'admin')
  return lerContaPublica(ctx.db, ctx.membro.tenantId)
}

export async function salvarContaConsulta(ctx: ContextoGestao, corpo: unknown): Promise<ContaRedeBuscaPublica> {
  exigirPermissao(ctx, 'admin')
  const parsed = corpoContaSchema.safeParse(corpo)
  if (!parsed.success) throw createError({ statusCode: 422, statusMessage: 'Informe o login da Rede Busca.' })
  const { login, senha } = parsed.data
  const tenantId = ctx.membro.tenantId

  // Sem consulta de teste ao salvar: não há chamada grátis garantida — um documento
  // válido com código 0 é cobrado. A credencial se prova na primeira consulta real.
  let senhaCifrada: string
  if (senha) senhaCifrada = cifrar(senha, 'consulta')
  else {
    const atual = await lerConta(ctx.db, tenantId)
    if (!atual) throw createError({ statusCode: 422, statusMessage: 'Informe a senha da Rede Busca.' })
    senhaCifrada = atual.senhaCifrada
  }
  await salvarConta(ctx.db, tenantId, { login, senhaCifrada, userId: ctx.membro.userId, nome: ctx.membro.nome })
  await registrarEvento(ctx.db, tenantId, {
    atorUserId: ctx.membro.userId,
    atorNome: ctx.membro.nome,
    acao: senha ? 'Login e senha da Rede Busca atualizados' : 'Login da Rede Busca atualizado',
    alvoTipo: 'config',
    alvoId: 'rede-busca',
  })
  const salva = await lerContaPublica(ctx.db, tenantId)
  if (!salva) throw createError({ statusCode: 500, statusMessage: 'Falha ao salvar o login da Rede Busca.' })
  return salva
}

export async function removerContaConsulta(ctx: ContextoGestao): Promise<void> {
  exigirPermissao(ctx, 'admin')
  await removerConta(ctx.db, ctx.membro.tenantId)
  await registrarEvento(ctx.db, ctx.membro.tenantId, {
    atorUserId: ctx.membro.userId,
    atorNome: ctx.membro.nome,
    acao: 'Login da Rede Busca removido',
    alvoTipo: 'config',
    alvoId: 'rede-busca',
  })
}
