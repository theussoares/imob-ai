import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { stripComments } from '../helpers/strip-comments'

/**
 * Travas de fonte dos estados da Área do Cliente (rede, sessão, recarga). Sem teste de componente no
 * repositório (ver vitest.config.ts), e o que falha aqui falha em silêncio: a tela renderiza, só não avisa
 * ou avisa dobrado.
 */

const raiz = process.cwd()
const ler = (...p: string[]) => readFileSync(join(raiz, ...p), 'utf8')

function arquivos(dir: string, ok: (c: string) => boolean): string[] {
  const out: string[] = []
  for (const nome of readdirSync(dir)) {
    const c = join(dir, nome)
    if (statSync(c).isDirectory()) out.push(...arquivos(c, ok))
    else if (ok(c)) out.push(c)
  }
  return out
}

const layout = ler('app', 'layouts', 'portal.vue')
const semComentario = stripComments(layout.replace(/<!--[\s\S]*?-->/g, ''))

describe('layout do portal: faixas e pé', () => {
  test('as faixas seguem faixaDoPortal', () => {
    expect(layout).toMatch(/import \{[^}]*faixaDoPortal[^}]*\} from '~~\/shared\/utils\/portal-estados'/)
    expect(semComentario).toMatch(/faixa === 'sem-conexao'/)
    expect(semComentario).toMatch(/v-else-if="faixa === 'sessao'"/)
    expect(semComentario).toMatch(/v-else-if="faixa === 'recarga'"/)
  })

  test('o «Sem conexão» é anunciado por uma região viva sempre no DOM, e a faixa visível não tem botão', () => {
    // `v-if` com `role="status"` inserido já com texto não é anunciado de forma confiável: a região fica fixa e o texto muda.
    expect(semComentario).toMatch(/<div class="portal-sr" role="status">\{\{ faixa === 'sem-conexao' \? TEXTO_SEM_CONEXAO : '' \}\}<\/div>/)
    expect(semComentario).not.toMatch(/<[^>]*v-if[^>]*role="status"[^>]*portal-sr|portal-sr[^>]*v-if/)
    const m = semComentario.match(/<div v-if="faixa === 'sem-conexao'"[\s\S]*?<\/div>/)
    expect(m).not.toBeNull()
    expect(m![0]).not.toContain('<button')
    expect(m![0]).not.toContain('role=')
  })

  test('a barra da sessão só aparece com a faixa de sessão', () => {
    expect(semComentario).toMatch(/v-if="faixa === 'sessao'" class="barra-sessao"/)
  })

  // v-if desmontaria o alvo do Teleport das páginas, e a ação não voltaria sem recarregar.
  test('#portal-acao esconde com v-show pela condição de bloqueio', () => {
    expect(semComentario).toMatch(/id="portal-acao" v-show="!bloqueada"/)
    expect(semComentario).not.toMatch(/id="portal-acao" v-if/)
    expect(semComentario).toMatch(/const bloqueada = usePortalBloqueada\(\)/)
  })

  test('o botão da faixa de recarga não é amarelo', () => {
    const m = semComentario.match(/<div v-else-if="faixa === 'recarga'"[\s\S]*?<\/button>/)
    expect(m).not.toBeNull()
    expect(m![0]).toContain('aria-hidden="true"')
    expect(m![0]).toContain('Não foi possível atualizar.')
    expect(m![0]).not.toMatch(/amarelo|barra-sessao/)
    const css = semComentario.slice(semComentario.indexOf('<style'))
    const regra = css.match(/\.portal-aviso \.aviso-tentar \{[^}]*\}/)
    expect(regra).not.toBeNull()
    expect(regra![0]).not.toMatch(/amarelo/)
    expect(regra![0]).toMatch(/min-height: 44px/)
  })

  test('a conexão liga no onMounted e desliga no onBeforeUnmount', () => {
    expect(semComentario).toMatch(/desligarConexao = conexao\.iniciar\(\)/)
    expect(semComentario).toMatch(/onBeforeUnmount\(\(\) => \{\s*desligarConexao\?\.\(\)/)
  })
})

