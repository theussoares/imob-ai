<script setup lang="ts">
import { ABERTURA_MS } from '~~/shared/utils/portal-abertura'

/**
 * Abertura da Área do Cliente (spec 2026-12-02, «Abertura animada»): o traço de uma casa se desenha, a porta
 * abre com luz amarela, a marca da imobiliária sobe, e a luz da porta cresce em círculo e revela a tela.
 *
 * O palco é desenho, não conteúdo: fica em `aria-hidden`, e a tela por baixo já está carregando e legível
 * para o leitor de tela. Só o «Pular abertura» é acessível, porque é a única coisa ali que se usa.
 *
 * As animações são CSS e só o RELÓGIO é JavaScript (quando sair, quando sumir): CSS anda no compositor e não
 * engasga enquanto a hidratação e a busca da locação ocupam a thread principal, que é exatamente o momento
 * em que a abertura toca.
 */
defineProps<{ nome: string; logo: string | null }>()

const { fase } = usePortalAbertura()
const raiz = ref<HTMLElement | null>(null)
const porta = ref<SVGRectElement | null>(null)
const rapido = ref(false)
let relogios: number[] = []

function limparRelogios() {
  relogios.forEach((r) => window.clearTimeout(r))
  relogios = []
}

function sair(ms: number) {
  limparRelogios()
  fase.value = 'saindo'
  relogios.push(window.setTimeout(() => { fase.value = 'feita' }, ms))
}

function pular() {
  if (fase.value === 'feita' || rapido.value) return
  rapido.value = true
  sair(ABERTURA_MS.saidaRapida)
}

/**
 * O círculo de luz nasce na porta, não no centro da tela: é a porta que «abre» a Área do Cliente. A posição
 * só existe depois do layout, por isso vai como variável CSS medida aqui; sem ela, o CSS cai no centro.
 */
function posicionarLuz() {
  const r = porta.value?.getBoundingClientRect()
  if (!r || !raiz.value) return
  raiz.value.style.setProperty('--ab-x', `${Math.round(r.left + r.width / 2)}px`)
  raiz.value.style.setProperty('--ab-y', `${Math.round(r.top + r.height / 2)}px`)
}

function tecla() {
  pular()
}

onMounted(() => {
  if (fase.value !== 'pendente') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    fase.value = 'feita'
    return
  }
  posicionarLuz()
  fase.value = 'tocando'
  relogios.push(window.setTimeout(() => sair(ABERTURA_MS.saida), ABERTURA_MS.inicioSaida))
  window.addEventListener('keydown', tecla)
})

onBeforeUnmount(() => {
  limparRelogios()
  window.removeEventListener('keydown', tecla)
})

watch(fase, (f) => {
  if (f === 'feita') window.removeEventListener('keydown', tecla)
  if (f === 'pendente') rapido.value = false
})
</script>

<template>
  <div
    v-if="fase !== 'feita'"
    ref="raiz"
    :class="['ab', { 'ab-rodando': fase !== 'pendente', 'ab-saindo': fase === 'saindo', 'ab-rapido': rapido }]"
    data-testid="abertura"
    @click="pular"
  >
    <div class="ab-palco" aria-hidden="true">
      <svg class="ab-casa" viewBox="0 0 160 140" fill="none">
        <defs>
          <radialGradient id="ab-brilho-g" cx="50%" cy="50%" r="50%">
            <stop offset="0" stop-color="#facc15" stop-opacity="0.55" />
            <stop offset="1" stop-color="#facc15" stop-opacity="0" />
          </radialGradient>
        </defs>
        <circle class="ab-brilho" cx="80" cy="108" r="64" fill="url(#ab-brilho-g)" />
        <path class="ab-traco ab-chao" d="M10 128h140" pathLength="1" />
        <path class="ab-traco ab-telhado" d="M18 66 80 16l62 50" pathLength="1" />
        <path class="ab-traco ab-paredes" d="M32 56v72h96V56" pathLength="1" />
        <rect class="ab-janela" x="102" y="74" width="14" height="14" rx="2" />
        <rect ref="porta" class="ab-luz" x="66" y="84" width="28" height="44" />
        <rect class="ab-porta" x="66" y="84" width="28" height="44" />
        <path class="ab-traco ab-batente" d="M66 128V84h28v44" pathLength="1" />
      </svg>

      <span v-if="logo" class="ab-marca ab-placa"><img :src="logo" alt="" /></span>
      <b v-else class="ab-marca ab-nome">{{ nome }}</b>
      <p class="ab-olho"><span />Sua área do cliente</p>
    </div>

    <button type="button" class="ab-pular" @click.stop="pular">Pular abertura</button>
  </div>
