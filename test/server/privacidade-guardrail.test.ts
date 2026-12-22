import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { documentoServeAoPapel } from '~~/layers/gestao/domain/documentos'

/**
 * A política de `/privacidade` afirma o que o site coleta, com quem
 * compartilha e que não grava cookie. Ela é texto: nada nela quebra quando o
 * código muda. Este teste é o que quebra.
 *
 * Cada lista abaixo é o estado que a política descreve hoje. Mudou o código,
 * o teste cai, e a mensagem diz qual seção de `app/pages/privacidade.vue` e
 * qual questão de `docs/runbooks/lgpd-site-publico.md` rever. Atualizar a
 * lista SEM atualizar a política é o erro que este arquivo existe para tornar
 * visível na revisão.
 *
 * O caso mais caro é o cookie: a decisão de não ter banner depende de o site
 * não gravar nenhum. Um pixel de anúncio que entre sem banner que bloqueie o
 * script até o aceite é violação do Guia de Cookies da ANPD, não detalhe.
 */

const RAIZ = process.cwd()
const POLITICA = 'app/pages/privacidade.vue'
const PARECER = 'docs/runbooks/lgpd-site-publico.md'

function arquivos(dir: string, ext = /\.(ts|vue)$/): string[] {
  const out: string[] = []
  for (const nome of readdirSync(join(RAIZ, dir))) {
    const caminho = join(dir, nome)
    if (statSync(join(RAIZ, caminho)).isDirectory()) out.push(...arquivos(caminho, ext))
    else if (ext.test(nome)) out.push(caminho)
  }
  return out
}

function ler(caminho: string): string {
  return readFileSync(join(RAIZ, caminho), 'utf8')
}

function semComentarios(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '')
}

