import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { stripComments } from '../helpers/strip-comments'

/**
 * Travas de fonte do sino e da Ajuda da Área do Cliente. Sem teste de componente no repositório (ver
 * vitest.config.ts): o que falha aqui renderiza normalmente, só perde foco, rótulo ou contraste.
 */

const ler = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf8')

describe('sino em folha', () => {
  const fonte = ler('app', 'components', 'portal', 'PortalSino.vue')
  const sem = stripComments(fonte.replace(/<!--[\s\S]*?-->/g, ''))
  const template = sem.match(/<template>[\s\S]*<\/template>/)![0]
  const estilo = sem.match(/<style[\s\S]*<\/style>/)![0]

  test('a lista mora numa folha, sem painel solto nem ouvinte no documento', () => {
    expect(template).toMatch(/<GestaoFolha :aberta="aberto" titulo="Atividades recentes" @fechar="[^"]+"/)
    expect(sem).not.toContain('sino-painel')
    expect(sem).not.toContain('foraOuEsc')
    expect(sem).not.toContain("document.addEventListener('click'")
  })

  test('o botão declara diálogo, estado e rótulo com a contagem', () => {
    expect(template).toContain('aria-haspopup="dialog"')
    expect(template).toContain(':aria-expanded="aberto"')
    expect(template).toContain(':aria-label="rotuloDoSino(naoVistas.length)"')
    expect(template).toContain('data-testid="sino"')
  })

  test('cada item tem ação legível, <time> com datetime e a etiqueta «Nova»', () => {
    expect(template).toContain('{{ a.acao }}')
    expect(sem).toContain('acaoDoSino(a.acao)')
    expect(template).toMatch(/<time :datetime="[^"]+">\{\{[^}]*\.texto \}\}<\/time>/)
    // A data é calculada uma vez por item, no computed, e não duas no template.
    expect(sem.match(/quandoDoSino\(/g)?.length).toBe(1)
    expect(template).not.toContain('quandoDoSino(')
    expect(template).toMatch(/<span v-if="novasAoAbrir\.has\(a\.id\)" class="sino-nova">Nova<\/span>/)
    expect(estilo).not.toContain('li.nova')
  })

  test('a frase das novas usa o tamanho da fotografia e só aparece quando não é null', () => {
    expect(sem).toMatch(/fraseDasNovas\(novasAoAbrir\.value\.size\)/)
    expect(template).toMatch(/v-if="frase"/)
  })

  test('a lista é a região que rola, focável pelo teclado e com rótulo', () => {
    // Ameaça: no Safari, região rolável sem nada focável não rola pelo teclado; o foco ficava no título,
    // fora do overflow, e as atividades antigas ficavam inalcançáveis sem mouse.
    expect(template).toMatch(/<ul v-if="atividades\.length" class="sino-lista" tabindex="0" aria-label="Atividades">/)
    const lista = estilo.match(/\.sino-lista\s*\{[^}]*\}/)![0]
    expect(lista).toContain('overflow-y: auto')
    expect(estilo).toMatch(/\.sino-lista:focus-visible\s*\{[^}]*outline: 2px solid var\(--brand\)/)
  })

  test('desmontar com a folha aberta devolve o foco ao botão de troca de contrato', () => {
    // Ameaça: o layout desmonta o sino com v-if ao trocar de locação; o foco caía no body.
    expect(sem).toMatch(/onBeforeUnmount\(\(\) => \{[\s\S]*?aberto\.value[\s\S]*?\[data-testid="trocar-contrato"\][\s\S]*?\.focus\(\)/)
    // E no `nextTick`: dentro do próprio onBeforeUnmount o dialog ainda deixa a página inerte e o focus() não
    // pega (o foco ia para o body mesmo com a chamada; visto no navegador).
    expect(sem).toMatch(/nextTick\(\(\) => document\.querySelector<HTMLElement>\('\[data-testid="trocar-contrato"\]'\)\?\.focus\(\)\)/)
  })

  test('há «Fechar» no slot de ações', () => {
    expect(template).toMatch(/<template #acoes>[\s\S]*?<button[^>]*@click="[^"]+"[^>]*>\s*Fechar\s*<\/button>/)
  })

  test('o selo do número não é amarelo e tem contraste fixo', () => {
    const ponto = estilo.match(/\.sino-ponto\s*\{[^}]*\}/)![0]
    expect(ponto).not.toContain('--gestao-amarelo')
    expect(ponto).toContain('#b91c1c')
    expect(ponto).toMatch(/color:\s*#fff/)
  })
})

describe('PortalContato na barra', () => {
  const fonte = ler('app', 'components', 'portal', 'PortalContato.vue')
  const sem = stripComments(fonte.replace(/<!--[\s\S]*?-->/g, ''))
  const template = sem.match(/<template>[\s\S]*<\/template>/)![0]
  const estilo = sem.match(/<style[\s\S]*<\/style>/)![0]

  test('o e-mail leva a mensagem pelo mailtoComMensagem nas duas variantes', () => {
    expect(sem).toContain('mailtoComMensagem(')
    expect(sem).toMatch(/mailtoComMensagem\(email\.value,\s*props\.mensagem\)/)
    expect(template).not.toMatch(/`mailto:\$\{/)
    expect(template.match(/:href="mailto"/g)?.length).toBe(2)
  })

  test('a barra só existe com canal e com na-barra, e tem rótulo de região', () => {
    expect(template).toMatch(/<PortalBarraAcao v-if="naBarra && \(whatsapp \|\| email\)" rotulo="Falar com a imobiliária"/)
    expect(sem).toMatch(/naBarra\?: boolean/)
  })

  test('sem canal a mensagem de ausência continua e nenhuma barra aparece', () => {
    expect(template).toContain('contato-nada')
    expect(template).toMatch(/v-if="!whatsapp && !email"/)
  })

  test('o par fica escondido no celular até montar, para não saltar para a barra do pé', () => {
    expect(sem).toContain('useMounted()')
    expect(template).toContain("'contato--antes': !montado")
    expect(estilo).toMatch(/@media \(max-width: 767px\)\s*\{[^}]*\.contato--antes \.contato-par\s*\{[^}]*display: none/)
  })

  test('botões «WhatsApp» e «E-mail», ícones escondidos do leitor de tela', () => {
    const barra = template.match(/<PortalBarraAcao[\s\S]*?<\/PortalBarraAcao>/)![0]
    expect(barra).toMatch(/class="contato-btn"[\s\S]*?WhatsApp/)
    expect(barra).toMatch(/class="contato-btn"[\s\S]*?E-mail/)
    expect(barra).toMatch(/aria-hidden="true"[^>]*><AppIcon name="wa"/)
    expect(barra).toMatch(/aria-hidden="true"[^>]*><AppIcon name="mail"/)
  })

  test('os botões vão num único filho que quebra linha quando não cabem (200% de zoom)', () => {
    const par = estilo.match(/\.contato-par\s*\{[^}]*\}/)![0]
    expect(par).toContain('flex-wrap: wrap')
    expect(par).toContain('width: 100%')
    const barra = template.match(/<PortalBarraAcao[\s\S]*?<\/PortalBarraAcao>/)![0]
    expect(barra).toMatch(/<div class="contato-par">[\s\S]*contato-btn[\s\S]*contato-btn[\s\S]*<\/div>\s*<\/PortalBarraAcao>/)
  })

  test('o botão é contornado, sem amarelo, com 48 px e flex: 1', () => {
    const btn = estilo.match(/\.contato-btn\s*\{[^}]*\}/)![0]
    expect(btn).not.toContain('--gestao-amarelo')
    expect(btn).toContain('border: 1.5px solid var(--line-controle)')
    expect(btn).not.toContain('#71717a')
    expect(btn).toContain('min-height: 48px')
    expect(btn).toMatch(/flex: 1 1 8em/)
    expect(btn).toContain('white-space: nowrap')
  })
})

describe('Solicitações', () => {
  const fonte = ler('app', 'pages', 'area-cliente', 'solicitacoes.vue')
  const sem = stripComments(fonte.replace(/<!--[\s\S]*?-->/g, ''))
  const template = sem.match(/<template>[\s\S]*<\/template>/)![0]

  test('textos do canvas, palavra por palavra', () => {
    expect(template).toContain('Pedidos são feitos direto com a imobiliária, pelo WhatsApp ou e-mail.')
    expect(template).toContain('Não é um chamado com número de protocolo: a imobiliária responde pelo mesmo canal.')
    expect(template).toContain('Mensagem pronta')
    expect(template).toContain('Vai junto no canal que você escolher. Dá para completar antes de enviar.')
    expect(template).toContain('Problema no imóvel? Registre com fotos')
    expect(template).toMatch(/Vistorias <span aria-hidden="true">›<\/span> Problemas no imóvel/)
  })

  test('«Como pedir» e a lista numerada saíram', () => {
    expect(template).not.toContain('Como pedir')
    expect(template).not.toContain('<ol')
  })

  test('a caixa «Mensagem pronta» só aparece com canal, pelo mesmo critério do PortalContato', () => {
    expect(sem).toContain('normalizeWhatsapp(')
    expect(sem).toMatch(/const temCanal = computed/)
    expect(template).toMatch(/v-if="temCanal"[^>]*>[\s\S]*?Mensagem pronta/)
    expect(template).toContain('{{ mensagem }}')
  })

  test('o atalho é NuxtLink para os problemas, com a query, sob mostraAtalhoDeProblema', () => {
    expect(template).toMatch(/<NuxtLink[^>]*v-if="mostraAtalho"|v-if="mostraAtalho"[^>]*<NuxtLink|<NuxtLink\s+v-if="mostraAtalho"/)
    expect(template).toContain(`:to="{ path: '/area-cliente/vistorias/problemas', query: route.query }"`)
    expect(template).toContain('aria-label="Problema no imóvel? Registre com fotos. Vistorias, Problemas no imóvel"')
    expect(sem).toMatch(/mostraAtalhoDeProblema\(\{[\s\S]*?selecionada\.value\?\.papel[\s\S]*?encerrada[\s\S]*?temVistorias/)
    expect(sem).toMatch(/itens\.value\.length > 0/)
  })

  test('o atalho é contornado com o token --line-controle e com alvo de 48 px', () => {
    const estilo = sem.match(/<style[\s\S]*<\/style>/)![0]
    expect(estilo).toContain('border: 1.5px solid var(--line-controle)')
    expect(estilo).not.toContain('#71717a')
    expect(estilo).toContain('min-height: 48px')
    expect(estilo).not.toContain('--gestao-amarelo')
  })

  test('os canais vão na barra, com a mesma mensagem de sempre', () => {
    expect(template).toContain('<PortalContato na-barra :mensagem="mensagem" />')
    expect(sem).toContain('`Olá! Tenho uma solicitação sobre a locação ${selecionada.value.id} (${selecionada.value.imovel}).`')
    expect(sem).toContain("'Olá! Tenho uma solicitação.'")
  })
})

describe('ajuda', () => {
  const fonte = ler('app', 'pages', 'area-cliente', 'ajuda.vue')
  const sem = stripComments(fonte.replace(/<!--[\s\S]*?-->/g, ''))
  const template = sem.match(/<template>[\s\S]*<\/template>/)![0]
  const estilo = sem.match(/<style[\s\S]*<\/style>/)![0]

  test('as quatro respostas citam os rótulos reais dos botões do Financeiro', () => {
    expect(fonte).toContain('No Financeiro, toque em «Já paguei: enviar comprovante» na cobrança e mande a foto ou o PDF. Ela fica «em conferência» até a imobiliária confirmar.')
    expect(fonte).toContain('No Financeiro, toque em «Boleto vencido? Pedir segunda via». A mensagem para a imobiliária já sai pronta, com o mês e o valor atualizado.')
    expect(fonte).toContain('Aparecem em Documentos só os arquivos que a imobiliária liberou para você. Boletos e comprovantes ficam no Financeiro. Se faltar algum, peça pelo contato abaixo.')
    expect(fonte).toContain('Toque no contrato no alto da tela, por exemplo «Apto 12 · Inquilino», e escolha outra locação ou outro papel (inquilino, proprietário ou fiador).')
    expect(fonte).not.toContain('Use o seletor no alto da tela')
  })

  test('os rótulos citados existem de fato nos botões do Financeiro', () => {
    // Ameaça: a Ajuda cita os rótulos entre «» e só era lida a si mesma; renomear o botão no Financeiro
    // deixava a Ajuda ensinando um botão que não existe, e nenhum teste caía.
    const financeiro = ler('app', 'components', 'portal', 'PortalCobrancaInquilino.vue')
    expect(financeiro).toContain('Já paguei: enviar comprovante')
    expect(financeiro).toContain('Boleto vencido? Pedir segunda via')
  })

  test('a linha «Fale com a …» some quando a imobiliária não tem canal', () => {
    expect(fonte).toContain("import { normalizeWhatsapp } from '~~/shared/utils/phone'")
    expect(sem).toMatch(/const temCanal = computed\(\(\) => Boolean\(normalizeWhatsapp\(tenant\.value\?\.whatsapp\) \|\| tenant\.value\?\.email\?\.trim\(\)\)\)/)
    expect(template).toMatch(/<p v-if="temCanal" class="aj-linha">Fale com a \{\{ nome \}\}\.<\/p>/)
  })

  test('summary de 48 px, sem marcador nativo, com seta aria-hidden que gira aberta', () => {
    expect(template).toMatch(/<span class="aj-seta" aria-hidden="true"/)
    expect(estilo).toMatch(/summary\s*\{[^}]*min-height: 48px/)
    expect(estilo).toContain('list-style: none')
    expect(estilo).toContain('::-webkit-details-marker')
    expect(estilo).toMatch(/\[open\][^{]*\.aj-seta\s*\{[^}]*rotate/)
  })

  test('prefers-reduced-motion tira a transição da seta', () => {
    expect(estilo).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*transition: none/)
  })

  test('contato: título, linha com o nome da imobiliária e os canais na barra', () => {
    expect(template).toContain('Ainda precisa de ajuda?')
    expect(template).toContain('Fale com a {{ nome }}.')
    expect(sem).toContain('tenant.value?.name')
    expect(sem).toContain("'imobiliária'")
    expect(template).toContain('<PortalContato na-barra />')
    expect(template).not.toContain(':mensagem')
  })

  test('resposta em --ink e texto secundário em --ink-soft', () => {
    expect(estilo).toMatch(/\.aj-item p\s*\{[^}]*color: var\(--ink\)/)
    expect(estilo).toContain('var(--ink-soft)')
  })
})