</template>

<style scoped>
/*
 * ⚠️ Os tempos daqui (delays de 0 a 1250 ms) andam junto com `ABERTURA_MS` em shared/utils/portal-abertura.ts:
 * a saída começa pelo relógio do JavaScript, e um desenho mais longo que `inicioSaida` seria cortado no meio.
 *
 * Palco sempre escuro, sem seguir o tema: no tema escuro um palco claro seria um clarão, e no claro o
 * contraste da luz amarela some (spec, «Abertura animada»).
 */
@property --ab-r {
  syntax: '<length>';
  inherits: false;
  initial-value: 0px;
}

.ab {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  background: #0d0d0d;
  color: #f4f4f5;
  cursor: pointer;
  /*
   * Rede de segurança: sem JavaScript (erro de hidratação, script bloqueado) a classe `ab-rodando` nunca
   * entra, e o palco sumiria só pelo relógio do JS. Aqui ele some sozinho em 5 s.
   */
  animation: ab-seguranca 0.3s ease 5s forwards;
}
.ab.ab-rodando {
  animation: none;
}
@keyframes ab-seguranca {
  to {
    opacity: 0;
    visibility: hidden;
  }
}

.ab-palco {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  padding: 24px;
  transform-origin: 50% 40%;
}
.ab-casa {
  width: min(46vw, 200px);
  height: auto;
  overflow: visible;
}

/* Traço que se desenha: com `pathLength="1"`, o dash de 1 cobre o caminho inteiro, em qualquer tamanho. */
.ab-traco {
  stroke: currentColor;
  stroke-width: 3.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
}
.ab-rodando .ab-telhado { animation: ab-traca 0.45s cubic-bezier(0.65, 0, 0.35, 1) forwards; }
.ab-rodando .ab-paredes { animation: ab-traca 0.45s cubic-bezier(0.65, 0, 0.35, 1) 0.15s forwards; }
.ab-rodando .ab-chao { animation: ab-traca 0.5s cubic-bezier(0.65, 0, 0.35, 1) 0.25s forwards; }
.ab-rodando .ab-batente { animation: ab-traca 0.25s ease-out 0.4s forwards; }
@keyframes ab-traca {
  to { stroke-dashoffset: 0; }
}