describe('navigator.onLine só em usePortalConexao', () => {
  // O plugin do PWA já lê `navigator.onLine` e não é da Área do Cliente: fora do escopo da guarda.
  const alvos = [
    join(raiz, 'app', 'layouts', 'portal.vue'),
    ...arquivos(join(raiz, 'app', 'pages', 'area-cliente'), () => true),
    ...arquivos(join(raiz, 'app', 'components', 'portal'), () => true),
    ...arquivos(join(raiz, 'app', 'composables'), (c) => /usePortal[^/]*\.ts$/.test(c) && !c.endsWith('usePortalConexao.ts')),
  ]

  test.each(alvos.map((a) => [relative(raiz, a), a]))('%s', (_n, caminho) => {
    expect(stripComments(readFileSync(caminho, 'utf8'))).not.toMatch(/navigator\.onLine/)
  })

  test('em usePortalConexao o navigator só aparece dentro de iniciar', () => {
    const fonte = stripComments(ler('app', 'composables', 'usePortalConexao.ts'))
    const ini = fonte.indexOf('function iniciar')
    expect(ini).toBeGreaterThan(-1)
    expect(fonte.slice(0, ini)).not.toContain('navigator')
    expect(fonte.slice(ini)).toContain('navigator.onLine')
  })
})

