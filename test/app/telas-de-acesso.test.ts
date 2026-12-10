import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { stripComments } from '../helpers/strip-comments'

/**
 * Travas das telas de acesso (entrar, recuperar e definir senha, do painel e da
 * Área do Cliente) e do interior do portal.
 *
 * Teste de FONTE, como `telas-de-definir-senha.test.ts`: o repositório não tem
 * teste de componente (ver vitest.config.ts), e tudo o que isto cobre falha em
 * silêncio — a tela renderiza perfeitamente e o problema só aparece do lado do
 * atacante ou do navegador.
 */

const raiz = process.cwd()
const ler = (...p: string[]) => readFileSync(join(raiz, ...p), 'utf8')

const TELAS = [
  ['app', 'pages', 'admin', 'login.vue'],
  ['app', 'pages', 'admin', 'recuperar-senha.vue'],
  ['app', 'pages', 'admin', 'definir-senha.vue'],
  ['app', 'pages', 'area-cliente', 'login.vue'],
  ['app', 'pages', 'area-cliente', 'recuperar-senha.vue'],
  ['app', 'pages', 'area-cliente', 'definir-senha.vue'],
] as const

/** Só o `<template>` — é onde mora o markup que o navegador interpreta. */
function template(fonte: string): string {
  const i = fonte.indexOf('<template>')
  const f = fonte.lastIndexOf('</template>')
  return i >= 0 && f > i ? fonte.slice(i, f) : ''
}

function arquivos(dir: string, ext = /\.vue$/): string[] {
  const out: string[] = []
  for (const nome of readdirSync(dir)) {
    const c = join(dir, nome)
    if (statSync(c).isDirectory()) out.push(...arquivos(c, ext))
    else if (ext.test(nome)) out.push(c)
  }
  return out
}

