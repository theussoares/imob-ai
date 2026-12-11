<script setup lang="ts">
import { ROTULO_PAPEL } from '~~/shared/models/portal-gestao'
import { SCRIPT_TEMA_GESTAO } from '~~/shared/tema-gestao'
import { faixaDoPortal, linhasDaEncerrada, TEXTO_SEM_CONEXAO } from '~~/shared/utils/portal-estados'
import {
  ICONE_DOCUMENTOS, ICONE_FINANCEIRO, ICONE_IMOVEL, ICONE_SOLICITACOES, ICONE_VISAO_GERAL, ICONE_VISTORIAS,
} from '~~/shared/utils/portal-navegacao'
import type { ItemMenuPortal } from '~/components/portal/PortalMenu.vue'

/**
 * Layout da Área do Cliente.
 *
 * Veste o tema do /gestao (`.gestao-tema`: preto, amarelo e cinza, com claro e escuro) e o logo da
 * imobiliária, e NÃO a identidade Moradi que este layout tinha. A decisão mudou porque o portal passou a
 * ser a vitrine do que a imobiliária faz no /gestao: quem aluga e quem aloca o imóvel vê, do lado do
 * cliente, as mesmas cores e o mesmo tema escuro que a equipe usa lá, em vez de uma terceira paleta.
 * Alternativa descartada: o `--brand` de cada tenant, que o `app.vue` injeta no site público. O botão
 * principal mudava de contraste a cada imobiliária (verde-escuro numa, coral noutra) e nenhum tema foi
 * desenhado para esta tela; o painel já resolveu isso com paleta fixa. A imobiliária continua
 * reconhecível pelo logo no menu e pelo nome no rodapé.
 *
 * O tema certo no PRIMEIRO quadro: o portal renderiza no servidor, que não sabe a preferência (ela está
 * no `localStorage`, não em cookie). `SCRIPT_TEMA_GESTAO` entra no `<head>` e roda antes da pintura; só
 * então o JavaScript do app assume (`useGestaoTema().iniciar()`). Sem o script, quem escolheu o escuro
 * levava um clarão branco a cada recarregada.
 *
 * Deliberadamente sem o header do site público: quem está aqui veio para resolver uma coisa, e o menu de
 * imóveis à venda não é ela. O CSS do tema já chega por `layers/gestao`, para todas as páginas.
 */
// `viewport-fit=cover` só aqui: sem ele o iOS resolve `env(safe-area-inset-*)` como 0 e o `.dock` ficaria
// sob a barra do indicador inicial. Alternativa descartada: pôr no `nuxt.config.ts`, que vale para o site
// todo; o site público não trata os recuos e passaria a desenhar sob o notch. O Nuxt deduplica `meta` por
// `name`, então este sobrepõe o global só nas páginas do portal. Com ele em paisagem a página também
// desenha sob as laterais: os quatro recuos (topo, pé, esquerda, direita) são tratados abaixo e, na esquerda do menu lateral, em `PortalMenu`.
useHead({
  meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' }],
  script: [{ innerHTML: SCRIPT_TEMA_GESTAO, tagPosition: 'head' }],
})

const route = useRoute()
const tenant = useTenant()
const { user, init, signOut } = usePortalAuth()
const { expired, reconnect } = usePortalSessionExpired()
const conexao = usePortalConexao()
const bloqueada = usePortalBloqueada()
const troca = usePortalTrocaContrato()
const { name: builtByName, link: builtByLink } = useBuiltBy()
const tema = useGestaoTema()
const { selecionada, detalhe, carregarDetalhe, recarregar, limpar, erro } = usePortalLocacao()
const abertura = usePortalAbertura()

// A abertura só toca na chegada do convite (`definir-senha` leva a `?bemvindo=1`). Quem volta pelo link do
// boleto pela décima vez não espera 1,8 s por um efeito. Alternativa descartada: lembrar «já viu» em
// localStorage/cookie, que poria uma marca nova no navegador e pediria revisão da política de privacidade;
// a URL não grava nada. Constante, não `computed`: o «Entendi» do cartão de boas-vindas tira o parâmetro da
// URL, e a abertura não pode sumir no meio da animação por isso. Sem abertura, `fase` fica `pendente` e a
// entrada animada do Início não roda: a tela aparece direto.
const comAbertura = route.query.bemvindo === '1'

