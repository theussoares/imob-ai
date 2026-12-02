/**
 * Preferência de tema (claro/escuro/sistema) do painel de gestão e da Área do Cliente.
 *
 * Fica no `shared/` porque três lugares precisam da MESMA chave e do MESMO critério: `useGestaoTema`
 * (alterna o tema), o esqueleto do /gestao (`server/utils/gestao-splash.ts`) e o layout do portal, que
 * renderiza no servidor. Cada um com a sua cópia do `try{…}` era a forma de o claro e o escuro
 * divergirem entre as duas telas sem ninguém notar.
 *
 * O script é uma STRING, e não uma função, de propósito: ele roda no `<head>`, antes do primeiro quadro
 * e antes de qualquer JavaScript do app, que é o que impede o clarão branco ao recarregar no tema
 * escuro. Alternativa descartada: aplicar a classe no `onMounted` — o HTML já veio pintado de claro, e o
 * escuro entrava depois, piscando. Cookie também ficou de fora: o servidor não precisa saber o tema, e um
 * cookie a mais entraria na política de privacidade sem ganho.
 *
 * O `try` cobre o armazenamento bloqueado (navegação privada, política do navegador): sem ele o script
 * lançaria antes de pintar e a página ficaria sem tema nenhum.
 */
export const CHAVE_TEMA_GESTAO = 'gestao_tema'

export const SCRIPT_TEMA_GESTAO = `try{var t=localStorage.getItem('${CHAVE_TEMA_GESTAO}');if(t==='escuro'||(t!=='claro'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('gestao-escuro')}catch(e){}`
