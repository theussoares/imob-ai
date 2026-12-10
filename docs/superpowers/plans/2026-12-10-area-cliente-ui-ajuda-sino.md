# Área do Cliente, fatia 8: Ajuda, Solicitações e sino — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** As três telas de apoio da Área do Cliente como aprovadas no canvas.
- **Sino:** em folha inferior, no lugar do painel solto. As novas levam «Nova» em texto, e as datas são relativas.
- **Solicitações:** a página diz o que é (não há chamado), mostra a mensagem pronta e põe os canais na barra do pé.
- **Ajuda:** respostas com os rótulos novos dos botões, `<details>` de 48 px com seta, e contato na barra.

**Architecture:**
- Regras puras em dois arquivos novos de `shared/utils/`, testados em Node:
  - `portal-sino.ts`: data relativa, competência por extenso no texto da atividade, rótulo do botão e frase das novas.
  - `portal-contato.ts`: o `mailto:` com a mensagem, e quando mostrar o atalho «Problema no imóvel».
- O sino passa a usar `GestaoFolha` (`<dialog>` nativo), como as folhas «Mais» e «Trocar contrato». O «visto» continua só no `localStorage` (`portal_atividades_vistas`), sem mudança.
- `PortalContato` ganha a variante `na-barra`, com dois botões contornados dentro de `PortalBarraAcao`. Solicitações e Ajuda usam essa variante; o estado «Nenhum contrato» do `PortalPagina` continua com os cartões.
- Nada muda no servidor. Não há migration, endpoint, flag nem dado novo.

**Tech Stack:** Nuxt 4, Vue 3.5, Vitest em Node puro.