describe('privacidade: o que a política afirma continua verdade', () => {
  test('nenhum cookie novo', () => {
    // `dev_tenant`: só com `allowTenantSwitch`, que é falso em produção.
    // `gestao-cookie.ts`: cookie de sessão do painel interno (/gestao), estritamente necessário, só
    // depois do login de quem trabalha na imobiliária; visitante do site não o recebe.
    const PERMITIDOS = ['server/middleware/tenant.ts', 'server/utils/gestao-cookie.ts']
    const usos = ['app', 'server', 'shared']
      .flatMap((d) => arquivos(d))
      .filter((f) => /\b(setCookie|useCookie)\s*\(|document\.cookie/.test(semComentarios(ler(f))))
      .map((f) => relative(RAIZ, join(RAIZ, f)))
    expect(
      usos.filter((f) => !PERMITIDOS.includes(f)),
      `Cookie novo. A política (${POLITICA}, "Cookies e estatísticas") afirma que o site não grava ` +
        `cookie, e é isso que dispensa o banner (${PARECER}, "Banner de cookies"). Cookie estritamente ` +
        `necessário: descreva na política e acrescente o arquivo aqui. Qualquer outro: banner que ` +
        `bloqueie o script até o aceite, antes de ir ao ar.`,
    ).toEqual([])
  })

  test('nenhum terceiro novo recebendo dado do navegador', () => {
    // A CSP é a lista real do que a página pode carregar e para onde pode
    // mandar dado — o navegador bloqueia o resto. Por isso vigiar ela, e não
    // o código: um script colado no <head> por qualquer caminho passa por aqui.
    const config = semComentarios(ler('nuxt.config.ts'))
    const diretiva = (nome: string) =>
      (config.match(new RegExp(`"${nome}\\s+([^"]*)"`))?.[1] ?? '').split(/\s+/).filter((s) => s.startsWith('http') || s.startsWith('wss'))

    expect(
      { script: diretiva('script-src'), connect: diretiva('connect-src') },
      `Terceiro novo na CSP. Atualize "Com quem compartilhamos" em ${POLITICA} e a tabela de ` +
        `tratamentos em ${PARECER}. Se for rastreamento ou anúncio, veja "Banner de cookies" antes.`,
    ).toEqual({
      // Vercel Analytics e Speed Insights — "Cookies e estatísticas" e "Vercel" na política.
      script: ['https://va.vercel-scripts.com', 'https://challenges.cloudflare.com'],
      // (A Cloudflare entra aqui pelo Turnstile do login do /gestao — "Cloudflare (Turnstile)" na política.)
      // Supabase — "Supabase" na política (banco e armazenamento, no Brasil).
      connect: ['https://*.supabase.co', 'wss://*.supabase.co'],
    })
  })

  test('nenhum serviço externo novo chamado pelo servidor', () => {
    const hosts = new Set<string>()
    for (const f of arquivos('server')) {
      for (const m of semComentarios(ler(f)).matchAll(/fetch\(\s*['"`]https:\/\/([^/'"`]+)/g)) hosts.add(m[1]!)
    }
    // Adaptadores de serviço externo (`server/services`) montam a URL a partir
    // de uma constante, não de um `fetch('https://…')` literal — e o Asaas
    // passou invisível à regex acima na primeira versão. Aqui, QUALQUER
    // endereço https escrito nesses arquivos conta como destino.
    for (const f of arquivos('server/services')) {
      for (const m of semComentarios(ler(f)).matchAll(/['"`]https:\/\/([a-z0-9.-]+)/g)) hosts.add(m[1]!)
    }
    // SDKs chamam o serviço por dentro, sem URL no nosso código: vigiados pelo
    // package.json. A regex pega os nomes típicos de quem recebe dado de
    // pessoa (e-mail, SMS, anúncio, rastreamento, suporte, pagamento).
    const pkg = JSON.parse(ler('package.json')) as { dependencies?: Record<string, string> }
    const sdks = Object.keys(pkg.dependencies ?? {}).filter((d) =>
      /sdk|analytics|insights|pixel|gtag|tag-?manager|sentry|posthog|segment|mixpanel|amplitude|hotjar|clarity|intercom|crisp|tawk|zendesk|resend|sendgrid|mailgun|twilio|stripe|mercadopago|pagar/i.test(d),
    )

    expect(
      { hosts: [...hosts].sort(), sdks: sdks.sort() },
      `Serviço externo novo. Se ele recebe dado de visitante ou cliente, atualize "Com quem ` +
        `compartilhamos" em ${POLITICA} e veja a transferência internacional (Q3) em ${PARECER}.`,
    ).toEqual({
      hosts: [
        // Sentry — "Sentry" na política (erros técnicos do servidor, EUA). O host vem da DSN, por isso o
        // literal abaixo é o do template em `server/utils/sentry.ts`; o que sai é limpo por `limparTexto`.
        '${dsn.host}',
        // Asaas — "Asaas" na política (boleto e Pix do aluguel, no Brasil),
        // produção e sandbox.
        'api-sandbox.asaas.com',
        'api.asaas.com',
        // Resend — "Resend" na política (aviso de lead e, na Área do Cliente, acesso liberado, senha e
        // avisos de boleto, comprovante e vistoria e o de fim de acesso; EUA).
        'api.resend.com',
        // Cloudflare Turnstile — "Cloudflare (Turnstile)" na política (captcha do login do /gestao,
        // `server/utils/gestao-captcha.ts`; só o token e o IP vão no siteverify).
        'challenges.cloudflare.com',
        // Rede Busca — "Rede Busca" na política (consulta cadastral pedida pela imobiliária no /gestao,
        // `server/services/consulta/rede-busca.ts`; CPF/CNPJ do inquilino ou fiador, no Brasil).
        'www.redebusca.com.br',
      ],
      sdks: [
        // Descrição por IA: recebe só dados do imóvel, nunca do visitante —
        // `test/server/descricao-prompt.test.ts` trava isso. Por isso não
        // aparece na política.
        '@anthropic-ai/sdk',
        '@vercel/analytics',
        '@vercel/speed-insights',
      ],
    })
  })

  test('os prazos da Área do Cliente que a política mostra são os que o cron aplica', () => {
    // A política importa as constantes, como faz com `LEAD_RETENCAO_MESES`: o número que o cliente lê e o
    // que o expurgo aplica não podem divergir. Escrever "5 anos" ou "90 dias" à mão na página reabre isso.
    const politica = ler(POLITICA)
    const fonte = semComentarios(politica)
    expect(politica, `A política deve importar as constantes de prazo (${PARECER}, 0037).`).toMatch(
      /PORTAL_RETENCAO_ANOS[\s\S]*PORTAL_ACESSO_DIAS_APOS_FIM|PORTAL_ACESSO_DIAS_APOS_FIM[\s\S]*PORTAL_RETENCAO_ANOS/,
    )
    expect(fonte).toContain('{{ PORTAL_RETENCAO_ANOS }}')
    expect(fonte).toContain('{{ PORTAL_ACESSO_DIAS_APOS_FIM }}')
    expect(fonte, 'Prazo da Área do Cliente escrito à mão na política: use a constante.').not.toMatch(/\b5 anos\b|\b90 dias de acesso\b/)

    // E o cron, de fato, lê as duas pelo caminho que a política cita.
    const retencao = ler('layers/gestao/domain/retencao-portal.ts')
    expect(retencao).toContain('PORTAL_ACESSO_DIAS_APOS_FIM')
    expect(retencao).toContain('PORTAL_RETENCAO_ANOS')
  })

  test('a consulta cadastral (Rede Busca) está na política com o prazo que o expurgo aplica', () => {
    // A imobiliária manda o CPF/CNPJ de inquilino e fiador à Rede Busca e guarda o resultado (spec
    // 2026-12-17-consulta-rede-busca). Essa pessoa lê a política da Área do Cliente: ela precisa achar ali
    // quem recebe o documento e por quanto tempo o resultado fica. O prazo vem da constante que o cron
    // aplica (`aplicarRetencaoConsultas`), como em LEAD_RETENCAO_MESES — "6 meses" à mão diverge no dia
    // em que o prazo mudar.
    const fonte = semComentarios(ler(POLITICA))
    expect(fonte, 'Rede Busca fora de "Com quem compartilhamos".').toMatch(/<b>Rede Busca:<\/b>/)
    // As finalidades incluem venda: o comprador consultado também lê esta frase sobre ele.
    expect(fonte.match(/<b>Rede Busca:<\/b>[\s\S]*?<\/li>/)?.[0]).toMatch(/comprador/)
    expect(fonte).toContain('{{ CONSULTA_RETENCAO_MESES }}')
    expect(ler(POLITICA)).toMatch(/import \{[^}]*CONSULTA_RETENCAO_MESES[^}]*\} from '~~\/shared\/models\/consulta'/)
    expect(ler('server/utils/consulta-retencao.ts')).toContain('corteDeRetencaoDeConsultas')
  })

  test('a Área do Cliente não grava endereço de internet (IP) de quem baixa ou envia', () => {
    // A política diz, em "Registro dos seus acessos", que o IP não é guardado. A trilha do portal é
    // `gestao_eventos` (sem coluna de IP) e `recordDocumentAccess` (legado, com IP) não tem mais chamador.
    // Quem passar a gravar IP no portal muda a política e a tabela de 0037 no mesmo PR.
    const donos = [
      ...arquivos('server/api/portal'),
      ...arquivos('server/utils').filter((f) => /\/portal-[^/]*\.ts$/.test(f)),
      ...arquivos('server/repositories').filter((f) => /gestao-portal|portal-/.test(f)),
    ]
    expect(donos.length).toBeGreaterThan(3)
    const usos = donos.filter((f) => /clientIpFrom|requestIpHash|recordDocumentAccess/.test(semComentarios(ler(f))))
    expect(
      usos.filter((f) => f !== 'server/repositories/portal-document.repository.ts'),
      `Código da Área do Cliente passou a usar IP. Atualize "Na Área do Cliente > Que dados usamos" em ${POLITICA} ` +
        `e a tabela de docs/runbooks/0037-lgpd-area-do-cliente.md.`,
    ).toEqual([])
  })

  test('o que o cliente envia pela Área do Cliente está descrito na política', () => {
    // Os testes acima vigiam o visitante (formulário, cookie, terceiro). O cliente logado também ENVIA: o
    // comprovante com dado bancário, e a foto de dentro da casa na vistoria. Todo endpoint do portal que lê
    // corpo de requisição está aqui, ligado ao trecho da política que descreve aquele envio. Endpoint novo
    // que lê corpo cai no teste; e entrada nova cujo trecho a política não tem também cai, então acrescentar
    // a linha sem escrever a política não passa.
    // Alternativa descartada: vigiar os inserts das tabelas, como no visitante. O portal grava pelo domínio
    // do gestão (evento, mídia, cobrança), e o nome da coluna não diz se o dado veio do cliente.
    const ENVIOS: Record<string, string> = {
      // Só o id da cobrança, para baixar o boleto; o download entra no registro de acessos.
      'server/api/portal/locacoes/[id]/boleto.post.ts': 'Registro dos seus acessos:',
      'server/api/portal/locacoes/[id]/comprovante.post.ts': 'Comprovantes de pagamento que você envia:',
      'server/api/portal/locacoes/[id]/comprovante/confirmar.post.ts': 'Comprovantes de pagamento que você envia:',
      'server/api/portal/locacoes/[id]/comprovante/baixar.post.ts': 'Registro dos seus acessos:',
      'server/api/portal/locacoes/[id]/segunda-via.post.ts': 'Pedido de segunda via:',
      'server/api/portal/recuperar-senha.post.ts': 'quando você pede para redefinir a senha',
      // Texto da contestação por item e reserva das fotos dela (a foto sobe direto ao Storage pela URL
      // assinada, sem passar por aqui). O aceite não lê corpo: é o evento `aceita`, descrito no mesmo trecho.
      'server/api/portal/locacoes/[id]/vistorias/[vistoriaId]/contestar.post.ts': 'Se você contestar, guardamos o texto',
      'server/api/portal/locacoes/[id]/vistorias/[vistoriaId]/midias.post.ts': 'e as fotos que anexar',
      // O relato de problema (a goteira): o texto primeiro, depois a reserva de cada foto. A confirmação da
      // foto não lê corpo, como a da contestação.
      'server/api/portal/locacoes/[id]/ocorrencias.post.ts': 'Se você relatar um problema no imóvel, guardamos o texto',
      'server/api/portal/locacoes/[id]/ocorrencias/[ocorrenciaId]/midias.post.ts': 'e as fotos do problema',
    }
    const recebem = arquivos('server/api/portal')
      .filter((f) => /\b(readBody|readValidatedBody|readMultipartFormData|readRawBody)\s*[<(]/.test(semComentarios(ler(f))))
      .map((f) => relative(RAIZ, join(RAIZ, f)))
      .sort()
    expect(
      recebem,
      `Endpoint da Área do Cliente que recebe dado novo. Descreva o envio em "Na Área do Cliente > Que dados ` +
        `usamos" (${POLITICA}) e na tabela de docs/runbooks/0037-lgpd-area-do-cliente.md, e só então ` +
        `acrescente o arquivo aqui, com o trecho da política.`,
    ).toEqual(Object.keys(ENVIOS).sort())

    const politica = semComentarios(ler(POLITICA)).replace(/\s+/g, ' ')
    for (const [arquivo, trecho] of Object.entries(ENVIOS)) {
      expect(politica, `${arquivo} aponta para "${trecho}", que não está em ${POLITICA}.`).toContain(trecho)
    }
  })

  // A política promete apagar a vistoria em PORTAL_RETENCAO_ANOS (decisão da spec 2026-12-02-vistorias). O
  // comportamento é provado em portal-retencao.test.ts; este teste guarda a ligação entre a promessa e o código:
  // se alguém tirar a chamada do cron, ou uma das quatro tabelas da função que apaga, a política passa a mentir
  // e o teste diz qual frase rever. Conferir os nomes direto em portal-retencao.ts foi descartado: as tabelas
  // moram no repository, como todo acesso a dado (CLAUDE.md), e o teste viraria um convite a escrever SQL no cron.
  test('o expurgo da Área do Cliente apaga as vistorias que a política diz apagar', () => {
    expect(semComentarios(ler(POLITICA))).toMatch(/<b>Vistorias:<\/b>[\s\S]*?\{\{ PORTAL_RETENCAO_ANOS \}\}/)
    const cron = semComentarios(ler('server/utils/portal-retencao.ts'))
    expect(cron, 'O expurgo não chama apagarVistoriasDaLocacao: a política promete apagar as vistorias.').toMatch(/await apagarVistoriasDaLocacao\(/)
    expect(cron, 'O expurgo não remove os arquivos do bucket das vistorias.').toMatch(/storage\.from\(BUCKET_GESTAO_VISTORIAS\)\.remove\(/)
    const repo = semComentarios(ler('server/repositories/gestao-vistoria.repository.ts'))
    const corpo = repo.slice(repo.indexOf('export async function apagarVistoriasDaLocacao'))
    for (const tabela of ['gestao_vistorias', 'gestao_vistoria_midias', 'gestao_vistoria_eventos', 'gestao_vistoria_ocorrencias']) {
      expect(corpo.slice(0, corpo.indexOf('\n}\n') + 1), `O expurgo não apaga ${tabela}.`).toContain(`'${tabela}'`)
    }
  })

  // A política diz «o fiador não vê a vistoria», e o laudo nasce visível ao cliente: por meses a frase foi
  // falsa, porque o documento visível ia a todo papel. O comportamento é provado em portal-acoes.test.ts e
  // portal-gestao.test.ts; este teste guarda a ligação entre a frase e os dois caminhos que entregam o laudo
  // (lista e download). Se a regra mudar, ou um dos caminhos deixar de chamá-la, a mensagem diz qual frase rever.
  test('o fiador não recebe o laudo de vistoria, como a política diz', () => {
    const politica = semComentarios(ler(POLITICA)).replace(/\s+/g, ' ')
    expect(politica).toContain('e o fiador não vê a vistoria')
    expect(politica).toContain('A exceção é o laudo de vistoria, que não vai ao fiador.')
    expect(documentoServeAoPapel('vistoria', 'fiador'), `O laudo voltou a chegar ao fiador. Reveja "Na vistoria" em ${POLITICA}.`).toBe(false)
    const lista = semComentarios(ler('server/utils/portal-gestao.ts'))
    const corpoLista = lista.slice(lista.indexOf('export async function recortarLocacao'))
    expect(corpoLista.slice(0, corpoLista.indexOf('\n}\n')), 'A lista de documentos do portal não aplica documentoServeAoPapel.').toMatch(/documentoServeAoPapel\(d\.categoria, papel\)/)
    const download = semComentarios(ler('server/utils/portal-arquivos.ts'))
    const corpoDownload = download.slice(download.indexOf('export async function urlDoDocumento'))
    expect(corpoDownload.slice(0, corpoDownload.indexOf('\n}\n')), 'O download de documento do portal não aplica documentoServeAoPapel.').toMatch(/documentoServeAoPapel\(achado\.doc\.categoria, vinculo\.papel\)/)
  })

  test('nenhum campo novo gravado sobre o visitante', () => {
    const colunas = (arquivo: string, tabela: string) => {
      const src = semComentarios(ler(arquivo))
      // `\s*` entre o `from()` e o `insert()`: os dos classificados quebram a linha ali.
      const m = src.match(new RegExp(`from\\('${tabela}'\\)\\s*\\.insert\\(\\{([\\s\\S]*?)\\}\\)`))
      if (!m) throw new Error(`insert em ${tabela} não encontrado em ${arquivo}`)
      // `chave: valor` ou a forma abreviada `chave,` — as duas gravam coluna. O corpo pode estar numa linha só
      // (`{ a: x, b: y }`): por isso a chave é achada depois de `{`, `,` ou do início da linha.
      return [...`,${m[1]}`.matchAll(/(?:^|[,\n])\s*(\w+)\s*(?::|(?=[,}\n]|$))/g)].map((c) => c[1]!).sort()
    }

    expect(
      {
        leads: colunas('server/repositories/lead.repository.ts', 'leads'),
        whatsapp_clicks: colunas('server/repositories/whatsapp-click.repository.ts', 'whatsapp_clicks'),
        classificados_eventos: colunas('server/repositories/classificados-rastreio.repository.ts', 'classificados_eventos'),
        classificados_anunciantes: colunas('server/repositories/classificados.repository.ts', 'classificados_anunciantes'),
        classificados_denuncias: colunas('server/repositories/classificados.repository.ts', 'classificados_denuncias'),
        tentativas_cadastro: colunas('server/api/classificados/cadastro.post.ts', 'classificados_tentativas'),
        tentativas_denuncia: colunas('server/api/classificados/denuncias.post.ts', 'classificados_tentativas'),
        tentativas_recuperacao: colunas('server/api/classificados/recuperar-senha.post.ts', 'classificados_tentativas'),
      },
      `Campo novo coletado do visitante. Atualize "Neste site" em ${POLITICA} e a tabela ` +
        `"O que o site público trata" em ${PARECER}.`,
    ).toEqual({
      // "Quando você pede contato" + "Proteção contra abuso" na política.
      leads: ['ip_hash', 'lead_type', 'message', 'name', 'phone', 'property_id', 'source', 'tenant_id'].sort(),
      // "Quando você clica para conversar pelo WhatsApp" na política.
      whatsapp_clicks: ['broker_id', 'destination', 'ip_hash', 'origin', 'property_id', 'tenant_id'].sort(),
      // Rastreamento próprio dos classificados (0082): visitante e chave_ip são hashes com sal do dia, sem IP.
      // "Como contamos as visitas, sem cookie" na política (bloco dos classificados).
      classificados_eventos: ['caminho', 'chave_ip', 'dia', 'filtros', 'origem', 'property_id', 'referencia', 'resultados', 'tenant_id', 'tipo', 'visitante'].sort(),
      // "Quando você anuncia um imóvel" e "Conta criada em seu nome": o único lugar do código que grava o anunciante.
      classificados_anunciantes: ['consentimento_verbal_em', 'criado_por', 'email', 'nome', 'tenant_id', 'termos_aceitos_em', 'user_id', 'whatsapp'].sort(),
      // "Quando você denuncia um anúncio": SEM coluna de quem denuncia, de propósito (0081). Coluna nova aqui que
      // identifique o denunciante (IP, visitante, contato) falsifica a frase "não guardamos dado de quem denuncia".
      classificados_denuncias: ['motivo', 'property_id', 'tenant_id', 'texto'].sort(),
      // "Proteção contra abuso": só o hash do IP e a ação; o cron diário apaga os de mais de 24 h (até 48 h no total).
      tentativas_cadastro: ['acao', 'ip_hash', 'tenant_id'].sort(),
      tentativas_denuncia: ['acao', 'ip_hash', 'tenant_id'].sort(),
      tentativas_recuperacao: ['acao', 'ip_hash', 'tenant_id'].sort(),
    })
  })
})

/**
 * Site de classificados (tenant com `classificados` ligado). A política tem blocos `<template
 * v-if="tenant?.classificados">`: só ali o texto dos classificados aparece, e para as outras imobiliárias a página é a
 * de antes. Estes testes ligam cada ponto de entrada de dado do recurso a um trecho desses blocos.
 *
 * Por que três mapas (corpo, IP, e-mail) e não só o do corpo, como no portal: o dado do visitante dos classificados
 * não entra só por formulário. O IP vira hash dentro do `eventos` e do redirect do WhatsApp, e o e-mail sai do cron e
 * da moderação sem nenhum endpoint recebendo corpo. Cada mapa é fechado: arquivo novo cai no teste, e entrar na lista
 * sem o trecho na política também cai.
 */
describe('privacidade: site de classificados', () => {
  const blocos = (src: string) => [...src.matchAll(/<template v-if="tenant\?\.classificados">([\s\S]*?)<\/template>/g)].map((m) => m[1]!)
  const fonte = semComentarios(ler(POLITICA))
  const dosClassificados = blocos(fonte).join('\n').replace(/\s+/g, ' ')
  const dosOutros = fonte.replace(/<template v-if="tenant\?\.classificados">[\s\S]*?<\/template>/g, '').replace(/\s+/g, ' ')

  const ESCOPOS = ['server/api/classificados', 'server/api/gestao/classificados']
  const doRecurso = (padrao: RegExp, extra: string[] = []) =>
    [...ESCOPOS.flatMap((d) => arquivos(d)), ...extra]
      .filter((f) => padrao.test(semComentarios(ler(f))))
      .map((f) => relative(RAIZ, join(RAIZ, f)))
      .sort()
  const utilsDoRecurso = arquivos('server/utils').filter((f) => /\/classificados-[^/]*\.ts$/.test(f))

  const ANUNCIAR = 'Quando você anuncia um imóvel'
  const EM_NOME = 'Conta criada em seu nome'
  const MODERACAO = 'Quem confere os anúncios'
  const DENUNCIA = 'Quando você denuncia um anúncio'
  const VISITAS = 'Como contamos as visitas, sem cookie'
  const ABUSO = 'tentativas de cadastro, de denúncia e de recuperação de senha'
  const EMAILS = 'confirmação de cadastro'

  function confere(mapa: Record<string, string>, achados: string[], mensagem: string) {
    expect(achados, mensagem).toEqual(Object.keys(mapa).sort())
    for (const [arquivo, trecho] of Object.entries(mapa)) {
      expect(dosClassificados, `${arquivo} aponta para "${trecho}", que não está nos blocos dos classificados de ${POLITICA}.`).toContain(trecho)
    }
  }

  test('todo endpoint dos classificados que lê corpo está descrito na política', () => {
    confere(
      {
        'server/api/classificados/anuncios.post.ts': ANUNCIAR,
        'server/api/classificados/anuncios/[id].put.ts': ANUNCIAR,
        'server/api/classificados/anuncios/[id]/acao.post.ts': ANUNCIAR,
        'server/api/classificados/anuncios/[id]/fotos.post.ts': ANUNCIAR,
        'server/api/classificados/cadastro.post.ts': ANUNCIAR,
        'server/api/classificados/conta/assumir.post.ts': EM_NOME,
        'server/api/classificados/denuncias.post.ts': DENUNCIA,
        'server/api/classificados/eventos.post.ts': VISITAS,
        'server/api/classificados/recuperar-senha.post.ts': 'recuperação de senha',
        // Painel da equipe (atrás do login do /gestao): cadastro em nome do dono e moderação.
        // Conferir e aprovar só recebem a assinatura do conteúdo que a fila mostrou (um hash), nenhum dado de pessoa.
        'server/api/gestao/classificados/[id]/aprovar.post.ts': MODERACAO,
        'server/api/gestao/classificados/[id]/conferir-numero.post.ts': MODERACAO,
        'server/api/gestao/classificados/[id]/recusar.post.ts': MODERACAO,
        'server/api/gestao/classificados/anunciantes.post.ts': EM_NOME,
        'server/api/gestao/classificados/anunciantes/[id]/anuncios.post.ts': EM_NOME,
        'server/api/gestao/classificados/anunciantes/[id]/anuncios/[propertyId].put.ts': EM_NOME,
        'server/api/gestao/classificados/anunciantes/[id]/anuncios/[propertyId]/fotos.post.ts': EM_NOME,
        'server/api/gestao/classificados/denuncias/[id]/resolver.post.ts': MODERACAO,
      },
      doRecurso(/\b(readBody|readValidatedBody|readMultipartFormData|readRawBody)\s*[<(]/),
      `Endpoint dos classificados que recebe dado novo. Descreva o envio em ${POLITICA} (bloco dos classificados de "Neste site") ` +
        `e na tabela de ${PARECER}, e só então acrescente o arquivo aqui, com o trecho.`,
    )
  })

  test('todo código dos classificados que deriva dado do IP está descrito na política', () => {
    confere(
      {
        'server/api/classificados/cadastro.post.ts': ABUSO,
        'server/api/classificados/denuncias.post.ts': ABUSO,
        'server/api/classificados/recuperar-senha.post.ts': ABUSO,
        'server/api/classificados/eventos.post.ts': VISITAS,
        'server/api/classificados/contato/[codigo].get.ts': VISITAS,
        'server/utils/classificados-visitante.ts': VISITAS,
      },
      doRecurso(/\b(requestIpHash|visitanteDoDia|clientIpFrom|rateLimitIpKey)\b/, utilsDoRecurso),
      `Dado derivado do IP em código novo dos classificados. A política (${POLITICA}, "Como contamos as visitas, sem cookie" e ` +
        `"Proteção contra abuso") diz o que é guardado, por quanto tempo e que o IP em si não é. Atualize-a e a tabela de ${PARECER}.`,
    )
  })

  test('todo e-mail que o site de classificados envia está descrito na política', () => {
    confere(
      {
        'server/api/classificados/cadastro.post.ts': EMAILS,
        'server/api/classificados/denuncias.post.ts': EMAILS,
        'server/api/classificados/recuperar-senha.post.ts': EMAILS,
        'server/utils/classificados-anuncios.ts': EMAILS,
        'server/utils/classificados-aviso.ts': EMAILS,
        'server/utils/classificados-ciclo.ts': EMAILS,
        'server/utils/classificados-moderacao.ts': EMAILS,
      },
      doRecurso(/\b(enviarEmail|avisarModeracao)\b/, utilsDoRecurso),
      `E-mail novo saindo dos classificados. Atualize "Com quem compartilhamos" (Resend) em ${POLITICA}: ela lista cada e-mail.`,
    )
  })

  test('cada modelo de e-mail dos classificados tem a sua frase na política', () => {
    // Por modelo, e não por arquivo: o mapa por arquivo deixava um modelo novo dentro de um arquivo já listado passar
    // calado (o cadastro manda três e-mails, dois deles ao endereço digitado num formulário público, que pode não ser
    // de quem digitou, e a política listava um). Fechado: modelo novo cai aqui.
    const exportados = new Set([...ler('server/utils/email-templates.ts').matchAll(/export function (email\w+)/g)].map((m) => m[1]!))
    const chamados = new Set<string>()
    for (const f of [...ESCOPOS.flatMap((d) => arquivos(d)), ...utilsDoRecurso]) {
      for (const m of semComentarios(ler(f)).matchAll(/\b(email[A-Z]\w*)\b/g)) if (exportados.has(m[1]!)) chamados.add(m[1]!)
    }
    const FRASES: Record<string, string> = {
      emailConfirmarCadastroAnunciante: 'confirmação de cadastro',
      emailContaJaExiste: 'aviso de que já existe conta',
      emailConcluirCadastroAnunciante: 'pedido para concluir o cadastro',
      emailSenhaFraca: 'aviso de senha fraca',
      emailRecuperacaoSenhaAnunciante: 'recuperação de senha',
      emailAssumirConta: 'convite para assumir a conta',
      emailAnuncioAprovado: 'aviso de anúncio aprovado',
      emailAnuncioRecusado: 'o de anúncio recusado',
      emailAnuncioSaiuDoAr: 'saiu do ar depois de',
      emailAnuncioApagado: 'o de anúncio apagado',
      emailNovoNaFila: 'avisos de anúncio, edição ou denúncia na fila',
    }
    expect(
      [...chamados].sort(),
      `Modelo de e-mail novo nos classificados. Acrescente uma frase em "Com quem compartilhamos" (Resend) de ${POLITICA} e ` +
        `só então a entrada aqui.`,
    ).toEqual(Object.keys(FRASES).sort())
    for (const [modelo, frase] of Object.entries(FRASES)) {
      expect(dosClassificados, `${modelo} aponta para "${frase}", que não está nos blocos dos classificados de ${POLITICA}.`).toContain(frase)
    }
    expect(dosClassificados, 'Dois dos e-mails vão ao endereço digitado num formulário público: a política deve avisar que pode não ser de quem digitou.').toContain('pode não ser de quem o digitou')
  })

  test('para as outras imobiliárias a política não ganha texto, e a medição da Vercel só some nos classificados', () => {
    for (const trecho of [ANUNCIAR, EM_NOME, MODERACAO, DENUNCIA, VISITAS, ABUSO, EMAILS]) {
      expect(dosOutros, `"${trecho}" está fora do bloco dos classificados: vazaria para as outras imobiliárias.`).not.toContain(trecho)
    }
    // A Vercel não mede o tenant dos classificados (plugin `observabilidade.client.ts`); dizer que mede seria falso.
    expect(fonte).toMatch(/<p v-if="!tenant\?\.classificados">\s*Medimos quantas pessoas/)
    expect(fonte).toMatch(/<li v-if="!tenant\?\.classificados">\s*<b>Vercel:<\/b>/)
    expect(fonte).toMatch(/<li v-if="tenant\?\.classificados">\s*<b>Vercel:<\/b>[^<]*hospedagem do site, no Brasil\./)
    // E o plugin realmente sai antes de injetar, no tenant dos classificados.
    const plugin = semComentarios(ler('app/plugins/observabilidade.client.ts'))
    expect(plugin.indexOf('useTenant().value?.classificados')).toBeGreaterThan(-1)
    expect(plugin.indexOf('useTenant().value?.classificados')).toBeLessThan(plugin.indexOf('injectAnalytics('))
  })

  test('os prazos que a política mostra são as constantes que o cron aplica', () => {
    expect(ler(POLITICA)).toMatch(/import \{[^}]*RETENCAO_EVENTOS_DIAS[^}]*\} from '~~\/shared\/models\/classificados'/)
    for (const expr of ['{{ DIAS_NO_AR }}', '{{ DIAS_NO_AR + DIAS_FORA_DO_AR }}', '{{ RETENCAO_EVENTOS_DIAS }}']) {
      expect(dosClassificados, `A política dos classificados deve usar ${expr}, não o número escrito à mão.`).toContain(expr)
    }
    expect(dosClassificados, 'Prazo dos classificados escrito à mão: use a constante.').not.toMatch(/\b(30|60|180) dias\b/)
    const ciclo = semComentarios(ler('server/utils/classificados-ciclo.ts'))
    // O que a política promete apagar: eventos em cerca de 180 dias, sal no dia seguinte, tentativas em até 48 h (o cron diário apaga as de mais de 24 h).
    expect(ciclo).toMatch(/apagarEventosAntes\([\s\S]{0,120}RETENCAO_EVENTOS_DIAS/)
    expect(ciclo).toMatch(/apagarSalAntes\(db, diaBrasilia\(agora\)\)/)
    expect(ciclo).toMatch(/apagarTentativasAntes\(db, tenant\.id, new Date\(agora\.getTime\(\) - DIA_MS\)/)
    expect(ciclo).toMatch(/registrarEncerrado\(/)
  })

  test('a sessão do anunciante fica no localStorage e nada nos classificados grava cookie', () => {
    const auth = semComentarios(ler('app/composables/useAnuncianteAuth.ts'))
    expect(auth).toContain("storageKey: 'imob-anunciante-auth'")
    expect(dosClassificados, `A política dos classificados deve dizer que a sessão fica no localStorage.`).toContain('localStorage')
  })

  test('os termos pedem revisão jurídica, só existem com o recurso e são linkados do rodapé', () => {
    const termos = ler('app/pages/termos.vue')
    expect(termos, 'O aviso de revisão jurídica sumiu do topo dos termos.').toMatch(/^<script setup lang="ts">[\s\S]{0,400}pede revisão jurídica antes de ligar o recurso em produção/)
    expect(semComentarios(termos)).toMatch(/!tenant\.value\?\.classificados[\s\S]{0,80}statusCode: 404/)
    expect(semComentarios(termos)).toMatch(/\{\{ LIMITE_ANUNCIOS \}\}[\s\S]*\{\{ DIAS_NO_AR \}\}/)
    expect(semComentarios(ler('app/components/layout-portal/Footer.vue'))).toMatch(/<li v-if="tenant\?\.classificados"><NuxtLink to="\/termos">/)
  })
})
