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
      const m = src.match(new RegExp(`from\\('${tabela}'\\)\\.insert\\(\\{([\\s\\S]*?)\\}\\)`))
      if (!m) throw new Error(`insert em ${tabela} não encontrado em ${arquivo}`)
      // `chave: valor` ou a forma abreviada `chave,` — as duas gravam coluna.
      return [...m[1]!.matchAll(/^\s*(\w+)\s*(?::|,|$)/gm)].map((c) => c[1]!).sort()
    }

    expect(
      {
        leads: colunas('server/repositories/lead.repository.ts', 'leads'),
        whatsapp_clicks: colunas('server/repositories/whatsapp-click.repository.ts', 'whatsapp_clicks'),
      },
      `Campo novo coletado do visitante. Atualize "Neste site" em ${POLITICA} e a tabela ` +
        `"O que o site público trata" em ${PARECER}.`,
    ).toEqual({
      // "Quando você pede contato" + "Proteção contra abuso" na política.
      leads: ['ip_hash', 'lead_type', 'message', 'name', 'phone', 'property_id', 'source', 'tenant_id'].sort(),
      // "Quando você clica para conversar pelo WhatsApp" na política.
      whatsapp_clicks: ['broker_id', 'destination', 'ip_hash', 'origin', 'property_id', 'tenant_id'].sort(),
    })
  })
})
