import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * Guardrail da Área do Cliente.
 *
 * Espelha `public-payload-guardrail.test.ts` e pelo mesmo motivo: a proteção
 * mais importante desta feature não é uma função, é uma DECISÃO — e decisão
 * some em refactor sem deixar erro. Por isso ela é testada no FONTE, não no
 * comportamento.
 *
 * ⚠️ A decisão trocou. A 0028 (portal antigo, sobre `contracts`) assinava o
 * download com o token DO CLIENTE: o bucket `portal-docs` tinha policy por
 * pasta, e service role teria transformado essa policy em código morto. O
 * portal atual lê as locações do gestão, e o bucket `gestao-docs` NÃO TEM
 * policy nenhuma (0061, e as tabelas do gestão também não têm policy de
 * portal): tudo o que o portal faz passa pela service_role de `contextoPortal`.
 * Não existe segunda barreira no banco. A barreira passou a ser o VÍNCULO
 * conferido no servidor por `exigirVinculo` (tenant, cliente, locação e
 * papel), e é isso que estes testes prendem: nenhuma URL assinada, upload ou
 * gravação acontece antes dele.
 *
 * Alternativa descartada: um teste de comportamento por endpoint (cliente A
 * pede o arquivo da locação B). `portal-acoes.test.ts` e o e2e já fazem isso e
 * pegam o bug que existe hoje; a varredura de fonte pega o endpoint que ainda
 * não foi escrito, que é o que o teste de comportamento não alcança.
 */

const PORTAL_API = join(process.cwd(), 'server', 'api', 'portal')
const LOCACOES_API = join(PORTAL_API, 'locacoes')
const UTILS = join(process.cwd(), 'server', 'utils')

/**
 * O fonte sem comentários.
 *
 * Os guardrails deste arquivo procuram padrões proibidos no código — e vários
 * desses padrões aparecem legitimamente em comentários, justamente para
 * explicar por que NÃO usá-los. Sem esta limpeza, documentar a regra quebra o
 * teste da regra, o que ensina a não documentar.
 */
function semComentarios(fonte: string): string {
  return fonte
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

function arquivosTs(dir: string): string[] {
  const saida: string[] = []
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) saida.push(...arquivosTs(caminho))
    else if (nome.endsWith('.ts')) saida.push(caminho)
  }
  return saida
}

const codigo = (caminho: string) => semComentarios(readFileSync(caminho, 'utf8'))
const rel = (caminho: string) => relative(process.cwd(), caminho)

/**
 * Endpoints NÃO autenticados, onde não existe token de cliente nem vínculo.
 *
 * Exceção nominal, e não um afrouxamento da regra: cada arquivo aqui precisa de
 * um motivo que sobreviva à pergunta "por que não passa por `contextoPortal`?".
 * Acrescentar um nome a esta lista é uma decisão, não um atalho.
 *
 *   - recuperar-senha: quem esqueceu a senha não está logado. Não há sessão,
 *     logo não há cliente nem locação. O endpoint compensa respondendo igual
 *     para todo mundo e com intervalo mínimo por conta (migration 0033).
 */
const SEM_SESSAO_POSSIVEL = ['recuperar-senha.post.ts']

// ---------------------------------------------------------------------------
// Leitura estrutural do fonte: declarações de topo e o que cada uma alcança
// ---------------------------------------------------------------------------

interface Declaracao {
  nome: string
  exportada: boolean
  /** Do `function`/`const` até a próxima declaração de topo: assinatura e corpo. */
  texto: string
}

/**
 * Parte o fonte (já sem comentários) em declarações de topo, `function` e
 * `const` (as arrow functions do arquivo). Ler por declaração, e não o arquivo
 * inteiro, é o que permite perguntar "ESTA função confere o vínculo antes de
 * assinar?": um `exigirVinculo(` solto em outra função do mesmo arquivo não
 * pode servir de álibi.
 */
function declaracoes(fonte: string): Declaracao[] {
  const re = /^(export )?(?:async function |function |const )(\w+)/gm
  const achados = [...fonte.matchAll(re)]
  return achados.map((m, i) => ({
    nome: m[2]!,
    exportada: !!m[1],
    texto: fonte.slice(m.index!, achados[i + 1]?.index ?? fonte.length),
  }))
}

/**
 * O que NÃO conta como efeito: módulos puros (forma de id, regra de domínio,
 * mapper, formato de arquivo, log) e tipos. Todo o resto que um util do portal
 * importa, ou que o Nitro auto-importa de `server/utils`, conta.
 *
 * A direção da lista é de propósito. A versão anterior listava os SETE nomes
 * que assinam ou gravam (`createSignedUrl(`, `gravarLocacao(`…) e tudo o que
 * ela não conhecia (`createSignedUrls(`, `storage.download(`, um helper do
 * painel como `urlDeDownload`) passava a ser "seguro" por esquecimento, mesmo
 * vindo ANTES do vínculo. Aqui a lista fechada é a dos inocentes: função nova
 * que fala com banco ou Storage cai no teste por padrão, e entrar nesta lista
 * é um ato consciente que aparece na revisão.
 */
const MODULOS_NEUTROS = [
  '~~/shared/',
  '~~/layers/gestao/domain/',
  '~~/server/mappers/',
  '~~/server/utils/gestao-documento-regras',
  '~~/server/utils/log',
  '@supabase/',
  'h3',
  'vue',
]
/** Os dois nomes de `portal-gestao` que um util pode usar sem que isso seja efeito: a conferência em si e a frase do 404. */
const NOMES_NEUTROS = ['exigirVinculo', 'MSG_LOCACAO_NAO_ENCONTRADA']

const moduloNeutro = (m: string) => MODULOS_NEUTROS.some((p) => (p.endsWith('/') ? m.startsWith(p) : m === p))

interface Importacao {
  modulo: string
  /** Nomes locais trazidos (com `as`, o alias), sem os `type`. */
  locais: string[]
}