const vistorias = usePortalVistorias()

// Uma faixa por vez, decidida em `faixaDoPortal`. Alternativa descartada: três `v-if` independentes, que
// empilhavam «sem conexão» sobre a sessão caída e a recarga que falhou por falta de rede.
const faixa = computed(() => faixaDoPortal({
  online: conexao.online.value,
  expirada: expired.value,
  erroComDetalhe: Boolean(erro.value && detalhe.value),
}))

// O dock fica `position: fixed` e sai do fluxo; sem reservar a altura dele o fim da página ficaria
// escondido atrás. A altura muda (barra de ação aparece, safe-area, fonte maior), então é medida e não
// fixada em px. Alternativa descartada: `padding-bottom` constante, que sobra ou falta conforme a página.
const raiz = ref<HTMLElement | null>(null)
const dock = ref<HTMLElement | null>(null)
// `border-box` porque o padrão (content-box) ignora o padding: uma mudança só no safe-area inferior (que é
// padding do dock) não disparava a medição e o recuo ficava defasado.
useResizeObserver(dock, ([entrada]) => {
  const h = entrada?.target instanceof HTMLElement ? entrada.target.offsetHeight : 0
  raiz.value?.style.setProperty('--portal-dock-h', `${h}px`)
}, { box: 'border-box' })

// Ícones de linha (24x24, traço), no mesmo estilo do menu do painel.
const ITENS_BASE: readonly ItemMenuPortal[] = [
  { rota: '/area-cliente', rotulo: 'Visão geral', icone: ICONE_VISAO_GERAL },
  { rota: '/area-cliente/imovel', rotulo: 'Meu imóvel', icone: ICONE_IMOVEL },
  { rota: '/area-cliente/financeiro', rotulo: 'Financeiro', icone: ICONE_FINANCEIRO },
  { rota: '/area-cliente/documentos', rotulo: 'Documentos', icone: ICONE_DOCUMENTOS },
  { rota: '/area-cliente/solicitacoes', rotulo: 'Solicitações', icone: ICONE_SOLICITACOES },
]
const ITEM_VISTORIAS: ItemMenuPortal = {
  rota: '/area-cliente/vistorias',
  rotulo: 'Vistorias',
  icone: ICONE_VISTORIAS,
}
// Vistorias só com laudo publicado para este papel (ver `usePortalVistorias`): com a flag desligada, um item que
// leva a «não encontrada» ensinaria o cliente a desconfiar do menu. Fica depois de Documentos, onde o laudo
// morava antes do módulo.
const ITENS = computed<readonly ItemMenuPortal[]>(() =>
  vistorias.itens.value.length ? [...ITENS_BASE.slice(0, 4), ITEM_VISTORIAS, ...ITENS_BASE.slice(4)] : ITENS_BASE,
)
const TEMAS = [
  { v: 'sistema', r: 'Sistema' },
  { v: 'claro', r: 'Claro' },
  { v: 'escuro', r: 'Escuro' },
] as const

const secao = computed(() => {
  const achada = [...ITENS_BASE, ITEM_VISTORIAS].reverse().find((i) => (i.rota === '/area-cliente' ? route.path === i.rota : route.path.startsWith(i.rota)))
  return achada?.rotulo ?? (route.path.startsWith('/area-cliente/ajuda') ? 'Ajuda' : '')
})

const menuAvatar = ref(false)
watch(() => route.fullPath, () => { menuAvatar.value = false })

const inicial = computed(() => (user.value?.email || '?').slice(0, 1).toUpperCase())

async function sair() {
  menuAvatar.value = false
  await signOut()
  limpar()
  vistorias.limpar()
  abertura.reiniciar()
  await navigateTo('/area-cliente/login')
}

function teclas(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  menuAvatar.value = false
}