/* A porta fecha a luz; ao abrir, gira para dentro (achatada pela dobradiça da esquerda) e a luz aparece. */
.ab-luz {
  fill: #facc15;
  opacity: 0;
}
.ab-porta {
  fill: #1c1c1c;
  opacity: 0;
  transform-box: fill-box;
  transform-origin: 0 50%;
}
.ab-rodando .ab-luz { animation: ab-acende 0.25s ease-out 0.65s forwards; }
.ab-rodando .ab-porta { animation: ab-porta 0.55s cubic-bezier(0.3, 0, 0.2, 1) 0.4s forwards; }
@keyframes ab-acende {
  to { opacity: 1; }
}
@keyframes ab-porta {
  0% { opacity: 0; transform: scaleX(1); }
  35% { opacity: 1; transform: scaleX(1); }
  100% { opacity: 1; transform: scaleX(0.14); fill: #3a3a3a; }
}

.ab-brilho {
  opacity: 0;
  transform-box: fill-box;
  transform-origin: 50% 50%;
}
.ab-rodando .ab-brilho { animation: ab-brilha 0.6s ease-out 0.7s forwards; }
@keyframes ab-brilha {
  from { opacity: 0; transform: scale(0.4); }
  to { opacity: 1; transform: scale(1); }
}

/* A janela acende depois da porta: alguém em casa. Detalhe pequeno, mas é o que tira a cara de ícone. */
.ab-janela {
  fill: transparent;
  stroke: currentColor;
  stroke-width: 2.5;
  opacity: 0;
}
.ab-rodando .ab-janela { animation: ab-janela 0.4s ease-out 0.55s forwards; }
@keyframes ab-janela {
  0% { opacity: 0; }
  50% { opacity: 1; fill: transparent; }
  100% { opacity: 1; fill: #facc15; }
}

.ab-marca {
  opacity: 0;
}
.ab-rodando .ab-marca { animation: ab-sobe 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) 0.75s forwards; }
/* Logo de imobiliária costuma ser escuro sobre transparente: sobre o preto ele sumiria. */
.ab-placa {
  display: grid;
  place-items: center;
  padding: 10px 18px;
  border-radius: 12px;
  background: #fff;
}
.ab-placa img {
  display: block;
  max-width: min(60vw, 220px);
  max-height: 56px;
  object-fit: contain;
}
.ab-nome {
  max-width: 80vw;
  font-size: clamp(22px, 5vw, 30px);
  font-weight: 800;
  letter-spacing: -0.01em;
  text-align: center;
}
@keyframes ab-sobe {
  from { opacity: 0; transform: translateY(10px); filter: blur(6px); }
  to { opacity: 1; transform: none; filter: none; }
}

.ab-olho {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.4em;
  text-transform: uppercase;
  color: #a1a1aa;
  opacity: 0;
}
.ab-olho span {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #facc15;
}
.ab-rodando .ab-olho { animation: ab-olho 0.5s ease-out 0.9s forwards; }
@keyframes ab-olho {
  to { opacity: 1; letter-spacing: 0.18em; }
}

/*
 * A saída: um buraco redondo nasce na porta e cresce até a tela inteira, e o palco avança um pouco, como
 * quem entra. Sem `@property` (navegador antigo) o raio não anima; o esmaecimento do fim cobre esse caso.
 *
 * Seletor com `.ab.ab-rodando`: precisa vencer o `animation: none` que desliga a rede de segurança acima.
 */
.ab.ab-rodando.ab-saindo {
  -webkit-mask-image: radial-gradient(circle at var(--ab-x, 50%) var(--ab-y, 50%), transparent var(--ab-r), #000 calc(var(--ab-r) + 1px));
  mask-image: radial-gradient(circle at var(--ab-x, 50%) var(--ab-y, 50%), transparent var(--ab-r), #000 calc(var(--ab-r) + 1px));
  animation: ab-abre 0.6s cubic-bezier(0.6, 0, 0.8, 0.45) forwards;
  pointer-events: none;
}
.ab-saindo .ab-palco { animation: ab-avanca 0.6s cubic-bezier(0.5, 0, 0.75, 0) forwards; }
.ab.ab-rodando.ab-rapido.ab-saindo,
.ab-rapido.ab-saindo .ab-palco {
  animation-duration: 0.26s;
}
@keyframes ab-abre {
  70% { opacity: 1; }
  100% { --ab-r: 150vmax; opacity: 0; }
}
@keyframes ab-avanca {
  to { transform: scale(1.12); opacity: 0; }
}

.ab-pular {
  position: absolute;
  right: 16px;
  bottom: max(16px, env(safe-area-inset-bottom));
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid #3f3f46;
  border-radius: 999px;
  background: transparent;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  color: #d4d4d8;
  cursor: pointer;
}
.ab-pular:hover {
  border-color: #71717a;
}
.ab-pular:focus-visible {
  outline: 2px solid #facc15;
  outline-offset: 2px;
}

/* Quem pede menos movimento não vê abertura nenhuma — nem no quadro do servidor, antes do JavaScript. */
@media (prefers-reduced-motion: reduce) {
  .ab {
    display: none;
  }
}
</style>