/** `import type` e membros `type X` ficam de fora: tipo não executa nada. */
function importacoes(fonte: string): Importacao[] {
  const saida: Importacao[] = []
  for (const m of fonte.matchAll(/import\s+(type\s+)?([^'";]+?)\s+from\s+['"]([^'"]+)['"]/g)) {
    if (m[1]) continue
    const clausula = m[2]!
    const locais: string[] = []
    const chaves = clausula.match(/\{([\s\S]*)\}/)
    for (const parte of (chaves?.[1] ?? '').split(',')) {
      const t = parte.trim()
      if (!t || /^type\s/.test(t)) continue
      locais.push(t.split(/\s+as\s+/).at(-1)!.trim())
    }
    const resto = clausula.replace(/\{[\s\S]*\}/, '').replace(/,/g, ' ').trim()
    const ns = resto.match(/\*\s+as\s+(\w+)/)
    if (ns) locais.push(ns[1]!)
    else if (resto) locais.push(resto)
    saida.push({ modulo: m[3]!, locais })
  }
  return saida
}

/** Tudo o que `server/utils/**` exporta: o Nitro auto-importa, então o nome vale sem `import`. */
function exportadosDeUtils(): Map<string, string> {
  const mapa = new Map<string, string>()
  for (const caminho of arquivosTs(UTILS)) {
    for (const m of codigo(caminho).matchAll(/^export (?:async )?(?:function|const|let|class) (\w+)/gm)) {
      mapa.set(m[1]!, caminho)
    }
  }
  return mapa
}

/** Nomes que, usados, são efeito: importados de módulo não neutro ou auto-importados de outro util não neutro. */
function nomesComEfeito(caminho: string, proprias: Declaracao[]): Set<string> {
  const nomes = new Set<string>()
  for (const imp of importacoes(codigo(caminho))) {
    if (moduloNeutro(imp.modulo)) continue
    for (const l of imp.locais) if (!NOMES_NEUTROS.includes(l)) nomes.add(l)
  }
  const meus = new Set(proprias.map((d) => d.nome))
  for (const [nome, arquivo] of exportadosDeUtils()) {
    if (arquivo === caminho || meus.has(nome) || NOMES_NEUTROS.includes(nome)) continue
    if (moduloNeutro(`~~/server/utils/${basename(arquivo, '.ts')}`)) continue
    nomes.add(nome)
  }
  return nomes
}

/**
 * O client do banco e o Storage, pelo nome que for: `ctx.db`, `const { db } = ctx`,
 * `ctx['db']`. Depender do nome da variável do contexto deixaria `c.db` passar.
 */
const EFEITO_DIRETO = /\bdb\b|\bstorage\b|createSigned|serviceSupabase|\[['"](?:db|storage)['"]\]/

/** As formas de conferir o vínculo; `comVinculo`/`comoInquilino` embrulham `exigirVinculo` (testado abaixo). */
const CONFERE_VINCULO = /\b(?:exigirVinculo|comVinculo|comoInquilino)\(/

/**
 * Posição do primeiro efeito: acesso direto a client/Storage, uso de nome com
 * efeito (import ou auto-import), ou chamada a função do mesmo arquivo que
 * chega a um deles.
 */
function primeiroEfeito(decl: Declaracao, sensiveis: Set<string>, efeitos: Set<string>): number {
  const posicoes: number[] = []
  const direto = decl.texto.search(EFEITO_DIRETO)
  if (direto !== -1) posicoes.push(direto)
  for (const nome of efeitos) {
    const i = decl.texto.search(new RegExp(`\\b${nome}\\b`))
    if (i !== -1) posicoes.push(i)
  }
  for (const outra of sensiveis) {
    // A própria conferência lê a locação (é o que ela confere), e não conta como efeito.
    if (outra === decl.nome || CONFERE_VINCULO.test(`${outra}(`)) continue
    const i = decl.texto.search(new RegExp(`\\b${outra}\\(`))
    if (i !== -1) posicoes.push(i)
  }
  return posicoes.length ? Math.min(...posicoes) : -1
}

/** Fecho transitivo: quem chama (dentro do arquivo) uma função sensível também é sensível. */
function sensiveisDe(todas: Declaracao[], efeitos: Set<string>): Set<string> {
  const sensiveis = new Set<string>()
  let mudou = true
  while (mudou) {
    mudou = false
    for (const d of todas) {
      if (sensiveis.has(d.nome) || CONFERE_VINCULO.test(`${d.nome}(`)) continue
      if (primeiroEfeito(d, sensiveis, efeitos) !== -1) {
        sensiveis.add(d.nome)
        mudou = true
      }
    }
  }
  return sensiveis
}

/**
 * `portal-vistorias.ts` (Fase 4 de vistorias) entrou aqui de propósito: lê vistoria, assina foto, grava aceite e
 * contestação pela service_role, então cada exportado dele passa pelo mesmo teste de ordem que os outros dois.
 */
const ARQUIVOS_UTILS = ['portal-gestao.ts', 'portal-arquivos.ts', 'portal-vistorias.ts'].map((n) => join(UTILS, n))

/**
 * Exportados dos dois utils que NÃO são porta de entrada de dado do cliente:
 * ou não tocam locação nenhuma (`contextoPortal`, `corpoDe`, os `ehIdDe*`,
 * a mensagem), ou recebem uma locação que o chamador já provou ser do cliente
 * (`recortarLocacao`) ou escopam por conta própria o que listam
 * (`minhasLocacoes`, por `portalUserId`). Todo OUTRO exportado é entrada e tem
 * de conferir o vínculo; nome novo cai aqui por padrão, e entrar nesta lista é
 * um ato consciente que aparece na revisão.
 */
const NAO_E_ENTRADA = [
  'contextoPortal',
  'exigirVinculo',
  'minhasLocacoes',
  'recortarLocacao',
  'corpoDe',
  'ehIdDeCobranca',
  'ehIdDeComprovante',
  'MSG_LOCACAO_NAO_ENCONTRADA',
]

/** Funções que um handler `[id]` pode chamar: as entradas que conferem o vínculo. */
function entradas(): Declaracao[] {
  return ARQUIVOS_UTILS.flatMap((c) => declaracoes(codigo(c))).filter((d) => d.exportada && !NAO_E_ENTRADA.includes(d.nome))
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

describe('endpoints do portal', () => {
  const arquivos = arquivosTs(PORTAL_API)
  const autenticados = arquivos.filter((c) => !SEM_SESSAO_POSSIVEL.some((n) => c.endsWith(n)))
  const locacoes = arquivosTs(LOCACOES_API)

  test('existem endpoints para conferir', () => {
    // Se a pasta sumir ou for renomeada, este arquivo passaria vazio e mudo.
    expect(arquivos.length).toBeGreaterThan(0)
    expect(locacoes.length).toBeGreaterThan(0)
  })

  test('toda exceção da lista existe de fato', () => {
    // Nome que sobra na lista depois de o arquivo sumir vira permissão fantasma:
    // um arquivo novo com o mesmo nome herdaria a exceção sem ninguém decidir.
    for (const nome of SEM_SESSAO_POSSIVEL) {
      expect(
        arquivos.some((f) => f.endsWith(nome)),
        `${nome} está na lista de exceções mas não existe mais`,
      ).toBe(true)
    }
  })

  test('o caminho antigo, sobre contracts e portal-docs, não voltou', () => {
    // O portal antigo lia `contracts` com o token do cliente e assinava de
    // `portal-docs`, com a policy da 0028 por baixo. Um handler novo que
    // copiasse esse desenho sobre as locações do gestão assinaria com o token
    // do cliente num bucket SEM policy: o download falharia, e a "correção"
    // óbvia seria trocar por service role sem conferir vínculo.
    for (const pasta of ['contratos', 'documentos']) {
      expect(() => readdirSync(join(PORTAL_API, pasta)), `server/api/portal/${pasta} voltou`).toThrow()
    }
    for (const caminho of [...autenticados, ...ARQUIVOS_UTILS]) {
      const fonte = codigo(caminho)
      for (const proibido of [
        'getContractForClient',
        'listContractsForClient',
        "from('contracts')",
        'portal_documents',
        'portal-docs',
        'recordDocumentAccess',
      ]) {
        expect(fonte, `${rel(caminho)} lê o caminho antigo (${proibido})`).not.toContain(proibido)
      }
    }
  })

  test('todo handler autenticado começa por contextoPortal', () => {
    // Antes de ler id, query ou corpo: quem não tem sessão de cliente recebe
    // 401 igual para qualquer id, e não aprende nada sobre a forma dele.
    for (const caminho of autenticados) {
      const fonte = codigo(caminho)
      const iCtx = fonte.indexOf('await contextoPortal(event)')
      expect(iCtx, `${rel(caminho)} não chama contextoPortal`).toBeGreaterThan(-1)
      for (const leitura of ['getRouterParam(', 'getQuery(', 'readBody(']) {
        const i = fonte.indexOf(leitura)
        if (i !== -1) expect(iCtx, `${rel(caminho)} lê ${leitura} antes de contextoPortal`).toBeLessThan(i)
      }
    }
  })

  test('o handler não toca Storage, service role nem gravação: isso mora nos utils, atrás do vínculo', () => {
    // A service_role entra por `ctx.db`, montado em `contextoPortal`. Um handler
    // que assinasse ou gravasse por conta própria estaria fora do alcance do
    // teste de ordem abaixo, que lê os utils. O client é procurado pelo NOME DA
    // PROPRIEDADE (`db`, `storage`), não por `ctx.db`: com a variável chamada
    // `c`, `c.db` passava.
    for (const caminho of autenticados) {
      const fonte = codigo(caminho)
      expect(fonte, `${rel(caminho)} toca o client do banco ou o Storage`).not.toMatch(EFEITO_DIRETO)
      for (const proibido of ['gravarLocacao', '.from(', '.eq(']) {
        expect(fonte, `${rel(caminho)} usa ${proibido} direto no handler`).not.toContain(proibido)
      }
    }
  })

  /**
   * O que um handler do portal pode importar. `~~/server/mappers/gestao-locacao`
   * só pelas duas conferências de forma de id, que não tocam banco.
   *
   * Alternativa descartada: exigir que o handler "chame pelo menos uma entrada".
   * Uma entrada chamada vira álibi: `detalhe(ctx, id, …)` seguido de um util
   * novo que assina pelo `documentoId` do corpo passava verde, e o proprietário
   * da locação A baixava o extrato da B. A regra é a inversa: tudo o que o
   * handler chama de `server/` é uma entrada que confere o vínculo, ou uma das
   * poucas funções sem dado de locação.
   */
  const MODULOS_DO_HANDLER = [
    '~~/server/utils/portal-gestao',
    '~~/server/utils/portal-arquivos',
    '~~/server/utils/portal-vistorias',
    '~~/server/mappers/gestao-locacao',
  ]
  const FORMA_DE_ID = ['ehIdDeLocacao', 'ehUuid']
  const nomesPermitidos = (caminho: string) => [
    'contextoPortal',
    'corpoDe',
    'MSG_LOCACAO_NAO_ENCONTRADA',
    ...(caminho.includes('[id]') ? entradas().map((d) => d.nome) : ['minhasLocacoes']),
  ]

  test('o handler só importa os módulos do portal, nunca um repository nem um util novo', () => {
    for (const caminho of autenticados) {
      for (const imp of importacoes(codigo(caminho))) {
        expect(imp.modulo, `${rel(caminho)} importa repository: leitura e gravação moram atrás do vínculo`).not.toContain('/repositories/')
        expect(MODULOS_DO_HANDLER, `${rel(caminho)} importa ${imp.modulo}, fora da lista de módulos do portal`).toContain(imp.modulo)
        const permitidos = imp.modulo.includes('/mappers/') ? FORMA_DE_ID : nomesPermitidos(caminho)
        for (const nome of imp.locais) {
          expect(permitidos, `${rel(caminho)} importa ${nome} de ${imp.modulo}: não é entrada que confere o vínculo`).toContain(nome)
        }
      }
    }
  })

  test('o handler não usa util auto-importado que não seja entrada', () => {
    // O Nitro auto-importa `server/utils/**`: um util novo vale no handler sem
    // `import`, e o teste de imports acima não o veria.
    for (const caminho of autenticados) {
      const fonte = codigo(caminho)
      const permitidos = nomesPermitidos(caminho)
      for (const nome of exportadosDeUtils().keys()) {
        if (permitidos.includes(nome) || FORMA_DE_ID.includes(nome)) continue
        expect(fonte, `${rel(caminho)} usa ${nome} (server/utils), que não é entrada que confere o vínculo`).not.toMatch(new RegExp(`\\b${nome}\\b`))
      }
    }
  })

  test('os utils lidos pelo teste de ordem são os que os handlers importam', () => {
    // Util novo importado por um handler tem de entrar no teste de ordem: igualar
    // os dois conjuntos faz a lista fixa acompanhar o que os handlers usam, em
    // vez de ficar velha em silêncio.
    const importados = new Set<string>()
    for (const caminho of autenticados) {
      for (const imp of importacoes(codigo(caminho))) {
        if (imp.modulo.startsWith('~~/server/utils/')) importados.add(join(UTILS, `${imp.modulo.slice('~~/server/utils/'.length)}.ts`))
      }
    }
    expect([...importados].sort()).toEqual([...ARQUIVOS_UTILS].sort())
  })

  test('service role entra por um lugar só: contextoPortal', () => {
    const gestao = declaracoes(codigo(join(UTILS, 'portal-gestao.ts')))
    for (const d of gestao) {
      if (d.nome === 'contextoPortal') continue
      expect(d.texto, `portal-gestao.ts: ${d.nome} abre service role fora de contextoPortal`).not.toContain('serviceSupabase')
    }
    const contexto = gestao.find((d) => d.nome === 'contextoPortal')
    expect(contexto, 'contextoPortal não encontrado').toBeTruthy()
    // O cliente e o tenant saem do token e do host, nunca do pedido.
    expect(contexto!.texto).toContain('requirePortalUser(event)')
    expect(contexto!.texto).toContain('serviceSupabase()')

    expect(codigo(join(UTILS, 'portal-arquivos.ts')), 'portal-arquivos.ts abre o próprio client').not.toContain('serviceSupabase')
  })

  test('handler com [id] só chama função que confere o vínculo', () => {
    const permitidas = entradas().map((d) => d.nome)
    expect(permitidas.length, 'nenhuma entrada com vínculo encontrada').toBeGreaterThan(0)

    const comId = locacoes.filter((c) => c.includes('[id]'))
    expect(comId.length).toBeGreaterThan(0)
    for (const caminho of comId) {
      const fonte = codigo(caminho)
      const chamadas = permitidas.filter((n) => new RegExp(`\\b${n}\\(`).test(fonte))
      const direto = /\bexigirVinculo\(/.test(fonte)
      expect(
        chamadas.length > 0 || direto,
        `${rel(caminho)} recebe [id] e não chama função que confere o vínculo (${permitidas.join(', ')})`,
      ).toBe(true)
      // O recorte puro não confere nada: quem o chama sem vínculo recorta a locação de qualquer um.
      expect(fonte, `${rel(caminho)} chama recortarLocacao sem passar pelo vínculo`).not.toContain('recortarLocacao(')
    }
  })

  test('o handler sem [id] só lista o que é do cliente da sessão', () => {
    const semId = locacoes.filter((c) => !c.includes('[id]'))
    for (const caminho of semId) {
      expect(codigo(caminho), `${rel(caminho)} não usa minhasLocacoes`).toContain('minhasLocacoes(')
    }
  })
})

describe('o vínculo vem antes de assinar, subir ou gravar', () => {
  test('exigirVinculo confere forma, vínculo e só então lê a locação', () => {
    const d = declaracoes(codigo(join(UTILS, 'portal-gestao.ts'))).find((x) => x.nome === 'exigirVinculo')
    expect(d, 'exigirVinculo não encontrado').toBeTruthy()
    const t = d!.texto

    const iForma = t.indexOf('ehIdDeLocacao(locacaoId)')
    const iVinculo = t.indexOf('buscarVinculoDoCliente(')
    const iLocacao = t.indexOf('buscarLocacao(')
    expect(iForma, 'a forma do id deixou de ser conferida').toBeGreaterThan(-1)
    expect(iVinculo).toBeGreaterThan(iForma)
    // Quem não tem vínculo nem causa a leitura de `gestao_locacoes`.
    expect(iLocacao).toBeGreaterThan(iVinculo)
    // Os quatro lados do vínculo, todos de fonte confiável: tenant do host, cliente do token.
    expect(t).toContain('buscarVinculoDoCliente(ctx.db, ctx.tenant.id, ctx.portalUserId, locacaoId, papel)')
    expect(t).toContain('ctx.temGestao')
    // A locação lida é a do VÍNCULO, não a do id pedido.
    expect(t).toContain('buscarLocacao(ctx.db, ctx.tenant.id, vinculo.locacaoId)')
  })

  test('todo exportado que dá acesso a dado confere o vínculo ANTES do primeiro efeito', () => {
    for (const caminho of ARQUIVOS_UTILS) {
      const todas = declaracoes(codigo(caminho))
      const efeitos = nomesComEfeito(caminho, todas)
      const sensiveis = sensiveisDe(todas, efeitos)
      for (const d of todas.filter((x) => x.exportada && !NAO_E_ENTRADA.includes(x.nome))) {
        const iVinculo = d.texto.search(CONFERE_VINCULO)
        const iEfeito = primeiroEfeito(d, sensiveis, efeitos)
        expect(iVinculo, `${rel(caminho)}: ${d.nome} não confere o vínculo`).toBeGreaterThan(-1)
        // Ordem importa: conferir depois de assinar é não conferir.
        if (iEfeito !== -1) {
          expect(iVinculo, `${rel(caminho)}: ${d.nome} assina, sobe ou grava antes de conferir o vínculo`).toBeLessThan(iEfeito)
        }
      }
    }
  })

  test('o teste enxerga as entradas que existem hoje', () => {
    // Um parser que parasse de reconhecer as funções passaria o teste acima
    // vazio, e o vazio é exatamente o estado em que ninguém confere nada.
    const arquivo = join(UTILS, 'portal-arquivos.ts')
    const todas = declaracoes(codigo(arquivo))
    const sensiveis = sensiveisDe(todas, nomesComEfeito(arquivo, todas))
    for (const nome of ['urlDoBoleto', 'urlDoDocumento', 'urlDoComprovante', 'iniciarComprovante', 'confirmarComprovante', 'pedirSegundaViaPortal']) {
      expect(todas.some((d) => d.nome === nome && d.exportada), `${nome} não encontrado em portal-arquivos.ts`).toBe(true)
      expect(sensiveis.has(nome), `${nome} deixou de ser lido como função que assina ou grava`).toBe(true)
    }
    expect(entradas().map((d) => d.nome)).toContain('detalhe')

    const vistorias = join(UTILS, 'portal-vistorias.ts')
    const deVistorias = declaracoes(codigo(vistorias))
    const sensiveisV = sensiveisDe(deVistorias, nomesComEfeito(vistorias, deVistorias))
    for (const nome of ['listarVistoriasPortal', 'detalheVistoriaPortal', 'aceitarVistoria', 'contestarVistoria', 'iniciarMidiaPortal', 'confirmarMidiaPortal', 'urlDaMidiaPortal']) {
      expect(deVistorias.some((d) => d.nome === nome && d.exportada), `${nome} não encontrado em portal-vistorias.ts`).toBe(true)
      expect(sensiveisV.has(nome), `${nome} deixou de ser lido como função que lê, assina ou grava`).toBe(true)
    }
  })

  test('aceite, contestação e foto da contestação têm o papel de inquilino fixo no código', () => {
    // A ciência do laudo é do inquilino. Com o papel vindo do pedido, o proprietário aceitaria a vistoria em nome
    // dele dizendo-se inquilino, e o vínculo só confirmaria que ele TEM o papel que pediu.
    const todas = declaracoes(codigo(join(UTILS, 'portal-vistorias.ts')))
    for (const nome of ['aceitarVistoria', 'contestarVistoria', 'iniciarMidiaPortal', 'confirmarMidiaPortal']) {
      const d = todas.find((x) => x.nome === nome)!
      expect(d.texto, `${nome} recebe papel por parâmetro`).not.toMatch(/\bpapel\b/)
      expect(d.texto, `${nome} não confere como inquilino`).toContain("exigirVinculo(ctx, locacaoId, 'inquilino')")
    }
  })

  test('as primitivas só existem em portal-arquivos.ts e passam por funções que conferem', () => {
    // `assinar` e `aplicarNaLocacao` não são exportadas e recebem a locação já
    // provada. Se alguém as exportasse, ou chamasse de fora, o teste de ordem
    // acima não as alcançaria como entrada.
    const todas = declaracoes(codigo(join(UTILS, 'portal-arquivos.ts')))
    for (const nome of ['assinar', 'aplicarNaLocacao', 'documentoEntregavel', 'descartarEnviosAnteriores', 'compensarEnvio']) {
      const d = todas.find((x) => x.nome === nome)
      expect(d, `${nome} sumiu: a lista deste teste está velha`).toBeTruthy()
      expect(d!.exportada, `${nome} foi exportada: virou porta de entrada sem vínculo`).toBe(false)
    }
  })

  test('boleto, comprovante e segunda via têm o papel fixo no código', () => {
    // Quem paga o aluguel é o inquilino. Se o papel viesse do pedido, o
    // proprietário ou o fiador pediriam o boleto dizendo-se inquilinos; a
    // conferência do vínculo só diz que a pessoa TEM aquele papel, não qual
    // papel a ação deveria exigir.
    const todas = declaracoes(codigo(join(UTILS, 'portal-arquivos.ts')))
    for (const nome of ['urlDoBoleto', 'urlDoComprovante', 'iniciarComprovante', 'confirmarComprovante', 'pedirSegundaViaPortal']) {
      const d = todas.find((x) => x.nome === nome)!
      expect(d.texto, `${nome} recebe papel por parâmetro`).not.toMatch(/\bpapel\b/)
      expect(d.texto, `${nome} não confere como inquilino`).toContain('comoInquilino(ctx, locacaoId)')
    }
    const comoInquilino = todas.find((x) => x.nome === 'comoInquilino')!
    expect(comoInquilino.texto).toContain("comVinculo(ctx, locacaoId, 'inquilino')")
    const comVinculo = todas.find((x) => x.nome === 'comVinculo')!
    expect(comVinculo.texto).toContain('exigirVinculo(ctx, locacaoId, papel)')

    // Só o documento liberado pelo painel serve a qualquer papel: a pessoa
    // escolhe QUAL das suas locações abre (inquilina e fiadora da mesma), e o
    // vínculo no banco confirma.
    const comPapel = todas.filter((d) => d.exportada && /^[^{]*\bpapel\b/.test(d.texto.slice(0, d.texto.indexOf('{') + 1)))
    expect(comPapel.map((d) => d.nome)).toEqual(['urlDoDocumento'])
  })

  test('a URL assinada sai de um caminho que veio da linha e é do tenant', () => {
    const assinar = declaracoes(codigo(join(UTILS, 'portal-arquivos.ts'))).find((d) => d.nome === 'assinar')!
    const iPasta = assinar.texto.indexOf('caminhoPertenceAoTenant(')
    const iAssina = assinar.texto.indexOf('createSignedUrl(')
    expect(iPasta).toBeGreaterThan(-1)
    expect(iAssina).toBeGreaterThan(-1)
    // O caminho do objeto sai da linha do documento, e a pasta do tenant é
    // conferida antes de assinar: sem policy no bucket, é isto que impede uma
    // linha com `storage_path` de outro tenant de virar download.
    expect(iPasta).toBeLessThan(iAssina)
    // E limite por cliente antes de emitir link, com o mesmo contador do download.
    expect(assinar.texto.indexOf('assertSubmitRateLimit(')).toBeLessThan(iAssina)
  })
})

describe('o escopo nunca vem do corpo nem da query', () => {
  const handlers = arquivosTs(LOCACOES_API)
  const utilArquivos = codigo(join(UTILS, 'portal-arquivos.ts'))

  /**
   * Só estes dois handlers leem `?papel=`, e só para dizer QUAL das locações do
   * cliente ele quer abrir. O recorte e a autorização saem do papel do VÍNCULO
   * achado no banco (`exigirVinculo`), e papel sem vínculo é 404.
   */
  const LE_PAPEL_DA_QUERY = [
    '[id].get.ts',
    join('documentos', '[docId].post.ts'),
    // Leitura de vistoria: inquilino e proprietário veem recortes diferentes, e a mesma pessoa pode ser os dois.
    // Aceitar, contestar e enviar foto NÃO estão aqui: o papel delas é fixo no código (teste abaixo).
    'vistorias.get.ts',
    join('vistorias', '[vistoriaId].get.ts'),
    join('vistorias', '[vistoriaId]', 'midias', '[midiaId].get.ts'),
  ]

  test('só os handlers de leitura da lista leem papel, e da query', () => {
    for (const caminho of handlers) {
      const fonte = codigo(caminho)
      const permitido = LE_PAPEL_DA_QUERY.some((n) => caminho.endsWith(n))
      if (!permitido) {
        expect(fonte, `${rel(caminho)} lê papel`).not.toMatch(/\bpapel\b/)
        continue
      }
      expect(fonte, `${rel(caminho)} deveria ler papel só da query`).toContain('const { papel } = getQuery(event)')
      expect(fonte, `${rel(caminho)} lê papel do corpo`).not.toContain('readBody')
    }
    for (const nome of LE_PAPEL_DA_QUERY) {
      expect(handlers.some((c) => c.endsWith(nome)), `${nome} está na lista mas não existe mais`).toBe(true)
    }
  })

  test('o corpo só passa por corpoDe, e dele só saem campos do arquivo', () => {
    for (const caminho of handlers) {
      const fonte = codigo(caminho)
      const semCorpo = fonte.replaceAll('corpoDe(await readBody(event))', '')
      expect(semCorpo, `${rel(caminho)} lê o corpo sem passar por corpoDe`).not.toContain('readBody')
      if (fonte.includes('readBody')) {
        expect(fonte, `${rel(caminho)} mistura o corpo com escopo`).not.toMatch(/tenant|portalUser|portal_user|\bpapel\b/i)
      }
    }
  })

  test('os utils só usam do corpo o que é dado do arquivo, nunca tenant, cliente ou papel', () => {
    // `b` é o corpo. Cada campo lido é conferido pela função que o usa; o que
    // não pode aparecer é um campo de ESCOPO, porque `tenant_id` e o cliente
    // saem de `ctx` (host e token), e aceitá-los do corpo deixaria qualquer
    // cliente autenticado agir na locação de outro.
    const lidos = new Set([...utilArquivos.matchAll(/\bb\.(\w+)/g)].map((m) => m[1]))
    expect([...lidos].sort()).toEqual(['cobrancaId', 'data', 'documentoId', 'mime', 'nome', 'tamanho', 'valor'])
  })

  test('tenant e cliente de toda gravação saem de ctx', () => {
    for (const m of utilArquivos.matchAll(/const tenantId = ([^\n]+)/g)) {
      expect(m[1]!.trim(), 'tenantId de portal-arquivos.ts não sai de ctx.tenant.id').toBe('ctx.tenant.id')
    }
    // O autor do evento e o limite por cliente usam o cliente da SESSÃO.
    expect(utilArquivos).toContain('atorUserId: ctx.portalUserId')
    expect(utilArquivos).toContain('value: ctx.portalUserId')
    expect(utilArquivos).not.toMatch(/portalUserId:\s*b\./)
  })
})

describe('o bucket dos documentos nunca vira URL pública', () => {
  test('nenhum código chama getPublicUrl no bucket dos documentos', () => {
    // `portal-docs` (0028) e `gestao-docs` (0061) nascem privados, e o download
    // passa por URL assinada de vida curta. `getPublicUrl` não falharia alto
    // num bucket privado — ele devolve uma URL que simplesmente não funciona,
    // ou pior, funcionaria se alguém marcasse o bucket como público um dia.
    // Achar a chamada no fonte é mais confiável que descobrir pelo comportamento.
    //
    // O gestão tem outro bucket, PÚBLICO de propósito (fotos do imóvel, em
    // `gestao-fotos.ts`): ali `getPublicUrl` é o desenho, e o arquivo não cita
    // nenhum dos dois buckets de documento.
    const raizes = [
      join(process.cwd(), 'server'),
      join(process.cwd(), 'app'),
      join(process.cwd(), 'shared'),
      join(process.cwd(), 'layers'),
    ]
    for (const raiz of raizes) {
      for (const caminho of arquivosPorExtensao(raiz, ['.ts', '.vue'])) {
        const fonte = readFileSync(caminho, 'utf8')
        if (!/portal-docs|gestao-docs|BUCKET_GESTAO_DOCS/.test(fonte)) continue
        expect(fonte, `${caminho} usa getPublicUrl no bucket privado`).not.toContain('getPublicUrl')
      }
    }
  })
})

describe('a área do cliente fica fora da indexação', () => {
  test('o sitemap não lista /area-cliente', () => {
    // O sitemap é montado a partir de uma lista explícita (home, quero-vender,
    // categorias, bairros, imóveis). Este teste trava a lista.
    const fonte = readFileSync(
      join(process.cwd(), 'server', 'routes', 'sitemap.xml.get.ts'),
      'utf8',
    )
    expect(fonte).not.toContain('area-cliente')
  })

  test('toda página do portal declara noindex', () => {
    const paginas = arquivosVue(join(process.cwd(), 'app', 'pages', 'area-cliente'))
    expect(paginas.length).toBeGreaterThan(0)
    for (const caminho of paginas) {
      const fonte = readFileSync(caminho, 'utf8')
      expect(fonte, `${caminho} sem noindex`).toContain('noindex')
    }
  })
})

function arquivosPorExtensao(dir: string, exts: string[]): string[] {
  const saida: string[] = []
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) saida.push(...arquivosPorExtensao(caminho, exts))
    else if (exts.some((e) => nome.endsWith(e))) saida.push(caminho)
  }
  return saida
}

function arquivosVue(dir: string): string[] {
  const saida: string[] = []
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) saida.push(...arquivosVue(caminho))
    else if (nome.endsWith('.vue')) saida.push(caminho)
  }
  return saida
}

describe('o convite só gera token em dois casos', () => {
  /**
   * ⚠️ A versão anterior deste bloco exigia que `linkDeRedefinicao` morasse sob
   * um `else if (existente)` — e essa era exatamente a condição ERRADA. A linha
   * em `portal_users` é criada também no caso 3 (conta preexistente de
   * terceiro), então bastava convidar duas vezes para a segunda chamada se
   * julgar reenvio e emitir o `recovery` na caixa da vítima. O teste passava
   * verde protegendo o buraco, porque afirmava sobre a forma do código e não
   * sobre o que ele faz.
   *
   * Quem responde por essa regra agora é `test/server/portal-invite.test.ts`,
   * que chama a função de verdade e verifica o e-mail que sai. O que ficou aqui
   * é só o que teste de unidade não alcança: que a condição do ramo seja a
   * coluna de confirmação, e não a existência da linha.
   */
  test('o ramo do token olha a confirmação do vínculo, não a existência da linha', () => {
    const fonte = readFileSync(
      join(process.cwd(), 'server', 'repositories', 'portal-invite.repository.ts'),
      'utf8',
    )

    const iChamada = fonte.indexOf('await linkDeRedefinicao(')
    expect(iChamada, 'linkDeRedefinicao não é mais chamado').toBeGreaterThan(-1)

    const antes = fonte.slice(0, iChamada)
    const iRamo = antes.lastIndexOf('} else if (vinculoConfirmado) {')
    expect(
      iRamo,
      'linkDeRedefinicao saiu do ramo `else if (vinculoConfirmado)` — convidar duas vezes voltaria a emitir token para conta de terceiro',
    ).toBeGreaterThan(-1)

    // E nada entre o ramo e a chamada pode ter fechado o bloco.
    expect(antes.slice(iRamo).includes('\n  } else {')).toBe(false)

    // A confirmação vem da coluna, não de qualquer outro sinal do request.
    expect(semComentarios(fonte)).toContain(
      'const vinculoConfirmado = !!existente?.access_confirmed_at',
    )
  })

  test('quem confirma o vínculo é o login da própria pessoa', () => {
    // A outra metade da regra. Se a gravação sair de `requirePortalUser`, o
    // caso 3 nunca mais vira caso 2 — o reenvio legítimo para de funcionar sem
    // ninguém perceber, porque falhar fechado é silencioso.
    const fonte = semComentarios(
      readFileSync(join(process.cwd(), 'server', 'utils', 'portal-auth.ts'), 'utf8'),
    )
    expect(fonte).toContain('access_confirmed_at')
    // Por service role: a policy do cliente sobre a própria linha é de leitura.
    expect(fonte).toContain('serviceSupabase()')
  })

  test('o caso de conta preexistente manda o template sem token', () => {
    const fonte = readFileSync(
      join(process.cwd(), 'server', 'repositories', 'portal-invite.repository.ts'),
      'utf8',
    )
    expect(fonte).toContain('emailAcessoLiberado')
    // E o resultado diz à tela qual caso foi, para ela não prometer um link que
    // não existe.
    expect(fonte).toContain('contaPreexistente')
  })
})

describe('o destino do link nunca vem de header', () => {
  const ARQUIVOS = [
    join(process.cwd(), 'server', 'api', 'admin', 'portal-users.post.ts'),
    join(process.cwd(), 'server', 'api', 'portal', 'recuperar-senha.post.ts'),
  ]

  test('quem gera link de sessão usa portalOrigin, não a origem da requisição', () => {
    // `getRequestURL(event).origin` sai de Host/X-Forwarded-Host — dado do
    // cliente. Como o link carrega `?code=`, um header forjado faria o e-mail da
    // vítima apontar para o servidor de quem forjou, que receberia o token ao
    // primeiro clique. A origem tem que sair do banco.
    for (const caminho of ARQUIVOS) {
      const codigo = semComentarios(readFileSync(caminho, 'utf8'))
      expect(codigo, `${caminho} ainda deriva o destino da requisição`).not.toContain(
        'getRequestURL(event).origin',
      )
      expect(codigo, `${caminho} não usa portalOrigin`).toContain('portalOrigin')
    }
  })

  test('portalOrigin não aceita host da requisição como fonte', () => {
    const codigo = semComentarios(
      readFileSync(join(process.cwd(), 'server', 'utils', 'portal-origin.ts'), 'utf8'),
    )
    // Nem o evento entra aqui: a assinatura recebe client e tenant.
    expect(codigo).not.toContain('getRequestURL')
    expect(codigo).not.toContain('getHostname')
    expect(codigo).not.toContain('getRequestHost')
    expect(codigo).toContain('getPrimaryDomain')
  })
})

describe('conta de equipe não vira cadastro de cliente', () => {
  test('o convite recusa e-mail que é membro de painel', () => {
    // auth.users é compartilhado entre equipe e cliente. Sem esta recusa, uma
    // imobiliária cadastra o operador de outra como "cliente" — com nome, CPF e
    // telefone digitados por terceiro, sem ninguém perguntar a ele.
    const fonte = readFileSync(
      join(process.cwd(), 'server', 'repositories', 'portal-invite.repository.ts'),
      'utf8',
    )
    expect(fonte).toContain('ehMembroDePainel')
    expect(fonte).toContain("from('tenant_members')")

    // Só para vínculo novo: recusar no reenvio quebraria um vínculo que já
    // existe, sem proteger nada. "Novo" inclui o cliente cadastrado SEM acesso
    // (0050) que ganha acesso agora — ligar a conta a ele é o mesmo risco de
    // um cadastro do zero, e a recusa precisa valer ali também.
    expect(fonte).toContain('const vinculoNovo = !existente || !existente.user_id')
    expect(fonte).toContain('vinculoNovo && (await ehMembroDePainel(')
  })

  test('a recusa não revela que a conta é administrativa', () => {
    // Quem cadastra não precisa descobrir, pelo erro, que aquele endereço é de
    // equipe em alguma imobiliária da plataforma.
    const fonte = readFileSync(
      join(process.cwd(), 'server', 'repositories', 'portal-invite.repository.ts'),
      'utf8',
    )
    const casado = fonte.match(/statusMessage:\s*\n?\s*'([^']*endereço pessoal[^']*)'/)
    expect(casado, 'mensagem de recusa não encontrada').toBeTruthy()

    const mensagem = (casado?.[1] || '').toLowerCase()
    for (const vazamento of ['equipe', 'administrativ', 'painel', 'imobiliária']) {
      expect(mensagem, `a mensagem revela "${vazamento}"`).not.toContain(vazamento)
    }
  })
})

describe('o entitlement do portal', () => {
  test('a suspensão NÃO menciona pagamento', () => {
    // Decisão do plano: expor a inadimplência da imobiliária aos clientes DELA
    // é dano à imagem de terceiro. O cliente é mandado para quem tem a relação
    // com ele, sem saber por quê.
    const fonte = readFileSync(join(process.cwd(), 'server', 'utils', 'portal-auth.ts'), 'utf8')
    const casado = fonte.match(/statusMessage:\s*\n?\s*'([^']*temporariamente indisponível[^']*)'/)
    expect(casado, 'mensagem de suspensão não encontrada').toBeTruthy()

    const msg = (casado?.[1] || '').toLowerCase()
    for (const proibido of ['pagamento', 'pagar', 'fatura', 'inadimpl', 'assinatura', 'plano']) {
      expect(msg, `a mensagem menciona "${proibido}"`).not.toContain(proibido)
    }
  })

  test('requirePortalUser usa a mesma regra que o teste cobre', () => {
    // A regra da carência existe em dois lugares: aqui e em `is_portal_user()`
    // no banco. Duas implementações acabariam discordando, e a que discorda em
    // produção é a que ninguém testou — foi o que aconteceu com `> now()`
    // contra o `>= current_date` do banco.
    const fonte = readFileSync(join(process.cwd(), 'server', 'utils', 'portal-auth.ts'), 'utf8')
    expect(fonte).toContain('recursoAtivo(')
  })
})

describe('campos internos nunca saem numa resposta do portal', () => {
  /**
   * Os três que o card 3.2 nomeia, mais os que a 0028 pôs em
   * `contract_internal` justamente para não vazarem.
   *
   * `admin_fee_percent` é margem comercial: o proprietário tem direito ao
   * número, mas ele chega pelo extrato de repasse — documento endereçado —, não
   * por consulta à API.
   *
   * ⚠️ `ContractForClient` e o mapper são do portal antigo e não têm mais
   * consumidor desde que o portal passou a ler as locações do gestão. Ficam
   * (e este teste com eles) enquanto `contracts` existir por causa do `/admin`:
   * o modelo e o mapper continuam exportados, e um endpoint futuro que os
   * reaproveitasse herdaria a proteção. O recorte do portal ATUAL é por
   * allowlist em `portal-locacao-recorte.test.ts`.
   */
  const PROIBIDOS_SNAKE = ['notes', 'external_id', 'admin_fee_percent']
  const PROIBIDOS_CAMEL = ['notes', 'externalId', 'adminFeePercent']

  test('o tipo ContractForClient não declara nenhum deles', () => {
    // A fronteira é o TIPO: se ele não tem o campo, nenhuma tela pode devolvê-lo
    // sem o typecheck reclamar.
    const modelo = readFileSync(join(process.cwd(), 'shared', 'models', 'portal.ts'), 'utf8')
    const i = modelo.indexOf('export interface ContractForClient')
    expect(i).toBeGreaterThan(-1)
    const bloco = modelo.slice(i, modelo.indexOf('}', i))

    for (const campo of PROIBIDOS_CAMEL) {
      expect(bloco, `ContractForClient declara ${campo}`).not.toContain(`${campo}:`)
    }
  })

  test('nenhum endpoint do portal lê a tabela de campos internos', () => {
    // `contract_internal` existe para ser lida SÓ pelo painel. Um select dela
    // num endpoint do portal seria o vazamento inteiro numa linha.
    const portal = [...arquivosPorExtensao(PORTAL_API, ['.ts']), ...ARQUIVOS_UTILS]
    for (const caminho of portal) {
      const fonte = readFileSync(caminho, 'utf8')
      expect(fonte, `${caminho} toca contract_internal`).not.toContain('contract_internal')
      expect(fonte, `${caminho} chama getContractInternal`).not.toContain('getContractInternal')
    }
  })

  test('o mapper do cliente monta do zero, sem espalhar a row', () => {
    // Copiar a row e apagar chaves é como uma coluna interna nova chega ao
    // portal sem ninguém decidir: o `delete` de hoje não sabe da coluna de
    // amanhã. O teste trava a forma, não o resultado.
    const mapper = readFileSync(join(process.cwd(), 'server', 'mappers', 'contract.mapper.ts'), 'utf8')
    const i = mapper.indexOf('export function toContractForClientModel')
    const bloco = mapper.slice(i, mapper.indexOf('\n}', i))

    expect(bloco, 'o mapper do cliente espalha a row').not.toContain('...row')
    expect(bloco, 'o mapper do cliente usa delete').not.toContain('delete ')
    for (const campo of PROIBIDOS_SNAKE) {
      expect(bloco, `o mapper do cliente lê ${campo}`).not.toContain(campo)
    }
  })

  test('a URL assinada tem vida curta', () => {
    // Card 3.2. URL longa vazada num print ou num encaminhamento de e-mail vira
    // acesso permanente ao documento — e, sem policy no bucket, a URL é a única
    // coisa que separa o arquivo do mundo.
    const regras = readFileSync(join(process.cwd(), 'server', 'utils', 'gestao-documento-regras.ts'), 'utf8')
    const casado = regras.match(/VALIDADE_DOWNLOAD_SEGUNDOS\s*=\s*(\d+)/)
    expect(casado, 'TTL da URL assinada não encontrado').toBeTruthy()

    const segundos = Number(casado?.[1])
    expect(segundos, 'TTL alto demais para uma URL que dá acesso a documento').toBeLessThanOrEqual(300)
    expect(segundos, 'TTL curto demais: o download nem começa').toBeGreaterThanOrEqual(30)

    // E é ESSA constante que o portal usa, não um número solto ao lado.
    const portal = codigo(join(UTILS, 'portal-arquivos.ts'))
    expect(portal).toMatch(/createSignedUrl\(storagePath!, VALIDADE_DOWNLOAD_SEGUNDOS/)
  })
})
