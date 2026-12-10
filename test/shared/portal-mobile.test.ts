import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * Travas de layout do portal para tela estreita.
 *
 * ⚠️ **Isto NÃO substitui abrir num celular.** O card 2.4 pede teste em
 * aparelho real, e é isso que pega fonte pequena demais, alvo de toque
 * apertado e rolagem travada. Nenhum teste de fonte vê essas coisas.
 *
 * O que dá para travar aqui é o erro mecânico que quebra a tela em 360px sem
 * ninguém perceber no desktop: uma largura fixa maior que a viewport, ou um
 * `min-width` que impede o conteúdo de encolher. Os dois passam despercebidos
 * porque o navegador do desenvolvedor tem espaço de sobra.
 */

/** Largura do aparelho mais estreito que a cliente vai usar. */
const LARGURA_ALVO = 360

const PAGINAS_PORTAL = join(process.cwd(), 'app', 'pages', 'area-cliente')
const LAYOUT_PORTAL = join(process.cwd(), 'app', 'layouts', 'portal.vue')

function arquivosVue(dir: string): string[] {
  const saida: string[] = []
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) saida.push(...arquivosVue(caminho))
    else if (nome.endsWith('.vue')) saida.push(caminho)
  }
  return saida
}

/** Tira comentário de bloco e de linha, para a busca não acusar a explicação. */
function semComentarios(fonte: string): string {
  return fonte
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/** Só o bloco `<style>`: largura em `<script>` é lógica, não layout. */
function estilos(fonte: string): string {
  return [...fonte.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
}

const ARQUIVOS = [...arquivosVue(PAGINAS_PORTAL), LAYOUT_PORTAL]

describe('layout do portal em 360px', () => {
  test('há telas de portal para conferir', () => {
    // Se a pasta for renomeada, este arquivo passaria vazio e mudo.
    expect(ARQUIVOS.length).toBeGreaterThan(3)
  })

  test('nenhuma largura fixa maior que a tela', () => {
    // `width: 420px` num cartão empurra a página inteira para o lado e cria
    // rolagem horizontal — o sintoma clássico de layout quebrado no celular.
    for (const caminho of ARQUIVOS) {
      const css = estilos(readFileSync(caminho, 'utf8'))
      for (const m of css.matchAll(/(?<!max-|min-)\bwidth:\s*(\d+)px/g)) {
        const px = Number(m[1])
        expect(px, `${caminho}: width ${px}px não cabe em ${LARGURA_ALVO}px`).toBeLessThanOrEqual(
          LARGURA_ALVO,
        )
      }
    }
  })

  test('nenhum min-width que impeça o conteúdo de encolher', () => {
    // `min-width: 500px` ganha de qualquer media query e trava a tela. O único
    // valor aceitável é 0, usado em filho de flex para permitir truncamento.
    for (const caminho of ARQUIVOS) {
      const css = estilos(readFileSync(caminho, 'utf8'))
      for (const m of css.matchAll(/min-width:\s*(\d+)px/g)) {
        const px = Number(m[1])
        expect(px, `${caminho}: min-width ${px}px trava a tela`).toBeLessThanOrEqual(LARGURA_ALVO)
      }
    }
  })

  // Havia aqui uma quarta regra: "max-width exige width:100% ou centralização".
  // Ela acusou `.portal-logo`, que usa `max-width` com `width: auto` — a forma
  // CERTA de dimensionar imagem. Regra que reprova código correto não protege
  // nada e ensina a afrouxar regra, então saiu. As três acima são mecânicas: ou
  // a largura cabe em 360px, ou não cabe.

  test('nada abre janela depois de um `await`', () => {
    // A regra do Safari: `window.open` precisa acontecer no MESMO turno do
    // event loop do gesto que o disparou. Depois de um `await` a ativação
    // transitória já passou — o Chrome costuma tolerar, o iOS recusa. E recusa
    // CALADO: não lança nada, então o `catch` da tela não vê, a mensagem de
    // erro fica vazia e o spinner só para. A pessoa toca em "Baixar" e não
    // acontece nada.
    //
    // Pior no caso do download: o servidor já gravou a trilha de LGPD e já
    // gastou a URL assinada de 60s. O registro diz que o documento foi baixado,
    // e ele não foi.
    //
    // O caminho certo é `location.href` com a URL já marcada como anexo
    // (`download` no `createSignedUrl`), que não é popup e não passa por essa
    // regra. Por isso a proibição é do `window.open`, e não do await.
    for (const caminho of ARQUIVOS) {
      // Sem comentários: a explicação de por que NÃO usar `window.open(...)`
      // mora justamente no arquivo que a regra protege. Foi a lição de
      // `portal-payload-guardrail.test.ts`, onde a busca crua reprovou código
      // certo por causa do comentário que o defendia.
      const fonte = semComentarios(readFileSync(caminho, 'utf8'))
      expect(
        fonte.includes('window.open('),
        `${caminho}: window.open no portal é bloqueado no iOS quando vem depois de await`,
      ).toBe(false)
    }
  })

  test('campos de formulário não disparam o zoom do iOS', () => {
    // Fonte menor que 16px num input faz o Safari dar zoom ao focar, e a página
    // fica deslocada para o resto da sessão. É a coisa que mais denuncia um
    // portal que nunca foi aberto no iPhone.
    for (const caminho of ARQUIVOS) {
      const css = estilos(readFileSync(caminho, 'utf8'))
      for (const bloco of css.split('}')) {
        const seletor = bloco.split('{')[0] || ''
        if (!/\.inp\b|input|select|textarea/.test(seletor)) continue
        for (const m of bloco.matchAll(/font-size:\s*(\d+)px/g)) {
          expect(
            Number(m[1]),
            `${caminho}: input com fonte ${m[1]}px dispara zoom no iOS`,
          ).toBeGreaterThanOrEqual(16)
        }
      }
    }
  })

  test('a folha do comprovante reduz a foto antes de subir (a localização da câmera não pode chegar ao servidor)', () => {
    // Quem tira a localização que a câmera grava é o canvas de `resizeForUpload`, que regrava a imagem sem os
    // metadados; a política já promete isso para as fotos da vistoria e do problema, e «Tirar foto» aqui é a
    // mesma câmera. Uma folha que subisse o `File` cru mandaria a localização de casa ao servidor sem nenhum
    // outro teste cair. O modal antigo, que subia cru, não pode voltar por engano ao lado da folha.
    const src = readFileSync('app/components/portal/PortalComprovanteFolha.vue', 'utf8')
    expect(src).toMatch(/prepararArquivoComprovante\(/)
    expect(src).toMatch(/resizeForUpload\(/)
    expect(src).toMatch(/capture="environment"/)
    expect(existsSync('app/components/portal/PortalComprovanteModal.vue')).toBe(false)
    // «Enviando…» fica `aria-disabled`, não `disabled`: o botão segue no foco e lido como indisponível. A defesa
    // contra o segundo toque é o `if (enviando)` do `enviar`; um `:disabled` aqui tiraria o foco do botão no
    // meio do envio e jogaria o leitor de tela no topo da folha.
    expect(src).toMatch(/ref="botaoEnviar"[^>]*:aria-disabled="enviando/)
    expect(src).not.toMatch(/:disabled=/)
  })
  test('o selo «A repassar» do proprietário e a folha do fiador não usam o amarelo da marca', () => {
    // O amarelo é só da barra de ação e do «Enviar» do comprovante; selo amarelo fazia o proprietário ler «A
    // repassar» como ação a tomar. O fiador não tem boleto nem valor por mês: a folha de contato é o único gesto dele.
    const repasses = readFileSync('app/components/portal/PortalExtratoRepasses.vue', 'utf8')
    const fiador = readFileSync('app/components/portal/PortalSituacaoFiador.vue', 'utf8')
    expect(estilos(repasses)).not.toMatch(/--brand/)
    expect(estilos(fiador)).not.toMatch(/--brand/)
    expect(fiador).toMatch(/<GestaoFolha[^>]*titulo="Falar com a imobiliária"/)
    expect(fiador).toMatch(/aria-haspopup="dialog"/)
    expect(repasses).not.toMatch(/capitalize/)
    // Símbolo e texto do selo são separados: o símbolo em `aria-hidden`, o leitor de tela lê só «A repassar».
    expect(repasses).not.toMatch(/'↑ A repassar'|'✓ Repassado|`✓ Repassado/)
    expect(repasses).toMatch(/<span aria-hidden="true">\{\{[^}]*'↑'/)
  })
  test('o Financeiro não pinta fundo com a cor da marca', () => {
    // `--brand-ghost` é amarelo-claro no tema do painel: o aviso «Comprovante enviado», o comprovante em
    // conferência e o hover dos botões secundários liam como ação a tomar, disputando com a barra do pé. O
    // amarelo fica só nela (`.cob-pri`) e no «Enviar» da folha; o contorno de foco com `--brand` pode ficar.
    const arquivos = [
      'app/components/portal/PortalCobrancaInquilino.vue',
      'app/components/portal/PortalComprovanteFolha.vue',
      'app/components/portal/PortalExtratoRepasses.vue',
      'app/components/portal/PortalSituacaoFiador.vue',
      'app/pages/area-cliente/financeiro.vue',
    ]
    for (const caminho of arquivos) {
      const css = semComentarios(estilos(readFileSync(caminho, 'utf8')))
      expect(css, `${caminho}: fundo com a cor da marca`).not.toMatch(/background(-color)?:[^;]*--brand/)
    }
  })
  test('o erro do boleto aparece junto do botão na barra do pé', () => {
    // No celular o botão do boleto é teleportado para o pé da tela; o erro no cartão ficava fora da vista de
    // quem acabou de tocar, e o botão só voltava a «Baixar boleto» sem dizer por quê.
    const src = readFileSync('app/components/portal/PortalCobrancaInquilino.vue', 'utf8')
    const barra = /<PortalBarraAcao[\s\S]*?<\/PortalBarraAcao>/.exec(src)?.[0] ?? ''
    expect(barra).toMatch(/role="alert"/)
  })
  test('a 188 px (fonte a 200% num celular de 375) selo e botão do Financeiro podem quebrar a linha', () => {
    // O `nowrap` no selo «Repassado em 12/09» e no botão «Falar com a imobiliária» empurrava a página para o lado.
    const repasses = estilos(readFileSync('app/components/portal/PortalExtratoRepasses.vue', 'utf8'))
    const fiador = estilos(readFileSync('app/components/portal/PortalSituacaoFiador.vue', 'utf8'))
    const inquilino = estilos(readFileSync('app/components/portal/PortalCobrancaInquilino.vue', 'utf8'))
    expect(repasses).not.toMatch(/white-space:\s*nowrap/)
    expect(fiador).toMatch(/\.fia-falar \{[^}]*white-space: normal/)
    expect(inquilino).toMatch(/\.cob-sec \{[^}]*white-space: normal/)
    // Quebrar só entre palavras não basta: a 188 px o cartão do inquilino tem 120 px de conteúdo e a palavra
    // «comprovante» do botão, com ícone e respiro, mede 141. O botão e o link têm de poder partir a palavra.
    expect(inquilino).toMatch(/\.cob-sec \{[^}]*overflow-wrap: anywhere/)
    expect(inquilino).toMatch(/\.cob-link \{[^}]*overflow-wrap: anywhere/)
    // Dinheiro nunca quebra entre dígitos: com `anywhere`, «A pagar hoje» saiu «R$ 2.552,5» numa linha e «0» na
    // seguinte, e o inquilino leria outro valor. O valor quebra só depois do «R$» (`dinheiroQuebraNoCifrao`).
    expect(inquilino).not.toMatch(/\.cob-saldo \{[^}]*overflow-wrap/)
    expect(repasses).not.toMatch(/\.ext-prox-valor \{[^}]*overflow-wrap/)
    expect(readFileSync('app/components/portal/PortalExtratoRepasses.vue', 'utf8')).toMatch(/class="ext-prox-valor">\{\{ dinheiroQuebraNoCifrao\(/)
    expect(readFileSync('app/components/portal/PortalCobrancaInquilino.vue', 'utf8')).toMatch(/class="cob-saldo">\{\{ dinheiroQuebraNoCifrao\(/)
  })
  test('«Meu imóvel» usa o selo e o endereço do modelo, sem «Situação» em linha e sem foto muda', () => {
    // Três regressões que o desenho já corrigiu: o endereço repetido sob o título (o título do imóvel já é o
    // endereço), a «Situação» como linha de texto no lugar do selo, e o imóvel sem foto sem nada que o
    // leitor de tela anuncie. Selo amarelo e `nowrap` no CSS da página (fora do `.sr`) voltariam a prender o texto numa linha só a 188 px.
    const fonte = readFileSync('app/pages/area-cliente/imovel.vue', 'utf8')
    const css = estilos(fonte)
    expect(fonte).toMatch(/enderecoAbaixoDoTitulo\(/)
    expect(fonte).toMatch(/SELO_CONTRATO/)
    expect(fonte).not.toMatch(/<dt>Situação<\/dt>/)
    expect(fonte).toMatch(/role="img" aria-label="Imóvel sem foto"/)
    // `minmax(280px, 1fr)` puro força coluna de 280 px: a 188 px (fonte a 200%) a página rolava para o lado.
    // O mínimo tem de ser `min(Npx, 100%)`, que deixa a coluna encolher junto com o cartão.
    expect(css).not.toMatch(/minmax\(\s*\d+px/)
    expect(css).not.toMatch(/--brand/)
    expect(css).not.toMatch(/white-space:\s*nowrap/)
  })
  test('«Documentos» não trava o foco, anuncia o que acontece e não estoura a 188 px', () => {
    // Três ameaças: `:disabled` tira o foco do botão no meio do download e o leitor de tela fica sem
    // chão (por isso `aria-disabled` + `aria-describedby`); «Abrindo…» e o erro têm de ser anunciados, não só
    // pintados; e nome longo de arquivo, `nowrap` ou fundo de marca no hover estouram ou somem a 188 px.
    const fonte = readFileSync('app/pages/area-cliente/documentos.vue', 'utf8')
    const css = estilos(fonte)
    expect(fonte).not.toMatch(/:disabled=/)
    // O par aria-disabled/aria-describedby sai de `attrsBaixar` (junta o erro, o outro download e o bloqueio).
    expect(fonte).toMatch(/v-bind="attrsBaixar\(/)
    expect(fonte).toMatch(/'aria-disabled':/)
    // A ligação, e não só a palavra: o botão aponta para `doc-motivo` (outro arquivo abrindo) e `doc-erro-<id>`.
    expect(fonte).toContain('doc-motivo')
    expect(fonte).toContain('`doc-erro-${')
    expect(fonte).toMatch(/aria-describedby/)
    // A «Atualizar a lista» devolve o foco ao título, que a página do portal expõe com este id.
    expect(fonte).toContain("getElementById('portal-titulo')")
    expect(fonte).toContain('O arquivo baixa para o aparelho e abre fora do app. Cada link vale 1 minuto.')
    expect(fonte).toContain('Espere o outro arquivo terminar de abrir.')
    expect(fonte).toMatch(/falhaDoDocumento\(/)
    expect(fonte).toContain('Atualizar a lista')
    expect(fonte).toMatch(/role="status"/)
    // O alerta fica só no texto do erro: com o botão dentro, o leitor anunciaria «Atualizar a lista» junto.
    expect(fonte).toMatch(/<span :id="`doc-erro-\$\{d\.id\}`"[^>]*role="alert"/)
    expect(fonte).toContain('prefers-reduced-motion')
    expect(fonte).toContain(':id="`doc-${g.categoria}`"')
    // `nowrap` só vale no `.sr` (caixa de 1px, recortada); em qualquer outro bloco prende o nome a 188 px.
    expect(css.replace(/\.sr \{[^}]*\}/, '')).not.toMatch(/white-space:\s*nowrap/)
    expect(css).not.toMatch(/minmax\(\s*\d+px/)
    expect(css).toMatch(/\.doc-nome b \{[^}]*overflow-wrap: anywhere/)
    // A cor da marca só vale no contorno do foco; fundo de marca no hover some em tenant de cor clara.
    expect(css.replace(/outline[^;]*;/g, '')).not.toMatch(/--brand/)
    expect(css).not.toMatch(/background(-color)?:[^;]*--brand/)
  })
  test('a textarea das telas de vistoria tem 16px', () => {
    // Abaixo de 16 px o iOS dá zoom na página ao focar o campo, e a pessoa escreve a contestação com o texto
    // fora da tela. O teste lê o literal `16px` porque não resolve `var(--fs-ui)`. A lista cresce com cada
    // tela que ganha textarea (a de problemas é `PortalOcorrencias.vue`).
    const arquivos = ['app/pages/area-cliente/vistorias/[vistoriaId]/index.vue', 'app/components/portal/PortalOcorrencias.vue']
    for (const caminho of arquivos) {
      const css = semComentarios(estilos(readFileSync(caminho, 'utf8')))
      const regras = [...css.matchAll(/(?<=^|[{}])\s*([^{}]*\btextarea\b[^{}]*)\{([^}]*)\}/g)].filter((m) => !/:focus|::/.test(m[1]!))
      expect(regras.length, caminho).toBeGreaterThan(0)
      for (const m of regras) expect(m[2], `${caminho}: ${m[1]!.trim()}`).toMatch(/font-size:\s*16px/)
    }
  })
  test('as telas de vistoria não usam confirm()', () => {
    // O `confirm()` nativo some em webview e em iframe, e no iOS bloqueia a página sem dizer o quê: quem aceita
    // um laudo precisa ler o texto jurídico, e ele mora na folha, não num diálogo do navegador.
    const dir = join(PAGINAS_PORTAL, 'vistorias')
    const arquivos = arquivosVue(dir)
    expect(arquivos.length).toBeGreaterThan(0)
    for (const caminho of arquivos) {
      const fonte = semComentarios(readFileSync(caminho, 'utf8'))
      expect(fonte, caminho).not.toMatch(/\bconfirm\(/)
      expect(fonte, caminho).not.toMatch(/window\.confirm/)
    }
  })
  test('sessão expirada: a barra do pé fica só com «Entrar de novo»', () => {
    // Em cima o aviso é só texto no celular, e a ação mora no pé, onde o polegar alcança. O alvo do
    // Teleport das páginas (`#portal-acao`) é escondido com `v-show`, nunca desmontado: sem o alvo o
    // teleporte quebra e a ação da página não voltaria depois do login sem recarregar.
    const layout = readFileSync('app/layouts/portal.vue', 'utf8')
    expect(layout).toMatch(/class="barra-sessao"/)
    expect(layout).toMatch(/aria-label="Sessão expirada"/)
    expect(layout).toMatch(/<div(?=[^>]*\bid="portal-acao")(?=[^>]*\bv-show="!bloqueada")[^>]*>/)
    expect(layout).toContain('reconnect(route.fullPath)')
    const composable = readFileSync('app/composables/usePortalSessionExpired.ts', 'utf8')
    expect(composable).toContain('loginDaSessaoExpirada(')
  })
})