describe('barra do pé e cartão do Financeiro bloqueados', () => {
  const barra = stripComments(ler('app', 'components', 'portal', 'PortalBarraAcao.vue').replace(/<!--[\s\S]*?-->/g, ''))
  const cartaoBruto = ler('app', 'components', 'portal', 'PortalCobrancaInquilino.vue')
  const cartao = stripComments(cartaoBruto.replace(/<!--[\s\S]*?-->/g, ''))
  const template = cartao.slice(cartao.indexOf('<template>'), cartao.indexOf('<style'))
  const script = cartao.slice(0, cartao.indexOf('<template>'))
  const corpo = (fn: string) => script.match(new RegExp(`function ${fn}\\([^)]*\\) \\{([\\s\\S]*?)\\n\\}`))![1]!

  test('a barra cai no cartão quando bloqueada e entrega o estado ao slot', () => {
    expect(barra).toMatch(/const bloqueada = usePortalBloqueada\(\)/)
    expect(barra).toMatch(/:disabled="!celular \|\| bloqueada"/)
    expect(barra).toMatch(/<slot :bloqueada="bloqueada"/)
  })

  test('as ações de rede do cartão ligam aria-disabled e aria-describedby ao motivo', () => {
    expect(script).toMatch(/usePortalBloqueio\('cobranca'\)/)
    // Baixar boleto (3 lugares), comprovante (2 rótulos num botão), segunda via (2 ramos), ver arquivo, ver no histórico.
    for (const texto of ['Baixar boleto de', 'Já paguei: enviar comprovante', 'Pedir segunda via', 'Ver arquivo enviado', 'Ver comprovante enviado']) {
      const tags = template.match(/<(?:button|a)\b[^>]*>(?:(?!<\/(?:button|a)>)[\s\S])*/g)!.filter((t) => t.includes(texto) && !/NuxtLink/.test(t))
      expect(tags.length, texto).toBeGreaterThan(0)
      for (const t of tags) {
        expect(t, `${texto}: ${t.slice(0, 80)}`).toMatch(/:aria-disabled=/)
        expect(t, texto).toMatch(/:aria-describedby=/)
      }
    }
    expect(template).not.toMatch(/\s:?disabled="[^"]*bloqueio/)
  })

  test('o motivo é um parágrafo visível com id único por cobrança', () => {
    expect(template).toMatch(/<p v-if="bloqueio[^"]*" :id="idMotivo"/)
    expect(script).toMatch(/idMotivo = computed\(\(\) => `[^`]*\$\{c\.value\.id\}`\)/)
  })

  test('os handlers conferem o bloqueio antes de agir', () => {
    for (const fn of ['baixar', 'registrarSegundaVia', 'pedirSemWhats']) {
      expect(corpo(fn).trimStart(), fn).toMatch(/^if \(bloqueio\.value\)/)
    }
    expect(script).toMatch(/function pedirComprovante\([^)]*\) \{\s*if \(bloqueio\.value\) return\s*emit\('comprovante'/)
    expect(template).toMatch(/@click="pedirComprovante\(c\)"/)
    expect(template).not.toMatch(/emit\('comprovante'/)
  })

  test('o link da segunda via continua <a> e o clique bloqueado faz preventDefault', () => {
    expect(script).toMatch(/function cliqueSegundaVia\(e: Event\) \{\s*if \(bloqueio\.value\) \{\s*e\.preventDefault\(\)/)
    expect(template).toMatch(/<a\s[^>]*:href="linkWhats"[^>]*@click="cliqueSegundaVia"/)
  })

  test('copiar a linha digitável não bloqueia', () => {
    const m = template.match(/<button[^>]*@click="copiarLinha"/)
    expect(m).not.toBeNull()
    expect(m![0]).not.toContain('aria-disabled')
  })

  test('o boleto bloqueado usa o estilo secundário, nunca cob-pri nem amarelo', () => {
    expect(template).toMatch(/:class="bloqueada \? 'cob-sec' : 'cob-pri'"/)
    expect(template).toMatch(/<PortalBarraAcao[^>]*v-slot="\{ bloqueada \}"/)
    expect(template).not.toMatch(/class="cob-pri"/)
    expect(cartao).toMatch(/\.cob-sec\[aria-disabled='true'\]/)
  })
})

describe('as outras ações que precisam de rede (Documentos, Vistoria, Problemas)', () => {
  // Comentário só se tira do script: o template tem `accept="image/*"`, que o stripComments leria como início de bloco.
  const limpo = (...p: string[]) => ler(...p).replace(/<!--[\s\S]*?-->/g, '')
  const partes = (src: string) => ({
    script: stripComments(src.slice(0, src.indexOf('<template>'))),
    template: src.slice(src.indexOf('<template>'), src.indexOf('<style')),
  })
  const corpo = (script: string, fn: string) => script.match(new RegExp(`function ${fn}\\([^)]*\\) \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? ''
  const tagDe = (template: string, ancora: string) => {
    const i = template.indexOf(ancora)
    expect(i, ancora).toBeGreaterThan(-1)
    return template.slice(template.lastIndexOf('<button', i), template.indexOf('>', i))
  }
  // Um objeto de atributos só por tela: repetir o par aria-disabled/aria-describedby em cada botão foi o que a revisão da Tarefa 2 apontou.
  const ligado = /v-bind="attrs[A-Za-z]*(\([^)]*\))?"/

  const doc = partes(limpo('app', 'pages', 'area-cliente', 'documentos.vue'))
  const vis = partes(limpo('app', 'pages', 'area-cliente', 'vistorias', '[vistoriaId]', 'index.vue'))
  const ace = partes(limpo('app', 'components', 'portal', 'PortalVistoriaAceite.vue'))
  const env = partes(limpo('app', 'components', 'portal', 'PortalVistoriaEnvio.vue'))
  const oco = partes(limpo('app', 'components', 'portal', 'PortalOcorrencias.vue'))

  test('cada tela lê o bloqueio da própria ação', () => {
    expect(doc.script).toMatch(/usePortalBloqueio\('documento'\)/)
    for (const s of [vis.script, ace.script, env.script]) expect(s).toMatch(/usePortalBloqueio\('vistoria'\)/)
    expect(oco.script).toMatch(/usePortalBloqueio\('problema'\)/)
  })

  test('Documentos: o «Baixar» junta os ids do erro, do outro download e do motivo, sem entrada vazia', () => {
    expect(tagDe(doc.template, 'class="doc-btn"')).toMatch(ligado)
    expect(doc.script).toMatch(/aria-disabled/)
    expect(doc.script).toMatch(/aria-describedby/)
    expect(doc.script).toMatch(/\.filter\(Boolean\)\s*\.join\(' '\)/)
    expect(doc.script).toMatch(/doc-erro-\$\{/)
    expect(doc.script).toMatch(/'doc-motivo'/)
    expect(doc.template).toMatch(/<p v-if="bloqueio[^"]*" id="doc-bloqueio"[^>]*>\{\{ bloqueio \}\}<\/p>/)
    expect(corpo(doc.script, 'baixar').trimStart()).toMatch(/^if \(bloqueio\.value\) return/)
  })

  test('Vistoria: os botões que respondem ligam o objeto de atributos ao motivo', () => {
    expect(vis.script).toMatch(/attrsBloqueio = computed\(/)
    expect(vis.script).toMatch(/'aria-disabled': 'true'/)
    expect(vis.script).toMatch(/'aria-describedby': 'vi-motivo'/)
    for (const ancora of ['@click="contestarItens"', '@click="abrirAceite"', '@click="abrirEnvio"', '@click="contestarItem(i.id)"']) {
      expect(tagDe(vis.template, ancora), ancora).toMatch(ligado)
    }
    expect(vis.template).toMatch(/<p v-if="bloqueio[^"]*" id="vi-motivo"[^>]*>\{\{ bloqueio \}\}<\/p>/)
  })

  test('Vistoria: os handlers conferem o bloqueio antes de agir', () => {
    for (const fn of ['contestarItem', 'abrirAceite', 'abrirEnvio', 'aceitar', 'enviarContestacao']) {
      expect(corpo(vis.script, fn), fn).toMatch(/if \([^)]*bloqueio\.value\) return/)
    }
    expect(vis.script).toMatch(/const contestarItens = \(\) => \{?\s*if \(bloqueio\.value\) return/)
  })

  test('as folhas da vistoria têm motivo próprio e o confirmar não age bloqueado', () => {
    for (const [s, id, ancora, handler] of [
      [ace, 'va-motivo', 'data-testid="vistoria-aceitar-confirma"', /!registrando && !bloqueio && emit\('confirmar'\)/],
      [env, 've-motivo', 'data-testid="vistoria-enviar-confirma"', /!enviando && !bloqueio && emit\('confirmar'\)/],
    ] as const) {
      expect(s.template, id).toMatch(new RegExp(`<p v-if="bloqueio" id="${id}"[^>]*>\\{\\{ bloqueio \\}\\}</p>`))
      expect(s.script, id).toMatch(new RegExp(`'aria-describedby': bloqueio\\.value \\? '${id}' : undefined`))
      expect(tagDe(s.template, ancora), id).toMatch(ligado)
      expect(s.template, id).toMatch(handler)
    }
  })

  test('Problemas no imóvel: «Registrar problema» e «Enviar» bloqueiam e o handler confere', () => {
    expect(tagDe(oco.template, 'data-testid="ocorrencia-abrir"')).toMatch(ligado)
    expect(tagDe(oco.template, 'data-testid="ocorrencia-enviar"')).toMatch(ligado)
    expect(oco.template).toMatch(/<p v-if="bloqueio[^"]*" id="po-motivo"[^>]*>\{\{ bloqueio \}\}<\/p>/)
    expect(oco.template).toMatch(/<p v-if="bloqueio" id="po-motivo-folha"[^>]*>\{\{ bloqueio \}\}<\/p>/)
    expect(oco.script).toMatch(/'aria-describedby': bloqueio\.value \? 'po-motivo-folha' : undefined/)
    expect(corpo(oco.script, 'enviar').trimStart()).toMatch(/^if \(enviando\.value \|\| bloqueio\.value\) return/)
    expect(oco.template).toMatch(/@click="abrir"/)
    expect(corpo(oco.script, 'abrir')).toMatch(/if \(bloqueio\.value\) return/)
  })

  test('nenhuma delas troca aria-disabled por disabled', () => {
    for (const s of [doc, vis, ace, env, oco]) expect(s.template).not.toMatch(/\s:disabled="[^"]*bloqueio/)
  })
})

describe('estados de página: carregando, falha, nenhum contrato, indisponível', () => {
  const partes = (src: string) => ({
    script: stripComments(src.slice(0, src.indexOf('<template>'))),
    template: src.slice(src.indexOf('<template>'), src.indexOf('<style')),
    estilo: src.slice(src.indexOf('<style')),
  })
  const pagina = partes(ler('app', 'components', 'portal', 'PortalPagina.vue').replace(/<!--[\s\S]*?-->/g, ''))
  const vazio = partes(ler('app', 'components', 'portal', 'PortalVazio.vue').replace(/<!--[\s\S]*?-->/g, ''))
  const troca = partes(ler('app', 'components', 'portal', 'PortalTrocaContrato.vue').replace(/<!--[\s\S]*?-->/g, ''))
  const composable = stripComments(ler('app', 'composables', 'usePortalTrocaContrato.ts'))
  const bloco = (t: string, re: RegExp) => t.match(re)?.[0] ?? ''

  test('carregando: esqueleto de cartão com botão e de lista, ainda anunciado e sem animar com movimento reduzido', () => {
    const esq = bloco(pagina.template, /<div v-else-if="estado === 'carregando'"[\s\S]*?\n {4}<\/div>/)
    expect(esq).toMatch(/aria-busy="true"/)
    expect(esq).toMatch(/aria-label="Carregando"/)
    expect(esq).toMatch(/pg-esq-botao/)
    expect(esq).toMatch(/pg-esq-cartao/)
    expect(esq).toMatch(/pg-esq-linha/)
    // Três alturas diferentes: cartão, botão e linha da lista.
    const alturas = new Set([...pagina.estilo.matchAll(/\.pg-esq-(?:cartao|botao|linha)\s*\{[^}]*?height:\s*(\d+)px/g)].map((m) => m[1]))
    expect(alturas.size).toBeGreaterThanOrEqual(3)
    expect(pagina.estilo).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation: none/)
  })

  test('PortalVazio ganha tom «erro»: «!» escondido, borda sólida, sem role=status e h2 focável', () => {
    expect(vazio.script).toMatch(/tom\?: 'vazio' \| 'erro'/)
    expect(vazio.script).toMatch(/tom: 'vazio'/)
    expect(vazio.template).toMatch(/<span[^>]*aria-hidden="true"[^>]*>!<\/span>/)
    expect(vazio.template).toMatch(/:role="tom === 'erro' \? undefined : 'status'"/)
    expect(vazio.template).not.toMatch(/<section[^>]*\srole="status"/)
    expect(vazio.template).toMatch(/<h2[^>]*tabindex="-1"/)
    expect(vazio.estilo).toMatch(/\.vazio\.erro\s*\{[^}]*border:\s*1px solid var\(--danger-line\)/)
    expect(vazio.estilo).not.toMatch(/\.vazio\.erro\s*\{[^}]*dashed/)
  })

  test('falha: «Tentar de novo» na barra, bloqueado pelo motivo, e «Falar com a imobiliária» para a Ajuda', () => {
    const falha = bloco(pagina.template, /<PortalVazio[^>]*tom="erro"[\s\S]*?<\/PortalVazio>/)
    expect(falha).toMatch(/Não foi possível carregar\./)
    expect(falha).toMatch(/Não conseguimos falar com o servidor\. Verifique sua conexão e tente de novo\./)
    expect(falha).toMatch(/<PortalBarraAcao rotulo="Não foi possível carregar\."/)
    expect(falha).toMatch(/v-bind="attrsTentar"/)
    expect(falha).toMatch(/Tentar de novo/)
    expect(falha).toMatch(/<NuxtLink :to="\{ path: '\/area-cliente\/ajuda', query: route\.query \}"[^>]*>Falar com a imobiliária<\/NuxtLink>/)
    expect(pagina.script).toMatch(/usePortalBloqueio\('atualizar'\)/)
    expect(pagina.script).toMatch(/'aria-describedby': bloqueio\.value \? 'pg-motivo' : undefined/)
    expect(pagina.script).toMatch(/'aria-disabled': bloqueio\.value \? \('true' as const\) : undefined/)
    expect(falha).toMatch(/<p v-if="bloqueio" id="pg-motivo"[^>]*>\{\{ bloqueio \}\}<\/p>/)
    expect(falha).not.toMatch(/\sdisabled/)
    expect(falha).not.toMatch(/\saria-describedby=|\saria-disabled=/)
  })

  test('falha: o handler confere o bloqueio e o foco vai ao h2, inclusive depois de falhar de novo', () => {
    const tentar = pagina.script.match(/async function tentarDeNovo\(\) \{([\s\S]*?)\n\}/)?.[1] ?? ''
    expect(tentar.trimStart()).toMatch(/^if \(bloqueio\.value\) return/)
    expect(tentar).toMatch(/await recarregar\(\)/)
    expect(tentar).toMatch(/estado\.value === 'falha'/)
    expect(tentar).toMatch(/focarErro\(\)/)
    expect(pagina.script).toMatch(/watch\(estado, \(e\) => \{[\s\S]*?e === 'falha'[\s\S]*?focarErro\(\)/)
    const focar = pagina.script.match(/async function focarErro\(\) \{([\s\S]*?)\n\}/)?.[1] ?? ''
    expect(focar.indexOf('nextTick')).toBeGreaterThan(-1)
    expect(focar).toMatch(/\.focar\(\)/)
    expect(vazio.script).toMatch(/defineExpose\(\{ focar/)
  })

  test('nenhum contrato usa PortalContato no lugar do link para a Ajuda', () => {
    const v = bloco(pagina.template, /<PortalVazio\s+v-else-if="estado === 'vazio'"[\s\S]*?<\/PortalVazio>/)
    expect(v).toMatch(/<PortalContato\s*\/>/)
    expect(v).not.toMatch(/area-cliente\/ajuda/)
  })

  test('indisponível: «Abrir outro contrato» amarelo na barra só com podeTrocar, e contato como link de contorno', () => {
    const v = bloco(pagina.template, /<PortalVazio\s+v-else-if="estado === 'indisponivel'"[\s\S]*?<\/PortalVazio>/)
    expect(v).toMatch(/<PortalBarraAcao v-if="podeTrocar"/)
    expect(v).toMatch(/<button[^>]*type="button"[^>]*@click="abrir"[^>]*>Abrir outro contrato<\/button>/)
    expect(v).toMatch(/<NuxtLink :to="\{ path: '\/area-cliente\/ajuda', query: route\.query \}"[^>]*pg-btn-contorno[^>]*>Falar com a imobiliária<\/NuxtLink>/)
    expect(pagina.script).toMatch(/usePortalTrocaContrato\(\)/)
    expect(pagina.estilo).toMatch(/\.pg-btn-amarelo\s*\{[^}]*var\(--gestao-amarelo\)/)
  })

  test('troca de contrato: aberta e podeTrocar moram no composable, com useState compartilhado', () => {
    expect(composable).toMatch(/useState<boolean>\('portal-troca-aberta', \(\) => false\)/)
    expect(composable).toMatch(/podeTrocar = computed\(\(\) => lista\.value\.length > 1 && !!selecionada\.value\)/)
    expect(composable).toMatch(/function abrir\(\)/)
    expect(troca.script).toMatch(/usePortalTrocaContrato\(\)/)
    expect(troca.script).not.toMatch(/const aberta = ref\(/)
    expect(troca.script).not.toMatch(/const mostrar = computed/)
    expect(troca.template).toMatch(/<template v-if="podeTrocar">/)
  })

  test('troca de contrato: o ponto é decorativo e o aviso vai no texto para leitor de tela', () => {
    expect(troca.template).toMatch(/class="troca-ponto" aria-hidden="true"/)
    expect(troca.template).toMatch(/outro contrato tem pendência/)
    expect(troca.template).toMatch(/class="opcao-pendencia"/)
  })
})

describe('faixa de locação encerrada vive só no layout', () => {
  test('o layout mostra uma linha por item de linhasDaEncerrada, entre as faixas e o main', () => {
    expect(layout).toMatch(/import \{[^}]*linhasDaEncerrada[^}]*\} from '~~\/shared\/utils\/portal-estados'/)
    expect(semComentario).toMatch(/linhasDaEncerrada\(detalhe\.papel, vistorias\.itens\.value, detalhe\.disponivelAte\)/)
    const m = semComentario.match(/<div v-if="detalhe\?\.encerrada"[^>]*>[\s\S]*?<\/div>/)
    expect(m).not.toBeNull()
    expect(m![0]).toContain('role="status"')
    expect(m![0]).toMatch(/v-for="[^"]*"/)
    const t = semComentario
    expect(t.indexOf("faixa === 'recarga'")).toBeLessThan(t.indexOf('detalhe?.encerrada'))
    expect(t.indexOf('detalhe?.encerrada')).toBeLessThan(t.indexOf('<main'))
    // Independente das outras faixas: não pode ser um v-else-if da cadeia.
    expect(m![0]).not.toMatch(/v-else/)
  })

  test('nenhuma página nem componente repete «Locação encerrada:»', () => {
    const alvos = [
      ...arquivos(join(raiz, 'app', 'pages', 'area-cliente'), (c) => c.endsWith('.vue')),
      ...arquivos(join(raiz, 'app', 'components', 'portal'), (c) => c.endsWith('.vue')),
    ]
    expect(alvos.length).toBeGreaterThan(0)
    for (const a of alvos) {
      expect(readFileSync(a, 'utf8'), relative(raiz, a)).not.toContain('Locação encerrada:')
    }
  })
})

describe('correções da revisão final', () => {
  // `stripComments` come `accept="image/*"` do template até o próximo `*/`: só o script e o CSS passam por ele.
  const sem = (...p: string[]) => {
    const src = ler(...p).replace(/<!--[\s\S]*?-->/g, '')
    const t = src.indexOf('<template>')
    const e = src.indexOf('<style')
    return stripComments(src.slice(0, t)) + src.slice(t, e) + stripComments(src.slice(e))
  }
  const css = (src: string) => src.slice(src.indexOf('<style'))
  const tpl = (src: string) => src.slice(src.indexOf('<template>'), src.indexOf('<style'))

  test('PortalBarraAcao: nenhuma media query mira .barra-acao sem o modificador do pé', () => {
    const barra = sem('app', 'components', 'portal', 'PortalBarraAcao.vue')
    expect(barra).toMatch(/:class="\{ 'barra-acao--pe': noPe \}"/)
    expect(barra).toMatch(/const noPe = computed\(\(\) => celular\.value && !bloqueada\.value\)/)
    const medias = [...css(barra).matchAll(/@media[^{]*\{([\s\S]*?\n\})/g)].map((m) => m[1]!)
    expect(medias.length).toBeGreaterThan(0)
    for (const m of medias) {
      for (const seletor of m.match(/\.barra-acao[^{]*(?=\{)/g) ?? []) {
        expect(seletor, seletor).toMatch(/^\.barra-acao--pe/)
      }
    }
  })

  test('toda classe de botão que recebe attrs de bloqueio tem regra [aria-disabled]', () => {
    const arquivos = [
      ['components', 'portal', 'PortalOcorrencias.vue'],
      ['components', 'portal', 'PortalVistoriaAceite.vue'],
      ['components', 'portal', 'PortalVistoriaEnvio.vue'],
      ['components', 'portal', 'PortalPagina.vue'],
      ['pages', 'area-cliente', 'documentos.vue'],
      ['pages', 'area-cliente', 'vistorias', '[vistoriaId]', 'index.vue'],
    ]
    for (const f of arquivos) {
      const src = sem('app', ...f)
      const t = tpl(src)
      const estilo = css(src)
      let achou = 0
      for (const m of t.matchAll(/<button[^>]*?class="([\w-]+)"[^>]*v-bind="attrs[A-Za-z]*(?:\([^)]*\))?"/g)) {
        achou++
        const c = m[1]!
        expect(estilo, `${f.join('/')} .${c}`).toMatch(new RegExp(`\\.${c}\\[aria-disabled='true'\\]`))
      }
      expect(achou, f.join('/')).toBeGreaterThan(0)
    }
  })

  test('amarelo some quando bloqueado: Abrir outro contrato e Conferir e responder trocam pelo slot', () => {
    const pg = sem('app', 'components', 'portal', 'PortalPagina.vue')
    const t = tpl(pg).slice(tpl(pg).indexOf('rotulo="Abrir outro contrato"') - 80)
    expect(t).toMatch(/v-slot="\{ bloqueada \}"[^>]*rotulo="Abrir outro contrato"/)
    expect(t).toMatch(/:class="bloqueada \? 'pg-btn-contorno' : 'pg-btn-amarelo'"/)
    expect(t).toMatch(/aria-haspopup="dialog"/)
    expect(t).toMatch(/:aria-expanded="aberta"/)
    const lista = sem('app', 'pages', 'area-cliente', 'vistorias', 'index.vue')
    expect(tpl(lista)).toMatch(/<PortalBarraAcao v-if="alvoDaBarra" v-slot="\{ bloqueada \}"/)
    expect(tpl(lista)).toMatch(/:class="bloqueada \? 'vl-sec' : 'vl-pri'"/)
    expect(css(lista)).toMatch(/\.vl-sec\s*\{[^}]*var\(--line-2\)/)
  })

  test('PortalContato não estoura o contêiner estreito', () => {
    expect(sem('app', 'components', 'portal', 'PortalContato.vue')).toContain('minmax(min(240px, 100%), 1fr)')
  })

  test('as folhas e a página bloqueiam o «Recarregar» e o «Tentar de novo» e os handlers voltam cedo', () => {
    for (const [f, pre] of [['PortalVistoriaAceite.vue', 'va'], ['PortalVistoriaEnvio.vue', 've']] as const) {
      const src = sem('app', 'components', 'portal', f)
      expect(tpl(src), f).toMatch(/saida === 'recarregar'" type="button" class="\w+-sec" v-bind="attrsRecarregar" @click="!bloqueio && emit\('recarregar'\)"/)
      expect(src, f).toMatch(new RegExp(`'aria-describedby': '${pre}-motivo'`))
    }
    const vis = sem('app', 'pages', 'area-cliente', 'vistorias', '[vistoriaId]', 'index.vue')
    expect(vis).toMatch(/usePortalBloqueio\('atualizar'\)/)
    expect(tpl(vis)).toMatch(/v-bind="attrsTentar\('vi-falha-motivo'\)" @click="tentarCarregar"/)
    expect(tpl(vis)).toMatch(/v-bind="attrsTentar\(`vi-foto-motivo-\$\{m\.id\}`\)" @click="tentarFotoDeNovo/)
    expect(vis).toMatch(/function tentarFotoDeNovo\([^)]*\) \{\s*if \(bloqueioTentar\.value\) return/)
    expect(vis).toMatch(/async function tentarCarregar\(\) \{\s*if \(bloqueioTentar\.value\) return/)
    const doc = sem('app', 'pages', 'area-cliente', 'documentos.vue')
    expect(doc).toMatch(/usePortalBloqueio\('atualizar'\)/)
    expect(tpl(doc)).toMatch(/v-bind="attrsAtualizar" @click="atualizarLista"/)
    expect(tpl(doc)).toMatch(/id="doc-atualizar-motivo"/)
    expect(doc).toMatch(/async function atualizarLista\(\) \{\s*if \(bloqueioAtualizar\.value\) return/)
  })

  test('o prazo vencido também recarrega a lista de vistorias', () => {
    const vis = sem('app', 'pages', 'area-cliente', 'vistorias', '[vistoriaId]', 'index.vue')
    const corpo = vis.match(/async function aoPrazo\([^)]*\) \{([\s\S]*?)\n\}/)![1]!
    expect(corpo).toMatch(/recarregarSemPerderRascunho\(chave\)[\s\S]*recarregarLista\(\)/)
  })

  test('todo aria-describedby da vistoria aponta para um motivo que existe no template', () => {
    const vis = sem('app', 'pages', 'area-cliente', 'vistorias', '[vistoriaId]', 'index.vue')
    const t = tpl(vis)
    // O motivo das ações de resposta mora na barra quando há barra de resposta; no topo só sem ela.
    expect(t).toMatch(/id="vi-motivo"[^>]*>\{\{ bloqueio \}\}/)
    const naBarra = t.slice(t.indexOf('<PortalBarraAcao'), t.indexOf('</PortalBarraAcao>'))
    expect(naBarra.match(/id="vi-motivo"/g)?.length).toBe(2)
    expect(vis).toMatch(/const motivoNaBarra = computed\(\(\) => !!bloqueio\.value && \(barra\.value === 'enviar' \|\| barra\.value === 'responder'\)\)/)
    expect(t).toMatch(/v-if="bloqueio && podeContestar && !motivoNaBarra" id="vi-motivo"/)
  })

  test('o parágrafo de motivo usa --fs-label em todas as telas', () => {
    for (const [f, re] of [
      ['PortalOcorrencias.vue', /\.po-motivo \{[^}]*--fs-label/],
      ['PortalVistoriaAceite.vue', /\.va \.va-motivo \{[^}]*--fs-label/],
      ['PortalVistoriaEnvio.vue', /\.ve \.ve-motivo \{[^}]*--fs-label/],
    ] as const) {
      expect(sem('app', 'components', 'portal', f), f).toMatch(re)
    }
  })

  test('linhasDaEncerrada importa o texto da vistoria em vez de repetir o literal', () => {
    const f = sem('shared', 'utils', 'portal-estados.ts')
    expect(f).toContain('TEXTO_VISTORIA.encerradaPodeResponder')
    expect(f).not.toContain('ainda pode ser aceita ou contestada')
  })
})

describe('achados da revisão do PR #186', () => {
  const sem = (...p: string[]) => stripComments(ler(...p).replace(/<!--[\s\S]*?-->/g, ''))

  test('a barra devolve o foco quando o Teleport muda o nó de lugar', () => {
    // Sem isto, a rede cair com o foco num botão da barra manda o foco para o `body` e o leitor de tela perde o lugar.
    const barra = sem('app', 'components', 'portal', 'PortalBarraAcao.vue')
    expect(barra).toMatch(/<div ref="raiz" class="barra-acao"/)
    expect(barra).toMatch(/watch\(noPe,[\s\S]*?raiz\.value\?\.contains\(ativo\)[\s\S]*?ativo\.focus\(\)[\s\S]*?\{ flush: 'pre' \}\)/)
  })

  test('o fim do prazo sem rede não recarrega a lista de vistorias', () => {
    // A falha de `carregar` grava lista vazia, e a aba «Vistorias» sumiria do menu até a próxima recarga.
    const detalhe = sem('app', 'pages', 'area-cliente', 'vistorias', '[vistoriaId]', 'index.vue')
    const aoPrazo = detalhe.match(/async function aoPrazo[\s\S]*?\n\}/)?.[0] ?? ''
    expect(aoPrazo).toMatch(/if \(!bloqueioTentar\.value\) void recarregarLista\(\)/)
  })

  test('sair do layout fecha a folha «Trocar contrato»', () => {
    const desmontar = semComentario.match(/onBeforeUnmount\(\(\) => \{[\s\S]*?\n\}\)/)?.[0] ?? ''
    expect(desmontar).toMatch(/troca\.aberta\.value = false/)
  })

  test('«Falar com a imobiliária» da página leva o contrato aberto', () => {
    const pagina = sem('app', 'components', 'portal', 'PortalPagina.vue')
    expect(pagina).not.toMatch(/to="\/area-cliente\/ajuda"/)
    expect(pagina.match(/:to="\{ path: '\/area-cliente\/ajuda', query: route\.query \}"/g)).toHaveLength(2)
  })
})