**Spec:** `docs/superpowers/specs/2026-12-10-area-cliente-ui-design.md`, seção «8. Ajuda, Solicitações e sino».
- Tela: quadro `AjudaSino` do canvas https://claude.ai/artifact/7eHyXkZYePxNva3Rc7wZX7.
- Os textos do canvas estão copiados abaixo; não é preciso abrir o canvas.
- Branch `refactor/area-cliente-ui-parte8`, empilhada sobre a parte 7 (PR #186 ainda aberto): `PortalBarraAcao`, `usePortalBloqueada` e `PortalContato` já estão como a parte 7 deixou.
- Já feito na parte 1: Solicitações saiu das abas e vive no «Mais» (`portal-navegacao.ts:92`).
- Fora desta fatia, por decisão do canvas:
  - «visto» entre aparelhos (B5);
  - atividade clicável (B4);
  - o «Solicitar serviço» do Início (parte 2, já feita);
  - a mensagem de segunda via no WhatsApp, que não muda.

## Global Constraints

- **Corte do celular:** `max-width: 767px`. Nunca use `min-width` em `@media` nos arquivos que `test/shared/portal-mobile.test.ts` varre.
- **Amarelo (`--gestao-amarelo`):** no celular, só no botão principal da barra do pé. Os canais de contato não são «a» próxima ação: na barra eles vão contornados, sem amarelo, e o ícone deles também não é amarelo.
- **Alvos:** botões da barra e da folha com 48 px; `summary` da Ajuda com 48 px.
- **Símbolos** (seta, ícone do canal) sempre com `aria-hidden="true"`.
- **Nada novo gravado no navegador e nenhum cookie.** A única chave continua sendo `portal_atividades_vistas`, que a política (`privacidade.vue:129-133`) já descreve. O `mailto:` leva no corpo a mesma mensagem que o WhatsApp já levava, e o servidor não vê nada. A política não muda, e `privacidade-guardrail` tem que continuar passando.
- **Textos:** os desta página, palavra por palavra. Os marcados «(novo)» não estão no canvas e vão para «Decisões para rever» no PR.
- **Comentários em português:** explicam o porquê, com a alternativa descartada (ver `CLAUDE.md`).
- **Testes de tela** são de fonte, em Node puro, como em `test/app/portal-estados.test.ts`. Não há teste de DOM.
- **Dados fictícios** em teste e exemplo («Apto 12 · Ed. Aurora · Rua das Flores, 200», «L-2026-0001»).
- **Validação:** `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` (o `pnpm typecheck` quebra neste ambiente). O e2e grava no banco de produção e **não roda**.

### Textos

| Onde | Texto |
|---|---|
| Sino, título da folha | «Atividades recentes» |
| Sino, frase com novas | «{n} novas desde a última vez que você abriu, neste aparelho.» / com 1: «1 nova desde a última vez que você abriu, neste aparelho.» (singular: novo) |
| Sino, etiqueta | «Nova» |
| Sino, vazio | «Nada de novo por aqui.» |
| Sino, botão do pé | «Fechar» |
| Sino, rótulo do botão | «Atividades recentes, {n} novas» / «Atividades recentes, 1 nova» / sem novas: «Atividades recentes» |
| Solicitações, subtítulo | «Pedidos são feitos direto com a imobiliária, pelo WhatsApp ou e-mail.» |
| Solicitações, aviso | «Não é um chamado com número de protocolo: a imobiliária responde pelo mesmo canal.» |
| Solicitações, caixa | título «Mensagem pronta», a mensagem, e «Vai junto no canal que você escolher. Dá para completar antes de enviar.» |
| Solicitações, atalho | «Problema no imóvel? Registre com fotos» e, embaixo, «Vistorias › Problemas no imóvel» |
| Sem canal (já existe em `PortalContato`) | «A imobiliária ainda não cadastrou um canal de contato. Procure o atendimento que ela já usa com você.» |
| Ajuda, contato | título «Ainda precisa de ajuda?», linha «Fale com a {nome da imobiliária}.» («Fale com a imobiliária.» sem nome) |
| Barra de contato, rótulo da região (novo) | «Falar com a imobiliária» |
| Botões da barra | «WhatsApp» e «E-mail» |

Respostas da Ajuda (a 3 não muda):

1. «Paguei o aluguel. Como aviso a imobiliária?» → «No Financeiro, toque em «Já paguei: enviar comprovante» na cobrança e mande a foto ou o PDF. Ela fica «em conferência» até a imobiliária confirmar.»
2. «Meu boleto venceu. E agora?» → «No Financeiro, toque em «Boleto vencido? Pedir segunda via». A mensagem para a imobiliária já sai pronta, com o mês e o valor atualizado.»
3. «Não encontro um documento.» → como hoje.
4. «Tenho mais de um contrato ou papel.» → «Toque no contrato no alto da tela, por exemplo «Apto 12 · Inquilino», e escolha outra locação ou outro papel (inquilino, proprietário ou fiador).»

## Review Focus

1. **Virada de ano e de mês no «ontem»:** em 01/01, uma atividade de 31/12 do ano anterior diz «ontem, hh:mm», e uma de um ano anterior mostra o ano («28/11/2025», novo), não «28/11». Teste na Tarefa 1.
2. **`quando` fora do formato** (vazio, só data, texto antigo): o sino mostra o texto cru e não quebra a lista. Teste na Tarefa 1.
3. **Competência que não é mês** («de 2026-13», «de 2026»): fica como está, sem «undefined de 2026». Teste na Tarefa 1.
4. **Mensagem com acento, `&`, `?` e `#` no `mailto:`:** o corpo vai codificado com `encodeURIComponent`, e o `?` do imóvel não abre um segundo parâmetro. Teste na Tarefa 1.
5. **Imobiliária só com e-mail ou só com WhatsApp:** a barra tem um botão só, que ocupa a linha inteira, e a caixa «Mensagem pronta» continua aparecendo. Teste de fonte na Tarefa 3 e conferência no navegador.

---

### Task 1: Regras puras do sino e do contato

**Files:**
- Create: `shared/utils/portal-sino.ts`, `shared/utils/portal-contato.ts`
- Test: `test/shared/portal-sino.test.ts`, `test/shared/portal-contato.test.ts`

**Interfaces:**
- Produces, em `portal-sino.ts`:
  - `quandoDoSino(quando: string, agora: Date): { texto: string; datetime: string | null }`
  - `acaoDoSino(acao: string): string`
  - `rotuloDoSino(novas: number): string`
  - `fraseDasNovas(novas: number): string | null`
- Produces, em `portal-contato.ts`:
  - `mailtoComMensagem(email: string, mensagem?: string): string`
  - `mostraAtalhoDeProblema(s: { papel: PapelPortal | null; encerrada: boolean; temVistorias: boolean }): boolean`

- [ ] **Step 1: Escrever os testes**

`quando` vem do servidor como «dd/mm/aaaa hh:mm» no relógio de `FUSO_GESTAO` (`layers/gestao/domain/fuso.ts`), e `agora` é um instante. Nos testes, `agora = new Date('2026-12-10T15:00:00Z')`, que dá 10/12/2026 11:00 em Campo Grande.

```ts
test('hoje e ontem com a hora; antes disso dd/mm', () => {
  expect(quandoDoSino('10/12/2026 09:12', agora)).toEqual({ texto: 'hoje, 09:12', datetime: '2026-12-10T09:12' })
  expect(quandoDoSino('09/12/2026 16:05', agora)).toEqual({ texto: 'ontem, 16:05', datetime: '2026-12-09T16:05' })
  expect(quandoDoSino('01/12/2026 10:40', agora).texto).toBe('01/12')
})
test('«hoje» é o dia de Campo Grande, não o de UTC', () => {
  // 02:30Z do dia 11 ainda é dia 10 em Campo Grande (UTC-4).
  expect(quandoDoSino('10/12/2026 20:00', new Date('2026-12-11T02:30:00Z')).texto).toBe('hoje, 20:00')
})
test('virada de ano: 31/12 é ontem em 01/01, e ano anterior mostra o ano', () => {
  const ano = new Date('2027-01-01T15:00:00Z')
  expect(quandoDoSino('31/12/2026 22:00', ano).texto).toBe('ontem, 22:00')
  expect(quandoDoSino('28/11/2026 10:00', ano).texto).toBe('28/11/2026')
})
test('fora do formato: texto cru, sem datetime', () => {
  expect(quandoDoSino('', agora)).toEqual({ texto: '', datetime: null })
  expect(quandoDoSino('10/12/2026', agora)).toEqual({ texto: '10/12/2026', datetime: null })
})
test('competência AAAA-MM vira mês por extenso; o resto fica', () => {
  expect(acaoDoSino('Recusou o comprovante do cliente de 2026-12')).toBe('Recusou o comprovante do cliente de dezembro de 2026')
  expect(acaoDoSino('Registrou o pagamento de 2026-11 (boleto)')).toBe('Registrou o pagamento de novembro de 2026 (boleto)')
  expect(acaoDoSino('Gerou a cobrança de 2026-13')).toBe('Gerou a cobrança de 2026-13')
  expect(acaoDoSino('Encerrou a locação')).toBe('Encerrou a locação')
})
test('rótulo do botão e frase das novas, com singular', () => {
  expect(rotuloDoSino(0)).toBe('Atividades recentes')
  expect(rotuloDoSino(1)).toBe('Atividades recentes, 1 nova')
  expect(rotuloDoSino(2)).toBe('Atividades recentes, 2 novas')
  expect(fraseDasNovas(0)).toBeNull()
  expect(fraseDasNovas(1)).toBe('1 nova desde a última vez que você abriu, neste aparelho.')
  expect(fraseDasNovas(2)).toBe('2 novas desde a última vez que você abriu, neste aparelho.')
})
```

```ts
test('mailto leva a mensagem no corpo, codificada', () => {
  expect(mailtoComMensagem('contato@exemplo.com.br')).toBe('mailto:contato@exemplo.com.br')
  const m = mailtoComMensagem('contato@exemplo.com.br', 'Olá! Sobre a L-2026-0001 (Apto 12 · Ed. Aurora & Cia? #3)')
  expect(m.startsWith('mailto:contato@exemplo.com.br?body=')).toBe(true)
  expect(decodeURIComponent(m.split('?body=')[1]!)).toBe('Olá! Sobre a L-2026-0001 (Apto 12 · Ed. Aurora & Cia? #3)')
  expect(m.split('?')).toHaveLength(2)
})
test('atalho de problema só para inquilino, com vistorias e locação ativa', () => {
  expect(mostraAtalhoDeProblema({ papel: 'inquilino', encerrada: false, temVistorias: true })).toBe(true)
  expect(mostraAtalhoDeProblema({ papel: 'inquilino', encerrada: true, temVistorias: true })).toBe(false)
  expect(mostraAtalhoDeProblema({ papel: 'inquilino', encerrada: false, temVistorias: false })).toBe(false)
  expect(mostraAtalhoDeProblema({ papel: 'proprietario', encerrada: false, temVistorias: true })).toBe(false)
  expect(mostraAtalhoDeProblema({ papel: null, encerrada: false, temVistorias: true })).toBe(false)
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm exec vitest run test/shared/portal-sino.test.ts test/shared/portal-contato.test.ts`
Expected: FAIL, porque os módulos não existem.

- [ ] **Step 3: Implementar**
  - O dia de «hoje» sai de `rotuloQuando(agora.toISOString(), FUSO_GESTAO)` (mesma fonte de `portal-vistoria.ts`).
  - «Ontem» é a data de hoje menos um dia, calculada com `Date.UTC` sobre ano, mês e dia, para virar mês e ano sem depender do fuso da máquina.
  - O nome do mês sai de `Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' })`. `shared/` não importa de `app/utils`.
  - A regex da competência casa só `\b\d{4}-(0[1-9]|1[0-2])\b`.
  - O `mailto:` não leva `subject`: o assunto seria texto novo para a política descrever.
  - O atalho de problema existe porque o servidor recusa o relato em locação encerrada (`portal-vistorias.ts:466`) e a quem não é inquilino.

- [ ] **Step 4: Rodar e ver passar** (mesmo comando, PASS)

- [ ] **Step 5: `git add`** dos quatro arquivos (sem commit: o commit é um só, no fim).

---

### Task 2: Sino em folha

**Files:**
- Modify: `app/components/portal/PortalSino.vue`
- Test: `test/app/portal-ajuda-sino.test.ts` (novo; as Tarefas 3 e 4 acrescentam a este arquivo)

**Interfaces:**
- Consumes: `quandoDoSino`, `acaoDoSino`, `rotuloDoSino`, `fraseDasNovas` (Tarefa 1); `GestaoFolha` (`aberta`, `titulo`, `@fechar`, slot `#acoes`).
- Props e lógica do «visto» não mudam: `idDe`, `CHAVE_VISTAS`, `MAX_VISTAS`, `novasAoAbrir` e o `try/catch` do storage ficam como estão.

- [ ] **Step 1: Escrever os testes de fonte**
  - O componente usa `<GestaoFolha :aberta="aberto" titulo="Atividades recentes" @fechar=...>`; não sobra `sino-painel`, `foraOuEsc` nem `document.addEventListener('click'`.
  - O botão tem `aria-haspopup="dialog"`, `:aria-expanded="aberto"`, `:aria-label="rotuloDoSino(naoVistas.length)"` e `data-testid="sino"`.
  - Cada item mostra `acaoDoSino(a.acao)`, um `<time>` com `:datetime` e o texto de `quandoDoSino`, e um `<span class="sino-nova">Nova</span>` quando a atividade estava em `novasAoAbrir`.
  - A frase de `fraseDasNovas(novasAoAbrir.size)` aparece no topo, e só quando não é `null`.
  - Há um botão «Fechar» no slot `#acoes`.
  - O selo do número não é amarelo: o bloco `.sino-ponto` não cita `--gestao-amarelo`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm exec vitest run test/app/portal-ajuda-sino.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**
  - Esc, «Fechar» e o voltar do Android (o Chrome manda `cancel` ao `<dialog>` modal) fecham pelo `@fechar` do `GestaoFolha`; não há `popstate` a tratar. O iOS não tem voltar do sistema.
  - Abrir continua marcando tudo como visto e fotografando `novasAoAbrir`, como hoje. Fechar volta o foco ao sino, porque o `GestaoFolha` já faz isso.
  - A frase usa o tamanho de `novasAoAbrir`, e não de `naoVistas`: ao abrir, tudo vira visto, e `naoVistas` cairia para 0 na hora.
  - `agora` para a data relativa é `new Date()` lido ao abrir. A folha mostra o que a pessoa vê naquele momento; não há relógio.
  - **Selo do número:**
    - fundo `#b91c1c` fixo e texto `#fff`, o ponto vermelho dos outros quadros;
    - o anel continua `box-shadow: 0 0 0 2px var(--paper)`;
    - não é `var(--danger)`, que no tema escuro do gestão é claro (`#fecaca`) e daria texto branco sem contraste;
    - o `clamp(11px, .75em, 16px)` fica.
  - **Etiqueta «Nova»:** `font-size: 12px; font-weight: 700; padding: 1px 7px; border-radius: 6px;` com fundo `var(--ink)` e texto `var(--paper)`, para inverter no tema escuro. O item novo deixa de depender só do fundo `li.nova`, que sai.
  - Com fonte 200%, o item quebra em mais linhas e a folha rola por dentro; o `GestaoFolha` já mantém as ações no pé.

- [ ] **Step 4: Rodar e ver passar**, depois `pnpm test` inteiro.

- [ ] **Step 5: `git add`.**

---

### Task 3: Contato na barra e Solicitações

**Files:**
- Modify: `app/components/portal/PortalContato.vue`, `app/pages/area-cliente/solicitacoes.vue`
- Test: `test/app/portal-ajuda-sino.test.ts`

**Interfaces:**
- Consumes: `mailtoComMensagem`, `mostraAtalhoDeProblema` (Tarefa 1); `PortalBarraAcao` (prop `rotulo`); `usePortalLocacao().selecionada`; `usePortalVistorias().itens`.
- `temVistorias` é `usePortalVistorias().itens.value.length > 0`, a mesma regra que põe «Vistorias» no «Mais» (`portal.vue:99`, `itensDoMais`). O portal não tem outro sinal do módulo, e o atalho não pode levar a uma página que o «Mais» esconde.
- Produces: `PortalContato` com props `{ mensagem?: string; naBarra?: boolean }`. Com `na-barra`:
  - mostra os canais cadastrados como `<a class="contato-btn">` dentro de `<PortalBarraAcao rotulo="Falar com a imobiliária">`;
  - sem canal, mostra o parágrafo `contato-nada` e nenhuma barra.
  - Sem `na-barra`, nada muda (cartões de hoje, usados pelo «Nenhum contrato»).

- [ ] **Step 1: Escrever os testes de fonte**
  - **`PortalContato`:**
    - o e-mail usa `mailtoComMensagem(email, mensagem)` nas duas variantes;
    - a variante da barra está sob `v-if="naBarra && (whatsapp || email)"` e usa `PortalBarraAcao rotulo="Falar com a imobiliária"`;
    - `.contato-btn` não cita `--gestao-amarelo` e tem `min-height: 48px`.
  - **`solicitacoes.vue`:**
    - os textos da tabela;
    - a caixa «Mensagem pronta» só com canal (a condição lê `useTenant()` pelo mesmo critério de `PortalContato`, ou recebe um `computed` `temCanal` exportado por um composable; decida e anote no relatório);
    - o atalho como `NuxtLink` para `{ path: '/area-cliente/vistorias/problemas', query: route.query }`, sob `v-if` com `mostraAtalhoDeProblema`;
    - `<PortalContato na-barra :mensagem="mensagem" />`;
    - nenhuma lista `<ol>` («Como pedir» sai).

- [ ] **Step 2: Rodar e ver falhar.**

- [ ] **Step 3: Implementar**
  - **Atalho:** cartão clicável com borda `#71717a`, alvo de 48 px, o texto principal em negrito e o caminho «Vistorias › Problemas no imóvel» em `--ink-soft`. O `›` vai com `aria-hidden="true"`; o leitor de tela lê «Vistorias, Problemas no imóvel» por um `sr` ou um `aria-label` no link inteiro.
  - **Barra:** os dois botões dividem a linha com `flex: 1`; com um canal só, ele ocupa a linha inteira. Ícone do canal em `currentColor`, sem fundo amarelo. No desktop a barra fica no cartão, alinhada à esquerda.
  - **Rede:** sem rede ou com a sessão vencida, a barra volta ao cartão (parte 7), mas os links continuam ativos. O WhatsApp e o e-mail abrem outro app, que tem a própria fila; não chamam o nosso servidor. Comente isso na barra.
  - **Locação encerrada:** a mensagem pronta e os canais continuam; o atalho some, pela regra da Tarefa 1.

- [ ] **Step 4: Rodar e ver passar**, depois `pnpm test` inteiro, incluindo `privacidade-guardrail` e `footer-pages`.

- [ ] **Step 5: `git add`.**

---

### Task 4: Ajuda

**Files:**
- Modify: `app/pages/area-cliente/ajuda.vue`
- Test: `test/app/portal-ajuda-sino.test.ts`

**Interfaces:**
- Consumes: `PortalContato` com `na-barra`, sem `mensagem` (Tarefa 3).

- [ ] **Step 1: Escrever os testes de fonte**
  - As quatro perguntas e respostas da lista acima, palavra por palavra.
  - Não sobra «Use o seletor no alto da tela».
  - `summary` com `min-height: 48px`, marcador nativo escondido (`list-style: none` e `::-webkit-details-marker`), e uma seta `aria-hidden="true"` que gira em `details[open]`.
  - Um bloco `@media (prefers-reduced-motion: reduce)` tira a transição da seta.
  - A seção de contato tem «Ainda precisa de ajuda?», a linha «Fale com a {nome}.» e `<PortalContato na-barra />`.

- [ ] **Step 2: Rodar e ver falhar.**

- [ ] **Step 3: Implementar.**
  - Respostas com `color: var(--ink)` e texto secundário com `var(--ink-soft)`: no tema escuro, esses tokens já dão `#f4f4f5` e `#a1a1aa` sobre `#1c1c1f`.
  - O comentário do topo já pede que a resposta mude junto com o fluxo; acrescente que as respostas citam os rótulos dos botões do Financeiro (`PortalCobrancaInquilino.vue`).

- [ ] **Step 4: Rodar e ver passar**, depois `pnpm test` e o vue-tsc.

- [ ] **Step 5: `git add`.**

---

## Conferência no navegador (controlador, depois das 4 tarefas)

Use a demo na porta 3007 (`portal-demo-casca`), com dados fictícios, sem nada chegando ao Supabase.

- **Sino, Solicitações e Ajuda:** a 188, 375 e 1280 px, nos temas claro e escuro.
  - Nada rola para o lado.
  - Nenhum amarelo além do botão principal da barra; nas três telas não deve haver amarelo nenhum.
  - O sino abre com o foco no título; Esc e «Fechar» devolvem o foco ao sino.
  - «Nova» aparece só nas que eram novas, e a frase só quando há novas.
  - Solicitações: a mensagem pronta é igual ao `?text=` do WhatsApp e ao `?body=` do e-mail; o atalho leva a Problemas no imóvel com `?l=&p=`.
  - Imobiliária com um canal só, e sem nenhum, com a rota do tenant respondida dentro do navegador.
- **Fonte 200%:** a folha do sino rola por dentro e «Fechar» fica visível.