// A leitura de `navigator.onLine` só acontece aqui (ver `usePortalConexao`), para não divergir do HTML do servidor.
let desligarConexao: (() => void) | null = null
onMounted(async () => {
  tema.iniciar()
  desligarConexao = conexao.iniciar()
  document.addEventListener('keydown', teclas)
  if (user.value === null) await init()
  if (user.value) await recarregar()
})
// Sair do layout (para o login) zera o estado, para o próximo a entrar no mesmo aparelho não ver as
// locações de quem saiu.
onBeforeUnmount(() => {
  desligarConexao?.()
  document.removeEventListener('keydown', teclas)
  limpar()
  vistorias.limpar()
  // A bandeira da folha «Trocar contrato» é `useState` e sobrevive ao layout: aberta aqui, a folha abriria
  // sozinha no próximo login.
  troca.aberta.value = false
})

// Trocar locação ou papel (menu, URL colada, botão voltar) muda a chave; o detalhe acompanha. A carga
// inicial também passa por aqui e é aproveitada pelo `recarregar`, que está no ar com a mesma chave.
watch(
  () => (selecionada.value ? `${selecionada.value.id}:${selecionada.value.papel}` : ''),
  (chave) => {
    if (!chave) return
    void carregarDetalhe()
    void vistorias.carregar()
  },
)
</script>