describe('campo de senha', () => {
  test('toda tela de acesso usa o AuthPasswordField, nunca um input de senha próprio', () => {
    // O campo único é o que volta a senha para `type="password"` no envio (ver
    // o comentário no componente). Uma tela com `<input type="password">` à mão
    // e um olho próprio perderia isso sem nenhum sintoma na tela: o
    // gerenciador de senhas só deixaria de oferecer salvar.
    for (const tela of TELAS) {
      const t = template(ler(...tela))
      expect(t, `${tela.join('/')} voltou a ter input de senha próprio`).not.toMatch(/type="password"/)
      if (/senha|password/i.test(t) && !tela.includes('recuperar-senha.vue')) {
        expect(t, `${tela.join('/')} não usa o campo único`).toContain('<AuthPasswordField')
      }
    }
  })

  test('o campo esconde a senha no envio do formulário', () => {
    const c = stripComments(ler('app', 'components', 'AuthPasswordField.vue'))
    expect(c).toMatch(/addEventListener\('submit'/)
    expect(c).toMatch(/removeEventListener\('submit'/)
  })

  test('o e-mail se apresenta como usuário ao gerenciador de senhas', () => {
    // `autocomplete="username"` é o par que os gerenciadores procuram junto do
    // `current-password`; com `email`, alguns não associam os dois campos.
    for (const tela of TELAS.filter((t) => t.at(-1) !== 'definir-senha.vue')) {
      expect(template(ler(...tela)), tela.join('/')).toContain('autocomplete="username"')
    }
  })
})

describe('token do convite não sai pelo Referer', () => {
  test('as duas telas de definir senha pedem no-referrer', () => {
    // O `?token_hash=` fica na URL até o clique em "Continuar", e a moldura
    // tem link externo (crédito no rodapé). OWASP: tela de redefinição com
    // `no-referrer`. O cabeçalho global cobre hoje; isto não depende dele.
    for (const tela of TELAS.filter((t) => t.at(-1) === 'definir-senha.vue')) {
      expect(ler(...tela), tela.join('/')).toMatch(/name: ['"]referrer['"], content: ['"]no-referrer['"]/)
    }
  })

  test('link externo das telas de acesso e do portal não manda Referer', () => {
    const alvos = [
      join(raiz, 'app', 'components', 'AuthShell.vue'),
      join(raiz, 'app', 'layouts', 'portal.vue'),
      ...arquivos(join(raiz, 'app', 'components', 'portal')),
    ]
    for (const f of alvos) {
      for (const m of template(readFileSync(f, 'utf8')).matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
        expect(m[0], relative(raiz, f)).toMatch(/rel="noopener noreferrer"/)
      }
    }
  })
})

describe('todo target="_blank" do app tem noopener', () => {
  test('sem noopener, a página aberta ganha `window.opener`', () => {
    // E pode trocar a aba de origem (a do painel, logada) por uma página de
    // login falsa — o "tabnabbing". Navegadores novos já tratam _blank como
    // noopener, mas o painel é instalado como app e roda em WebView também.
    const violacoes: string[] = []
    for (const f of arquivos(join(raiz, 'app'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
        if (!/noopener/.test(m[0])) violacoes.push(`${relative(raiz, f)}: ${m[0].replace(/\s+/g, ' ').slice(0, 100)}`)
      }
    }
    expect(violacoes).toEqual([])
  })
})

describe('páginas de mock', () => {
  test('toda página em app/pages/mock morre fora do dev', () => {
    // Mock tem dado inventado (contrato, boleto, Pix) com cara de real. Em
    // produção, `/mock/area-cliente` seria uma página pública que parece a
    // área do cliente de verdade de qualquer tenant — material pronto para
    // golpe. O 404 tem de estar no topo de CADA arquivo.
    const dir = join(raiz, 'app', 'pages', 'mock')
    for (const f of arquivos(dir)) {
      expect(readFileSync(f, 'utf8'), relative(raiz, f)).toMatch(
        /if \(!import\.meta\.dev\) throw createError\(\{ statusCode: 404/,
      )
    }
  })
})

describe('recurso atrás de flag', () => {
  test('o login do painel só anuncia a Área do Cliente onde ela está ligada', () => {
    // A Área do Cliente é recurso por imobiliária (`tenant_features.portal`).
    // O login do painel é visto por TODA imobiliária em produção; o link sem
    // a condição anunciava o recurso a quem não o tem.
    const t = template(ler('app', 'pages', 'admin', 'login.vue'))
    const i = t.indexOf('area-cliente/login')
    expect(i, 'o link sumiu — atualize este teste').toBeGreaterThan(-1)
    expect(t.slice(0, i)).toMatch(/v-if="tenant\?\.portalEnabled"[\s\S]*$/)
  })
})

describe('Área do Cliente: entrar', () => {
  const login = ler('app', 'pages', 'area-cliente', 'login.vue')
  const tpl = template(login)

  test('toda entrada cumpre a volta que o aviso promete, inclusive a da demonstração', () => {
    // O aviso diz «você volta para Financeiro»; uma entrada que fosse direto à Início desmentiria a frase.
    const codigo = stripComments(login)
    expect(codigo.match(/navigateTo\('\/area-cliente'\)/g)).toBeNull()
    expect(codigo.match(/navigateTo\(destinoDepoisDoLogin\(route\.query\.volta\)\)/g)?.length).toBeGreaterThanOrEqual(3)
    // Aviso e rótulo leem a rota a cada mudança: calculados uma vez, uma troca de query na mesma tela os deixaria velhos.
    expect(codigo).toMatch(/const aviso = computed\(/)
    expect(codigo).toMatch(/const rotuloVolta = computed\(/)
  })

  test('a barra do pé, o aviso de sessão e o rótulo da volta existem', () => {
    expect(tpl).toContain('<PortalAuthBarra rotulo="Entrar"')
    expect(tpl).toContain('type="submit"')
    expect(tpl).toContain('role="status"')
    expect(login).toContain('rotuloDaVolta(')
  })

  test('os textos antigos saíram', () => {
    expect(tpl).not.toContain('Bem-vindo de volta')
    expect(tpl).not.toContain('Acesse sua conta')
  })

  test('a senha usa o campo com o botão em texto', () => {
    expect(tpl).toMatch(/<AuthPasswordField[^>]*\btextual\b/)
  })

  test('só há um botão «Entrar» fora do bloco da demonstração', () => {
    // O e2e acha o botão por nome acessível, por substring e em modo estrito:
    // um segundo «Entrar» fora da demo quebraria o login de todos os testes.
    const semDemo = tpl.replace(/<div v-if="emDemo"[\s\S]*?<\/div>/, '')
    const botoes = [...semDemo.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)]
      .filter(m => /Entrar/.test(m[1]!))
    expect(botoes).toHaveLength(1)
  })

  test('o painel não muda: sem textual nem a barra do pé', () => {
    for (const f of ['login.vue', 'definir-senha.vue']) {
      const fonte = ler('app', 'pages', 'admin', f)
      expect(fonte, f).not.toMatch(/\btextual\b/)
      expect(fonte, f).not.toContain('PortalAuthBarra')
    }
  })

  test('todo seletor do rótulo da marca no AuthShell está sob .pa-gestao, salvo o que o esconde', () => {
    const css = ler('app', 'components', 'AuthShell.vue').split('<style>')[1]!.replace(/\/\*[\s\S]*?\*\//g, '')
    const seletores = [...css.matchAll(/([^{}]+)\{/g)].map(m => m[1]!.trim()).filter(s => s.includes('pa-tenant-marca'))
    expect(seletores.length).toBeGreaterThan(0)
    const semGestao = seletores.filter(s => !s.includes('.pa-gestao'))
    expect(semGestao).toEqual(['.pa-tenant-marca'])
  })

  test('a barra do pé é uma região e só usa max-width no @media', () => {
    const b = ler('app', 'components', 'PortalAuthBarra.vue')
    expect(b).toContain('role="region"')
    expect(b).toContain('max-width: 767px')
    expect(b).not.toMatch(/@media[^{]*min-width/)
  })
})

describe('Área do Cliente: recuperar senha', () => {
  const fonte = ler('app', 'pages', 'area-cliente', 'recuperar-senha.vue')
  const tpl = template(fonte)

  test('pedido e resposta têm a barra do pé, e a espera tem relógio que se limpa', () => {
    expect(tpl).toContain('<PortalAuthBarra rotulo="Recuperar senha"')
    expect(tpl).toContain('<PortalAuthBarra rotulo="Confira seu e-mail"')
    expect(fonte).toContain('relogioDaEspera(')
    expect(tpl).toContain('aria-disabled')
    expect(fonte).toContain('clearInterval')
    expect(fonte).toContain('onBeforeUnmount')
  })

  test('o relógio vive só na memória', () => {
    // Guardar o instante do último pedido no navegador criaria um rastro de
    // quem pediu recuperação, e o servidor já impõe o intervalo de verdade.
    const codigo = stripComments(fonte)
    expect(codigo).not.toContain('localStorage')
    expect(codigo).not.toContain('sessionStorage')
  })

  test('«Pedir outro link» não usa a classe amarela do «Enviar link»', () => {
    const botao = (rotulo: string) =>
      [...tpl.matchAll(/<(button|NuxtLink)\b([^>]*)>([^<]*)/g)].find(m => m[3]!.includes(rotulo))
    const enviar = botao('Enviar link') ?? /<button\b([^>]*)>[\s\S]*?Enviar link/.exec(tpl)
    expect(enviar, 'não achei «Enviar link»').toBeTruthy()
    const amarela = /class="([^"]*)"/.exec(enviar![0])![1]!.split(/\s+/)[0]!
    expect(amarela).toBe('pa-btn')
    for (const rotulo of ['Pedir outro link', 'Voltar para o login']) {
      const el = [...tpl.matchAll(/<(?:button|NuxtLink)\b[^>]*>[\s\S]*?<\/(?:button|NuxtLink)>/g)]
        .map(m => m[0])
        .filter(s => s.includes(rotulo) && /<(?:button|NuxtLink)\b[^>]*aria-disabled|class="pa-btn-contorno/.test(s))
      expect(el.length, rotulo).toBeGreaterThan(0)
      for (const s of el) expect(s.match(/class="([^"]*)"/)![1]!.split(/\s+/), rotulo).not.toContain(amarela)
    }
  })
})

describe('Área do Cliente: recuperar senha, validação e falha de rede', () => {
  const fonte = ler('app', 'pages', 'area-cliente', 'recuperar-senha.vue')
  const codigo = stripComments(fonte)
  const tpl = template(fonte)

  test('e-mail vazio ou sem formato não chama o servidor nem inicia o relógio', () => {
    // Sem isto a tela dizia «Confira seu e-mail» com «E-mail digitado:» em branco, para um pedido que o servidor ignora em silêncio.
    const enviar = codigo.slice(codigo.indexOf('async function enviar()'), codigo.indexOf('async function pedirOutro'))
    expect(enviar).toMatch(/FORMATO_EMAIL\.test\(/)
    expect(enviar.indexOf('FORMATO_EMAIL')).toBeLessThan(enviar.indexOf('pedirLink()'))
    expect(tpl).toContain(":aria-invalid=\"erroDoCampo ? 'true' : undefined\"")
    expect(tpl).toContain('role="alert"')
    const falha = codigo.slice(codigo.indexOf('async function falhouEnvio'), codigo.indexOf('async function enviar()'))
    expect(falha).toContain("getElementById('email')?.focus()")
  })

  test('falha de rede não marca o e-mail como inválido', () => {
    // O endereço está certo; com aria-invalid o leitor de tela diria «inválido» e a pessoa redigitaria à toa.
    expect(codigo).toContain('falhouEnvio(MSG_FALHA_REDE, false)')
    expect(codigo).not.toMatch(/:aria-invalid="error\b/)
  })

  test('a tela e o endpoint usam a mesma regra de formato do e-mail', () => {
    // Duas cópias da regex divergiriam: o que só o servidor recusasse ganharia «Confira seu e-mail» sem e-mail nenhum.
    const endpoint = stripComments(ler('server', 'api', 'portal', 'recuperar-senha.post.ts'))
    for (const f of [codigo, endpoint]) {
      expect(f).toMatch(/import \{[^}]*FORMATO_EMAIL[^}]*\} from '~~\/shared\/utils\/portal-entrada'/)
      expect(f).not.toContain('[^@\\s]')
    }
  })

  test('falha de rede mostra erro e não inicia o relógio', () => {
    const pedir = codigo.slice(codigo.indexOf('async function pedirLink'), codigo.indexOf('async function falhouEnvio'))
    const catchBloco = pedir.slice(pedir.indexOf('catch'), pedir.indexOf('iniciarRelogio()'))
    expect(catchBloco).toContain('return false')
    expect(codigo).toContain('Não foi possível enviar agora. Tente de novo.')
  })

  test('enviar zera o aviso de reenvio de uma rodada anterior', () => {
    const enviar = codigo.slice(codigo.indexOf('async function enviar()'), codigo.indexOf('async function pedirOutro'))
    expect(enviar).toContain("avisoReenvio.value = ''")
  })

  test('«Voltar para o login» do pedido tem alvo de 44px', () => {
    expect(fonte.split('<style>')[1]).toMatch(/\.pa-voltar \.pa-link \{[^}]*min-height: 44px/)
  })
})

describe('AuthPasswordField: padding do modo textual', () => {
  test('a regra textual tem especificidade maior que .pa-inp.com-olho do AuthShell', () => {
    // Empate (0,2,0) deixava a ordem dos chunks no build decidir se o rótulo «Mostrar» cobria o texto digitado.
    expect(ler('app', 'components', 'AuthPasswordField.vue')).toMatch(/\.pa-inp\.com-olho\.com-olho-texto \{[^}]*padding-right: 84px/)
  })
})

describe('PortalAuthBarra: rótulo que quebra de linha', () => {
  test('o botão principal da barra cresce e centraliza, só sob .pa-gestao', () => {
    // `.pa-btn` do AuthShell tem height: 50px e o /admin o usa: com fonte ampliada o rótulo de duas linhas encostava
    // nas bordas. A correção fica sob `.pa-gestao .pa-barra`, para o painel não mudar.
    const css = ler('app', 'components', 'PortalAuthBarra.vue').split('@media (max-width: 767px)')[1]!
    expect(css).toMatch(/\.pa-gestao \.pa-barra \.pa-btn \{[^}]*height: auto;[^}]*min-height: 48px;[^}]*padding-block: 10px;[^}]*text-align: center/)
    expect(css).toMatch(/\.pa-gestao \.pa-barra \.pa-btn-contorno \{[^}]*padding-block: 10px;[^}]*text-align: center/)
  })
})

describe('Área do Cliente: definir senha', () => {
  const fonte = ler('app', 'pages', 'area-cliente', 'definir-senha.vue')
  const tpl = template(fonte)

  test('usa a lista do portal, a regra única da senha e o e-mail da sessão', () => {
    for (const trecho of [
      'RECURSOS_DO_PORTAL', 'readonly', 'autocomplete="username"', 'aria-invalid',
      'senhaTemOTamanho(', 'validarNovaSenha(', 'getUser(',
    ]) expect(fonte, trecho).toContain(trecho)
  })

  test('cada estado tem a barra do pé com o próprio rótulo', () => {
    for (const r of ['Confirmar o convite', 'Criar senha', 'Link usado ou vencido']) {
      expect(tpl, r).toContain(`<PortalAuthBarra rotulo="${r}"`)
    }
  })

  test('o link vencido explica e leva a pedir outro ou entrar', () => {
    expect(tpl).toContain('Este link não vale mais')
    expect(fonte).toContain(
      'Se você já criou sua senha, é só entrar. Se não lembra ou ainda não criou, peça um link novo: ele chega no seu e-mail em instantes.',
    )
    expect(fonte).not.toContain('Ir para o login')
  })

  test('o primeiro h1 nomeia a Área do Cliente e o contorno vive no componente da barra', () => {
    expect(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(tpl)![1]!.trim()).toBe('Seu acesso à Área do Cliente')
    expect(ler('app', 'components', 'PortalAuthBarra.vue')).toContain('.pa-btn-contorno')
    expect(ler('app', 'pages', 'area-cliente', 'recuperar-senha.vue').split('<style>')[1]).not.toContain('.pa-btn-contorno')
  })

  test('não usa a classe pa-recursos', () => {
    // `.pa-recursos` é global e do painel escuro do AuthShell (grade com ícone e
    // texto branco): na página branca os títulos somem e a lista vira escada.
    expect(fonte).not.toContain('pa-recursos')
  })

  test('a barra empilha com espaço em qualquer largura', () => {
    const css = ler('app', 'components', 'PortalAuthBarra.vue').split('<style>')[1]!
    expect(css.split('@media')[0]).toMatch(/\.pa-barra \{[^}]*flex-direction: column;[^}]*gap: 8px/)
  })

  test('o campo de senha repassa aria-invalid e aria-describedby ao input', () => {
    expect(ler('app', 'components', 'AuthPasswordField.vue')).toContain('v-bind="$attrs"')
  })
})