<template>
  <div ref="raiz" class="gestao-tema portal">
    <a href="#portal-conteudo" class="portal-pular">Ir para o conteúdo</a>

    <!-- Depois do «Ir para o conteúdo» no DOM, para ele continuar o primeiro Tab; por cima de tudo na tela. -->
    <PortalAbertura v-if="comAbertura" :nome="tenant?.name || 'Área do Cliente'" :logo="tenant?.logoUrl ?? null" />

    <PortalMenu :itens="ITENS" />

    <div class="portal-corpo">
      <header class="portal-top">
        <!-- Abaixo de 640 px o caminho inteiro não cabe ao lado do sino e do avatar (no mockup ele
             encavalava os três): some o «Área do cliente ›» e fica só o nome da seção. -->
        <nav class="portal-trilha" aria-label="Você está em">
          <span class="portal-trilha-raiz">Área do cliente</span>
          <span class="portal-trilha-sep" aria-hidden="true">›</span>
          <b>{{ secao || 'Área do cliente' }}</b>
        </nav>

        <PortalTrocaContrato />

        <div class="portal-top-acoes">
          <PortalSino v-if="detalhe" :atividades="detalhe.atividades" :locacao-id="detalhe.id" />

          <div v-if="user" class="portal-avatar-area">
            <button
              type="button"
              class="portal-avatar"
              aria-haspopup="menu"
              :aria-expanded="menuAvatar"
              data-testid="menu-avatar"
              @click="menuAvatar = !menuAvatar"
            >
              <span class="portal-avatar-ic" aria-hidden="true">{{ inicial }}</span>
              <span class="portal-avatar-txt">
                <strong>{{ user.email }}</strong>
                <small>{{ selecionada ? ROTULO_PAPEL[selecionada.papel] : 'Cliente' }}</small>
              </span>
            </button>
            <div v-if="menuAvatar" role="menu" class="portal-avatar-menu">
              <div role="group" aria-label="Tema" class="portal-temas" data-testid="tema">
                <button
                  v-for="t in TEMAS"
                  :key="t.v"
                  type="button"
                  :class="{ ligado: tema.preferencia.value === t.v }"
                  :aria-pressed="tema.preferencia.value === t.v"
                  :data-testid="`tema-${t.v}`"
                  @click="tema.definir(t.v)"
                >
                  {{ t.r }}
                </button>
              </div>
              <button type="button" role="menuitem" class="portal-sair" data-testid="sair" @click="sair">Sair</button>
            </div>
            <div v-if="menuAvatar" class="portal-fora" aria-hidden="true" @click="menuAvatar = false" />
          </div>
        </div>
      </header>

      <!--
        O aviso de sessão caída fica FORA do slot: ele precisa aparecer em
        qualquer tela do portal, e some junto com a sessão que o causou.
        O de erro só aparece com o detalhe na tela (uma recarga que falhou
        depois de um envio): sem detalhe, a própria página mostra «Não foi
        possível carregar» com o botão, e dois «Tentar de novo» confundiam.
        Só o botão da faixa de sessão (`.aviso-entrar`) some no celular: a ação vai para `.barra-sessao`, no pé,
        onde o polegar alcança, e a faixa fica com o texto e `role="alert"`. As outras duas mantêm o botão.
      -->
      <!--
        A região viva existe sempre e só o texto muda: um `role="status"` inserido já com texto costuma não ser
        anunciado. Alternativa descartada: `v-if` na própria faixa, que é o que fazia o leitor de tela perder o aviso.
        A faixa visível fica `aria-hidden` para a frase não ser lida duas vezes.
      -->
      <div class="portal-sr" role="status">{{ faixa === 'sem-conexao' ? TEXTO_SEM_CONEXAO : '' }}</div>
      <div v-if="faixa === 'sem-conexao'" class="portal-aviso" aria-hidden="true">
        <span>{{ TEXTO_SEM_CONEXAO }}</span>
      </div>
      <div v-else-if="faixa === 'sessao'" class="portal-aviso" role="alert">
        <span>Sua sessão expirou. Entre novamente para continuar.</span>
        <button type="button" class="aviso-entrar" @click="reconnect(route.fullPath)">Entrar de novo</button>
      </div>
      <div v-else-if="faixa === 'recarga'" class="portal-aviso portal-aviso-recarga" role="alert">
        <span class="aviso-icone" aria-hidden="true">!</span>
        <div class="aviso-texto">
          <b>Não foi possível atualizar.</b>
          <span>{{ erro }}</span>
        </div>
        <button type="button" class="aviso-tentar" @click="recarregar">Tentar de novo</button>
      </div>

      <!--
        Independente da cadeia acima: a locação pode estar encerrada e sem rede ao mesmo tempo. Mora no layout
        porque cada página tinha a sua versão (caixa cinza, borda, só texto) e as de Documentos e Imóvel não
        tinham nenhuma. Alternativa descartada: um componente chamado por cada página, que repete o erro de
        esquecer uma. Lê só `vistorias.itens`, já carregado aqui pelo watch da locação: não abre pedido novo.
      -->
      <div v-if="detalhe?.encerrada" class="portal-encerrada" role="status">
        <p v-for="linha in linhasDaEncerrada(detalhe.papel, vistorias.itens.value, detalhe.disponivelAte)" :key="linha">{{ linha }}</p>
      </div>

      <main id="portal-conteudo" class="portal-main" tabindex="-1">
        <slot />
      </main>

      <footer class="portal-foot">
        <p>
          <template v-if="tenant?.name">{{ tenant.name }} · </template>Desenvolvido pela
          <a v-if="builtByLink" :href="builtByLink" target="_blank" rel="noopener noreferrer">{{ builtByName }}</a>
          <b v-else>{{ builtByName }}</b>
        </p>
      </footer>
    </div>

    <!-- No celular, fixo no pé: a ação da página (`PortalBarraAcao`, teleportada) em cima e as abas
         embaixo. Fora do celular é `display: contents`, sem caixa nenhuma. -->
    <div ref="dock" class="dock">
      <div v-if="faixa === 'sessao'" class="barra-sessao" role="region" aria-label="Sessão expirada">
        <button type="button" @click="reconnect(route.fullPath)">Entrar de novo</button>
      </div>
      <!-- `v-show`, e não `v-if`: este é o alvo do Teleport das páginas. Desmontá-lo quebraria o teleporte, e
           a ação da página não voltaria depois do login sem recarregar. -->
      <div id="portal-acao" v-show="!bloqueada" />
      <PortalAbas :papel="selecionada?.papel ?? null" :tem-vistorias="vistorias.itens.value.length > 0" />
    </div>
  </div>
</template>

<style scoped>
.portal {
  display: flex;
  min-height: 100dvh;
  background: var(--surface);
  color: var(--ink);
  font-size: var(--fs-ui);
}
.portal-pular {
  position: absolute;
  top: 8px;
  left: -999px;
  z-index: 60;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--paper);
}
.portal-pular:focus {
  left: 8px;
}
.portal-corpo {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
.portal-top {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  /* Com `viewport-fit=cover` a barra pode ir para baixo do notch em paisagem ou app instalado. */
  padding-top: max(10px, env(safe-area-inset-top));
  padding-left: max(16px, env(safe-area-inset-left));
  padding-right: max(16px, env(safe-area-inset-right));
  border-bottom: 1px solid var(--line);
  background: var(--paper);
}
.portal-avatar:focus-visible,
.portal-temas button:focus-visible,
.portal-sair:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.portal-trilha {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}
.portal-trilha b {
  overflow: hidden;
  text-overflow: ellipsis;
}
.portal-trilha-raiz,
.portal-trilha-sep {
  color: var(--ink-soft);
}
.portal-top-acoes {
  display: flex;
  align-items: center;
  flex: none;
  gap: 10px;
  margin-left: auto;
}
.portal-avatar-area {
  position: relative;
}
.portal-avatar {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 3px 12px 3px 3px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--paper);
  color: var(--ink);
  cursor: pointer;
}
.portal-avatar:hover {
  background: var(--brand-ghost);
}
.portal-avatar-ic {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--brand);
  color: var(--on-brand);
  font-weight: 700;
}
.portal-avatar-txt {
  display: flex;
  flex-direction: column;
  max-width: 180px;
  text-align: left;
  line-height: 1.2;
}
.portal-avatar-txt strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.portal-avatar-txt small {
  color: var(--ink-soft);
}
.portal-avatar-menu {
  position: absolute;
  right: 0;
  z-index: 45;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 232px;
  margin-top: 8px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  box-shadow: 0 8px 24px rgba(20, 22, 26, 0.16);
}
.portal-fora {
  position: fixed;
  inset: 0;
  z-index: 44;
}
.portal-temas {
  display: flex;
  gap: 4px;
}
.portal-temas button {
  flex: 1;
  min-height: 40px;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: transparent;
  color: var(--ink-soft);
  font-size: var(--fs-caption);
  font-weight: 600;
  cursor: pointer;
}
.portal-temas button.ligado {
  border-color: var(--brand);
  background: var(--brand);
  color: var(--on-brand);
}
.portal-sair {
  min-height: 44px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ink);
  text-align: left;
  padding: 0 10px;
  font-weight: 600;
  cursor: pointer;
}
.portal-sair:hover {
  background: var(--surface);
}
/* Fora da tela, mas lida: é a região viva do «Sem conexão». `nowrap` para o quadro de 1px não partir a frase. */
.portal-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  white-space: nowrap;
  clip: rect(0 0 0 0);
  border: 0;
}
.portal-aviso {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  padding-left: max(16px, env(safe-area-inset-left));
  padding-right: max(16px, env(safe-area-inset-right));
  background: var(--brand-ghost);
  border-bottom: 1px solid var(--line-2);
  font-size: var(--fs-label);
}
.portal-aviso button {
  min-height: 36px;
  border: 0;
  border-radius: 8px;
  background: var(--brand);
  color: var(--on-brand);
  padding: 0 12px;
  font-size: var(--fs-label);
  font-weight: 600;
  cursor: pointer;
}
/* Contorno, e não o fundo da marca: a tela por baixo já tem o seu botão principal, e dois cheios brigam. */
.portal-aviso .aviso-tentar {
  min-height: 44px;
  border: 1px solid var(--ink);
  background: transparent;
  color: var(--ink);
}
.aviso-texto {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}
.aviso-icone {
  font-weight: 700;
}
.portal-encerrada {
  padding: 10px 16px;
  padding-left: max(16px, env(safe-area-inset-left));
  padding-right: max(16px, env(safe-area-inset-right));
  background: var(--surface);
  border-bottom: 1px solid var(--line-2);
  color: var(--ink-soft);
  font-size: var(--fs-label);
}
.portal-encerrada p {
  margin: 0;
}
.portal-encerrada p + p {
  margin-top: 4px;
}
/* Fora do celular a barra do pé não existe: o botão fica na faixa. */
.barra-sessao {
  display: none;
}
.portal-main {
  flex: 1;
  width: 100%;
  max-width: 1100px;
  margin: 0 auto;
  padding: 24px 28px 48px;
  padding-left: max(28px, env(safe-area-inset-left));
  padding-right: max(28px, env(safe-area-inset-right));
  outline: none;
}
.portal-foot {
  padding: 18px 16px 26px;
  padding-left: max(16px, env(safe-area-inset-left));
  padding-right: max(16px, env(safe-area-inset-right));
  text-align: center;
  font-size: var(--fs-caption);
  color: var(--ink-soft);
  border-top: 1px solid var(--line);
}
.portal-foot p {
  margin: 0;
}
.portal-foot a,
.portal-foot b {
  font-weight: 700;
  color: var(--ink);
}
.portal-foot a {
  text-decoration: underline;
  text-decoration-color: var(--gestao-amarelo);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
}

.dock {
  display: contents;
}

/* Os pontos de corte são `max-width`, e a base é a tela larga: `test/shared/portal-mobile.test.ts` proíbe
   `min-width` com px neste arquivo (a regra existe para o elemento que trava a tela, e não distingue
   media query). O de 768 px é o mesmo de `PortalMenu`, que some abaixo dele (no celular quem navega são as abas). */
@media (max-width: 767px) {
  /* O recuo do dock fica no contêiner que envolve o conteúdo e o rodapé: no `.portal-main` o rodapé, que vem
     depois, ficava sempre escondido atrás das abas. */
  .portal-corpo {
    padding-bottom: var(--portal-dock-h, 0px);
  }
  .aviso-entrar {
    display: none;
  }
  /* Mesmo acabamento da `.barra-acao` de `PortalBarraAcao` (padding, borda de cima, fundo). */
  .barra-sessao {
    display: block;
    padding: 10px 16px;
    border-top: 1px solid var(--line);
    background: var(--paper);
  }
  .barra-sessao button {
    width: 100%;
    min-height: 48px;
    border: 0;
    border-radius: 10px;
    background: var(--gestao-amarelo);
    color: #17171a;
    font-size: var(--fs-ui);
    font-weight: 700;
    cursor: pointer;
  }
  .portal-main {
    padding: 20px 16px 40px;
    padding-left: max(16px, env(safe-area-inset-left));
    padding-right: max(16px, env(safe-area-inset-right));
  }
  /* Regra para os botões que as páginas põem na barra de ação: é aqui, e só aqui, que o amarelo da marca
     aparece no celular. O CSS não impede nada; quem põe o botão é que cumpre. */
  .dock {
    display: block;
    position: fixed;
    inset: auto 0 0;
    z-index: 30;
    /* Os recuos ficam no próprio dock, que corre de borda a borda; a barra e as abas dentro dele têm o
       padding delas e já começam depois do recuo. */
    padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    background: var(--paper);
  }
  /* A 375px a trilha, o botão de trocar contrato e o sino não cabem juntos; as páginas têm o próprio h1, então
     a trilha fica só para leitor de tela (não `display: none`, que a tiraria da árvore de acessibilidade). */
  .portal-top:has(.troca) .portal-trilha {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
    border: 0;
  }
}
/* A4 (~718 px) cai no corte de 767 px e imprimiria a barra de abas fixa por cima do conteúdo. */
@media print {
  .dock {
    display: none;
  }
  .portal-corpo {
    padding-bottom: 0;
  }
}
@media (max-width: 639px) {
  .portal-avatar-txt,
  .portal-trilha-raiz,
  .portal-trilha-sep {
    display: none;
  }
}
/* Par do corte de 340 px do `PortalTrocaContrato` (em `em` pelo mesmo motivo de lá): deixa o botão de trocar
   contrato ocupar a linha de cima. */
@media (max-width: 21.1875em) {
  .portal-top {
    flex-wrap: wrap;
    row-gap: 8px;
  }
}
</style>
