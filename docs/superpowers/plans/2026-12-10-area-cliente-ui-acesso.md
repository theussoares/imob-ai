# Área do Cliente, fatia 6: Acesso — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refazer as telas de acesso da Área do Cliente como aprovado no canvas.
- **Entrar, recuperar e definir senha:** a ação principal vai para uma barra fixa no pé do celular, um campo por linha, e o nome da imobiliária vira o cabeçalho.
- **Link usado ou vencido:** título e texto novos, com «Pedir um link novo» e «Entrar».
- **Sessão expirada:** a barra do pé fica só com «Entrar de novo», e o login devolve a pessoa para a tela onde ela estava.
- **D12:** o e-mail de quem já tem conta abre direto no contrato novo (`?l=&p=`).

**Architecture:**
- O que decide vira função pura, testada em Node:
  - para onde o login devolve e com que nome;
  - o endereço do login depois da sessão vencida;
  - o relógio de «Pedir outro link»;
  - o endereço do contrato no e-mail.
- As telas de acesso continuam sobre `AuthShell` (que o painel também usa). Toda mudança visual nele fica sob `.pa-gestao`, e o painel não muda.
- No servidor só muda o link do aviso de acesso liberado pelo /gestao. Não há migration nem dado novo.

**Tech Stack:** Nuxt 4, Vue 3.5, Vitest em Node puro.

**Spec:** `docs/superpowers/specs/2026-12-10-area-cliente-ui-design.md`, seção «6. Acesso» e a linha D12 da tabela de decisões.
- Telas: quadros `Entrar` e `PrimeiroAcesso` do canvas https://claude.ai/artifact/7eHyXkZYePxNva3Rc7wZX7.
- Os textos do canvas estão copiados abaixo; não é preciso abrir o canvas.

## Global Constraints

- **Corte do celular:** `max-width: 767px` para tudo o que esta fatia acrescenta. Nunca `min-width` em `@media` nos arquivos que `test/shared/portal-mobile.test.ts` varre (páginas de `app/pages/area-cliente/**` e o layout `portal.vue`). O corte de 880 px do `AuthShell` (tela dividida que vira coluna) continua como está.
- **O painel não muda.** `AuthShell.vue` e `AuthPasswordField.vue` servem também `/admin/login` e `/admin/definir-senha`. Toda regra nova de estilo no `AuthShell` fica sob `.pa-gestao`, e o comportamento novo do `AuthPasswordField` fica atrás de uma prop que só as telas da Área do Cliente passam.
- **Amarelo (`--gestao-amarelo` de fundo, texto `#17171a`):** só no botão principal da barra do pé de cada estado. São seis: «Entrar», «Enviar link», «Continuar», «Criar senha e entrar na Área do Cliente», «Pedir um link novo» e «Entrar de novo».
- **Nunca amarelos:** «Voltar para o login» na resposta da recuperação, «Entrar» no link vencido e «Pedir outro link». Eles usam contorno (`--line`) e texto `--ink`.
- **Alvos:** botão principal com 48 px de altura mínima; links e botões secundários com 44 px.
- **Campos:** `input` com 16 px de fonte (sem zoom no iOS), um por linha.
- **E-mail e senha no gerenciador de senhas:**
  - o e-mail usa `autocomplete="username"`, `inputmode="email"` e `autocapitalize="off"`;
  - a senha usa `current-password` no login e `new-password` em definir senha.
- **Símbolos:** «!» no erro e «i» no aviso neutro, sempre com `aria-hidden="true"`; o texto sozinho tem que bastar.
- **Mensagens que não revelam conta:** a resposta da recuperação é a mesma para e-mail cadastrado ou não. Nada novo pode depender de a conta existir: o relógio de «Pedir outro link» corre igual para todos.
- **Ids que o e2e lê, sem mudar:** `#email`, `#senha` e `#confirma`. Na tela de login, um único `button` cujo nome contém «Entrar» fora do modo demonstração (`e2e/support/portal.ts:30` usa `getByRole('button', { name: 'Entrar' })`, que casa por trecho).
- **Nada gravado no navegador e nenhum cookie.** O relógio da recuperação vive só na memória da página. A política de privacidade não muda.
- **Textos:** os do canvas, palavra por palavra, como estão em cada tarefa.
- **Comentários em português:** explicam o porquê, com a alternativa descartada (ver `CLAUDE.md`).
- **Testes de tela:** são de fonte, em Node puro, como em `test/app/telas-de-acesso.test.ts`. Não há teste de DOM.
- **Validação:**
  - `pnpm test`;
  - `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` (o `pnpm typecheck` quebra neste ambiente).
  - O e2e grava no banco de produção e **não roda**. Os arquivos `e2e/*.spec.ts` só são editados quando um locator muda de texto, e isso vem dito na tarefa.

## Review Focus

1. **Volta para fora do site:** a regra nova aceita `/area-cliente?…`. Ela não pode aceitar `/area-cliente-falso`, `/area-cliente?x=//outro`, `/area-cliente?x=\\outro` nem `/area-cliente/login?…`. Os testes ficam na Tarefa 1.
2. **Sessão que cai com uma folha ou ação no meio:** a barra do pé do celular mostra só «Entrar de novo», sem o botão da página por baixo. No desktop, o botão fica na faixa e não aparece duas vezes. A guarda de fonte fica na Tarefa 5.
3. **Toque duplo e relógio na recuperação:**
   - «Enviar link» não envia duas vezes;
   - «Pedir outro link» durante a espera não faz nada e diz o motivo;
   - o relógio para quando a página sai.
   
   Os testes do relógio ficam na Tarefa 1 e a guarda de fonte na Tarefa 3.
4. **Definir senha sem e-mail conhecido:** se a sessão não devolver e-mail, o campo «E-mail da conta» some e a senha ainda pode ser criada. A guarda de fonte fica na Tarefa 4.
5. **D12 com o papel certo:** o fiador da posição `fiador:1` recebe `p=fiador`, e o id da locação vai codificado. O caminho do `/admin`, que não tem locação, continua com o login simples. Os testes ficam na Tarefa 1.

---

### Task 1: Regras puras e o link do contrato no e-mail (D12)

**Files:**
- Create: `shared/utils/portal-entrada.ts`
- Modify:
  - `shared/utils/portal-vistoria.ts:83-94` (`destinoDepoisDoLogin`)
  - `shared/utils/auth-credencial.ts:68-84`
  - `app/middleware/portal.ts:24`
  - `server/utils/portal-origin.ts`
  - `server/utils/gestao-portal-acesso.ts:42-90,174-230`
  - `app/components/PortalAuthShell.vue`: a lista `RECURSOS` passa a vir de `portal-entrada.ts`.
- Test:
  - Create `test/shared/portal-entrada.test.ts`.
  - Modify `test/app/portal-vistorias.test.ts` (casos de `destinoDepoisDoLogin`) and `test/server/gestao-portal-acesso.test.ts`.

**Interfaces:**
- Produces, de `shared/utils/portal-entrada.ts`:
  - `RECURSOS_DO_PORTAL: readonly { icone: string; t: string; d: string }[]`: os quatro itens de hoje do `PortalAuthShell`, sem mudar texto.
  - `ESPERA_NOVO_LINK_MS = 5 * 60 * 1000`: o mesmo intervalo de `server/api/portal/recuperar-senha.post.ts:8`.
  - `relogioDaEspera(ms: number): string | null`
  - `loginDaSessaoExpirada(caminhoAtual: string): string`
  - `rotuloDaVolta(volta: unknown): string | null`
- Produces, de `shared/utils/auth-credencial.ts`:
  - `MINIMO_DA_SENHA` passa a ser exportado.
  - `senhaTemOTamanho(senha: string): boolean`
- Produces, de `server/utils/portal-origin.ts`: `urlContratoPortal(origem: string, locacaoId: string, papel: PapelPortal): string`.
- Changes `DepsPortal` (`gestao-portal-acesso.ts`):
  - `avisarAcesso(c: { nome: string; email: string; locacaoId: string; papel: PapelPortal }): Promise<boolean>`
  - `convidar(input: PortalUserInput, destino: { locacaoId: string; papel: PapelPortal })`

- [ ] **Step 1: Escrever os testes que falham**

Em `test/shared/portal-entrada.test.ts`:

```ts
test('relogioDaEspera arredonda para cima e some no fim', () => {
  expect(relogioDaEspera(ESPERA_NOVO_LINK_MS)).toBe('5:00')
  expect(relogioDaEspera(299_001)).toBe('5:00')
  expect(relogioDaEspera(299_000)).toBe('4:59')
  expect(relogioDaEspera(61_000)).toBe('1:01')
  expect(relogioDaEspera(9_000)).toBe('0:09')
  expect(relogioDaEspera(0)).toBeNull()
  expect(relogioDaEspera(-5)).toBeNull()
})
test('loginDaSessaoExpirada leva o caminho atual quando ele é da Área do Cliente', () => {
  expect(loginDaSessaoExpirada('/area-cliente/financeiro?l=L1&p=inquilino'))
    .toBe('/area-cliente/login?erro=sessao&volta=%2Farea-cliente%2Ffinanceiro%3Fl%3DL1%26p%3Dinquilino')
  expect(loginDaSessaoExpirada('/area-cliente')).toBe('/area-cliente/login?erro=sessao&volta=%2Farea-cliente')
  expect(loginDaSessaoExpirada('/area-cliente?l=L1&p=fiador')).toBe('/area-cliente/login?erro=sessao&volta=%2Farea-cliente%3Fl%3DL1%26p%3Dfiador')
  expect(loginDaSessaoExpirada('/area-cliente/x//y')).toBe('/area-cliente/login?erro=sessao')
})
test('rotuloDaVolta dá o nome da tela, e o fiador volta para «Situação»', () => {
  expect(rotuloDaVolta('/area-cliente')).toBe('Início')
  expect(rotuloDaVolta('/area-cliente?l=L1&p=inquilino')).toBe('Início')
  expect(rotuloDaVolta('/area-cliente/financeiro?l=L1&p=inquilino')).toBe('Financeiro')
  expect(rotuloDaVolta('/area-cliente/financeiro?l=L1&p=fiador')).toBe('Situação')
  expect(rotuloDaVolta('/area-cliente/documentos')).toBe('Documentos')
  expect(rotuloDaVolta('/area-cliente/imovel')).toBe('Meu imóvel')
  expect(rotuloDaVolta('/area-cliente/vistorias')).toBe('Vistorias')
  expect(rotuloDaVolta('/area-cliente/vistorias/abc?l=L1')).toBe('Vistorias')
  expect(rotuloDaVolta('/area-cliente/vistorias/problemas')).toBe('Problemas no imóvel')
  expect(rotuloDaVolta('/area-cliente/solicitacoes')).toBe('Solicitações')
  expect(rotuloDaVolta('/area-cliente/ajuda')).toBe('Ajuda')
  expect(rotuloDaVolta('/area-cliente/desconhecida')).toBeNull()
  expect(rotuloDaVolta('https://outro.site/area-cliente')).toBeNull()
  expect(rotuloDaVolta(undefined)).toBeNull()
})
test('senhaTemOTamanho segue MINIMO_DA_SENHA', () => {
  expect(MINIMO_DA_SENHA).toBe(8)
  expect(senhaTemOTamanho('1234567')).toBe(false)
  expect(senhaTemOTamanho('12345678')).toBe(true)
})
```

Em `test/app/portal-vistorias.test.ts`, junto dos casos de `destinoDepoisDoLogin` que já existem (Review Focus 1):

```ts
expect(destinoDepoisDoLogin('/area-cliente?l=L1&p=inquilino')).toBe('/area-cliente?l=L1&p=inquilino')
expect(destinoDepoisDoLogin('/area-cliente-falso')).toBe('/area-cliente')
expect(destinoDepoisDoLogin('/area-cliente?x=//outro.site')).toBe('/area-cliente')
expect(destinoDepoisDoLogin('/area-cliente?x=\\outro')).toBe('/area-cliente')
expect(destinoDepoisDoLogin('/area-cliente/login?erro=sessao')).toBe('/area-cliente')
```

Em `test/server/gestao-portal-acesso.test.ts` (Review Focus 5):
- O teste que hoje espera `avisarAcesso` com `{ nome: 'Ana Souza', email: 'ana@ex.com' }` passa a esperar também `locacaoId` (o id da locação do teste) e `papel: 'inquilino'`.
- Teste novo, «o fiador da segunda posição é avisado com papel fiador»: liberar `fiador:1` de quem já tem conta chama `avisarAcesso` com `papel: 'fiador'`.
- Teste novo, «o convite leva a locação e o papel»: `convidar` é chamado com o segundo argumento `{ locacaoId, papel: 'proprietario' }` ao liberar a posição `locador`.

Num teste novo em `test/shared/portal-entrada.test.ts` ou num teste de servidor ao lado, para `urlContratoPortal` e o template:

```ts
expect(urlContratoPortal('https://x.exemplo.com', 'a b', 'fiador')).toBe('https://x.exemplo.com/area-cliente?l=a%20b&p=fiador')
const c = emailAcessoLiberado({ nomeCliente: 'Bia Lima', nomeImobiliaria: 'Imobiliária Modelo', urlPortal: 'https://x.exemplo.com/area-cliente?l=L1&p=inquilino' })
expect(c.html).toContain('href="https://x.exemplo.com/area-cliente?l=L1&amp;p=inquilino"')
expect(c.texto).toContain('https://x.exemplo.com/area-cliente?l=L1&p=inquilino')
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/shared/portal-entrada.test.ts test/app/portal-vistorias.test.ts test/server/gestao-portal-acesso.test.ts`
Expected: FAIL (módulo e funções inexistentes; `avisarAcesso` sem `locacaoId`).

- [ ] **Step 3: Implementar**

- **`destinoDepoisDoLogin`:** aceita também `volta` que comece com `/area-cliente?`, a própria Início com query. As outras recusas continuam: `//`, `\`, `..` e o próprio login. O comentário do topo diz por que a Início com query entra: é o link do e-mail do D12, que leva `?l=&p=`.
- **`loginDaSessaoExpirada(caminho)`:** quando `destinoDepoisDoLogin(caminho) === caminho`, devolve `/area-cliente/login?erro=sessao&volta=<encodeURIComponent(caminho)>`. Caso contrário, só `?erro=sessao`.
- **`rotuloDaVolta`:**
  - passa `volta` por `destinoDepoisDoLogin` e devolve `null` quando a volta foi recusada, exceto quando `volta === '/area-cliente'`;
  - compara só o caminho, sem a query;
  - para `/area-cliente/financeiro`, lê `p` da query: `fiador` dá «Situação», qualquer outro valor dá «Financeiro»;
  - os nomes são escritos aqui, sem importar os `ROTULO_*` de `shared/utils/portal-navegacao.ts`: aqueles são privados e levam hífen suave (`\u00ad`) para quebrar dentro da aba estreita, o que não serve numa frase. Um comentário diz que os dois lugares precisam andar juntos.
- **`relogioDaEspera`:** usa `Math.ceil(ms / 1000)` segundos e devolve `m:ss`.
- **`senhaTemOTamanho`:** é `senha.length >= MINIMO_DA_SENHA`. `validarNovaSenha` continua igual.
- **Middleware `portal.ts`:** usa `query: to.fullPath === '/area-cliente' ? {} : { volta: to.fullPath }`. Hoje a Início com `?l=` perdia a query no caminho do login. Atualize o comentário.
- **`urlContratoPortal`:** monta `${origem}/area-cliente?l=${encodeURIComponent(locacaoId)}&p=${papel}`.
- **`gestao-portal-acesso.ts`:**
  - `depsReais` usa `urlContratoPortal` no `avisarAcesso` e como `urlPortal` do `convidar`;
  - `liberarAcesso` passa `{ locacaoId: locacao.id, papel: papelDaPessoa(pessoaRef) }`;
  - o `/admin` (`server/api/admin/portal-users/[id]/acesso.post.ts`) não muda: lá não há locação, e o login simples continua.
- **`PortalAuthShell.vue`:** importa `RECURSOS_DO_PORTAL`, porque a Tarefa 4 mostra a mesma lista em definir senha no celular, e duas cópias divergiriam.

- [ ] **Step 4: Rodar e ver passar**

Run: o comando do Step 2, depois `pnpm test`.
Expected: PASS.

- [ ] **Step 5: Encerrar a tarefa:** sem commit; o controlador revisa e faz `git add`.

---

### Task 2: A moldura e a tela «Entrar»

**Files:**
- Create: `app/components/PortalAuthBarra.vue`
- Modify:
  - `app/components/AuthShell.vue` (só regras sob `.pa-gestao`, mais um rótulo no bloco `.pa-tenant`)
  - `app/components/AuthPasswordField.vue`
  - `app/pages/area-cliente/login.vue`
- Test: `test/app/telas-de-acesso.test.ts` (guardas novas)

**Interfaces:**
- Consumes: `rotuloDaVolta` (Tarefa 1).
- Produces:
  - `PortalAuthBarra` com a prop `rotulo: string` e um slot. É uma `div` com `role="region"` e `:aria-label="rotulo"`.
  - `AuthPasswordField` com a prop nova `textual?: boolean`.

**Comportamento de `PortalAuthBarra`:**
- Fica DENTRO do `<form>`, como último filho. Assim o `submit` e o `esconder` do `AuthPasswordField`, que escuta o form, continuam valendo sem o atributo `form=`.
- No desktop é um bloco comum, com `margin-top: 20px`.
- Em `@media (max-width: 767px)`, sob `.pa-gestao`:
  - fixa no pé (`position: fixed; left: 0; right: 0; bottom: 0`);
  - `padding: 10px 16px calc(10px + env(safe-area-inset-bottom))`, fundo `--paper`, `border-top: 1px solid var(--line)` e `z-index` acima do conteúdo;
  - os filhos empilham com `gap: 8px`, todos com largura total;
  - `.pa-gestao .pa-main` ganha `padding-bottom` que caiba a barra com dois botões empilhados, para nada ficar escondido atrás dela.
- Não usa `visualViewport` nem JS de teclado: no iOS a barra fixa fica sob o teclado enquanto ele está aberto. O custo de acompanhar o teclado por script não vale numa tela de dois campos, em que o «Ir» do teclado já envia o formulário.

**`AuthShell` sob `.pa-gestao`, até 880 px (o corte que ele já tem):**
- o lado escuro (`.pa-side`) some;
- `.pa-tenant` perde a moldura tracejada e o fundo, e alinha à esquerda;
- dentro de `.pa-tenant` entra um rótulo «Área do Cliente» (o valor da prop `marca`) em caixa-alta pequena com marcador amarelo, acima do nome. Esse rótulo não aparece fora de `.pa-gestao` nem acima de 880 px;
- o nome da imobiliária fica como cabeçalho (o mesmo `.pa-tenant-nome`, sem caixa);
- o logo, quando existe, continua no lugar do nome.

**`AuthPasswordField` com `textual`:**
- o botão mostra o texto «Mostrar», sempre o mesmo, com `aria-pressed` dizendo o estado e `aria-controls` com o `id` do campo;
- sem `aria-label` e sem ícone;
- sem a prop, nada muda, e o painel segue com o olho.

**Tela «Entrar» (`login.vue`), nesta ordem:**
- h1 «Entrar» e subtítulo «Para ver seus contratos, boletos e documentos.»
- Bloco de mensagem, ANTES dos campos, com `id="login-msg"`:
  - **Erro** (`role="alert"`, «!» `aria-hidden`, `tabindex="-1"`): a frase de hoje, «E-mail ou senha incorretos. Confira e tente de novo.», ou as de `MENSAGENS` para `nao-e-cliente` e `desativado`. Quando a falha acontece, o foco vai para este bloco, e o `<form>` ganha `aria-describedby="login-msg"`. O e-mail digitado fica.
  - **Desativado:** logo abaixo da frase, `<PortalContato />`, que já sabe o que fazer sem canal cadastrado.
  - **Sessão** (`?erro=sessao`): caixa neutra (`.pa-caixa`, sem o vermelho) com `role="status"`, «i» `aria-hidden` e «Sua sessão expirou. Entre novamente para continuar.». Se `rotuloDaVolta(route.query.volta)` não for nulo, vem depois em negrito: «Depois de entrar, você volta para {rótulo}.»
- Campos «E-mail» e «Senha», com os atributos e placeholders de hoje. A senha usa `<AuthPasswordField textual … />`.
- O link «Esqueci minha senha», logo abaixo da senha e alinhado à esquerda.
- O cartão `<section aria-labelledby>`:
  - h2 «Primeiro acesso?»;
  - o parágrafo de hoje («O acesso é criado pela {imobiliária}: abra o link do convite que chegou no seu e-mail para definir sua senha.»);
  - o link «Não recebeu ou o link venceu? Peça outro».
- A caixa da demonstração (só com `emDemo`), como hoje.
- `<PortalAuthBarra rotulo="Entrar">` com o `button type="submit"` amarelo «Entrar» («Entrando…» durante o envio, `disabled` enquanto envia).
- Saem: «Acesse sua conta», «Bem-vindo de volta!…», o divisor «Primeiro acesso?» e o ícone de seta do botão.
- A lógica de `entrar()`, `portalAccessDenial` e `destinoDepoisDoLogin(route.query.volta)` não muda.

- [ ] **Step 1: Escrever as guardas que falham**

Em `test/app/telas-de-acesso.test.ts`, num `describe('Área do Cliente: entrar', …)`, por leitura de fonte:
- **`login.vue`:**
  - contém `<PortalAuthBarra rotulo="Entrar"`, `type="submit"`, `role="status"` e `rotuloDaVolta(`;
  - não contém «Bem-vindo de volta» nem «Acesse sua conta»;
  - o `<AuthPasswordField` tem `textual`;
  - há exatamente um `<button` cujo texto contém «Entrar» fora do bloco `v-if="emDemo"`.
- **`admin/login.vue` e `admin/definir-senha.vue`:** não contêm `textual` nem `PortalAuthBarra`; o painel não muda.
- **`AuthShell.vue`:** cada seletor novo de `.pa-tenant-marca` está sob `.pa-gestao`. O teste procura `pa-tenant-marca` nos blocos de CSS e exige `.pa-gestao` no mesmo seletor, exceto na regra que o esconde por padrão.
- **`PortalAuthBarra.vue`:**
  - tem `role="region"`;
  - usa `max-width: 767px`;
  - não usa `min-width` em `@media`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/app/telas-de-acesso.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar** os quatro arquivos como descrito acima.

- [ ] **Step 4: Rodar e ver passar**

Run: o comando do Step 2, depois `pnpm test` e o `vue-tsc`.
Expected: PASS e exit 0.

- [ ] **Step 5: Encerrar a tarefa:** sem commit.

---

### Task 3: Recuperar senha, com pedido e resposta

**Files:**
- Modify: `app/pages/area-cliente/recuperar-senha.vue`
- Test: `test/app/telas-de-acesso.test.ts`

**Interfaces:**
- Consumes:
  - `ESPERA_NOVO_LINK_MS` e `relogioDaEspera` (Tarefa 1);
  - `PortalAuthBarra` (Tarefa 2).

**Pedido:**
- h1 «Recuperar senha» e o subtítulo de hoje, «Informe o e-mail cadastrado e enviaremos um link para você criar uma nova senha.»
- O campo «E-mail» de hoje, com `id="email"`.
- O link «Voltar para o login».
- `<PortalAuthBarra rotulo="Recuperar senha">` com o submit amarelo «Enviar link» («Enviando…» e `disabled` durante o envio).
- O `form` continua `novalidate`.

**Resposta** (num `div` com `role="status"`):
- h1 «Confira seu e-mail», com `tabindex="-1"`. Ao enviar, o foco vai para ele.
- O subtítulo «O link para criar uma nova senha está a caminho.»
- O cartão de hoje, com as duas frases («Se houver uma conta…», «O link vale uma vez só e por pouco tempo.»).
- A linha «E-mail digitado: **{email}**» e um botão com cara de link, «Corrigir». Ele volta ao pedido com o e-mail preenchido e leva o foco a `#email`.
- O botão «Pedir outro link», contornado:
  - Enquanto `relogioDaEspera(restante)` não for nulo, fica com `aria-disabled="true"` e `aria-describedby` apontando para «Não chegou? Você pode pedir outro em {m:ss}.», e o clique não faz nada.
  - Depois, o texto passa a «Não chegou? Peça outro link.», e o clique reenvia ao mesmo endpoint com o mesmo e-mail e reinicia a espera.
  - O reenvio mostra «Pedimos outro link. Confira o e-mail.» num `role="status"` que fica sempre no DOM.
- `<PortalAuthBarra rotulo="Confira seu e-mail">` com o `NuxtLink` contornado «Voltar para o login». Não há amarelo nesta resposta: o próximo passo é no e-mail.

**Relógio:**
- O momento do último pedido fica num `ref` (`Date.now()`). Um `setInterval` de 1 s atualiza o `restante` e para sozinho quando chega a zero.
- `onBeforeUnmount` limpa o intervalo.
- Nada vai para `localStorage`. Recarregar a página zera o relógio, e o servidor continua ignorando o pedido dentro dos 5 minutos. A resposta é a mesma de qualquer forma, então nada revela se a conta existe.

**Erro:** continua sem mensagem por causa (silêncio proposital, comentário de hoje).

- [ ] **Step 1: Escrever as guardas que falham**

Em `describe('Área do Cliente: recuperar senha', …)`, `recuperar-senha.vue`:
- contém `<PortalAuthBarra rotulo="Recuperar senha"`, `<PortalAuthBarra rotulo="Confira seu e-mail"`, `relogioDaEspera(`, `aria-disabled`, `clearInterval` e `onBeforeUnmount`;
- não contém `localStorage` nem `sessionStorage`;
- o texto «Pedir outro link» não está dentro de um elemento com a classe amarela (a mesma classe que a tela usa em «Enviar link»).

- [ ] **Step 2: Rodar e ver falhar.** Run: `pnpm vitest run test/app/telas-de-acesso.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar** como descrito.

- [ ] **Step 4: Rodar e ver passar.** Run: o comando do Step 2, depois `pnpm test` e o `vue-tsc`. Expected: PASS e exit 0.

- [ ] **Step 5: Encerrar a tarefa:** sem commit.

---

### Task 4: Definir senha: confirmar o convite, criar a senha e o link vencido

**Files:**
- Modify:
  - `app/pages/area-cliente/definir-senha.vue`
  - `test/app/telas-de-definir-senha.test.ts`: o texto do botão do portal muda.
  - `e2e/definir-senha.spec.ts`: só os locators que mudam de texto. **Não rodar.**
- Test: `test/app/telas-de-acesso.test.ts`

**Interfaces:**
- Consumes:
  - `RECURSOS_DO_PORTAL` e `senhaTemOTamanho`/`MINIMO_DA_SENHA` (Tarefa 1);
  - `PortalAuthBarra` e `AuthPasswordField textual` (Tarefa 2).

**A lógica do token não muda:**
- `credencialDaUrl`, `linkRecusadoNaUrl`, `verifyOtp` só no toque em «Continuar», o `replaceState` e o destino `/area-cliente?bemvindo=1` ficam como estão.
- Muda só a apresentação de cada `state`.
- Cada troca de estado leva o foco ao h1 da tela nova, que tem `tabindex="-1"`.
- O primeiro `<h1>` do arquivo continua contendo «Área do Cliente». O teste «cada título nomeia o próprio destino» lê o primeiro.

**`verificando`:** h1 «Seu acesso à Área do Cliente» e «Verificando o convite…».

**`confirmar` / `confirmando` (passo 2 do canvas):**
- h1 «Seu acesso à Área do Cliente».
- «A **{imobiliária}** criou seu acesso. Contratos, boletos, vistorias e extratos num lugar só, no celular ou no computador, a qualquer hora.» Sem nome de imobiliária, «A imobiliária criou seu acesso. …».
- Lista `<ul>` com `RECURSOS_DO_PORTAL` (título em negrito e descrição). Aparece em qualquer largura: no desktop ela repete o lado escuro, e o custo é pequeno perto de manter dois caminhos.
- «Em seguida você escolhe a sua senha.»
- `<PortalAuthBarra rotulo="Confirmar o convite">` com o botão amarelo «Continuar» («Conferindo o link…» e `disabled` em `confirmando`).

**`pronto` / `salvando` (passo 3 do canvas):**
- h1 «Crie sua senha da Área do Cliente».
- «Escolha uma senha para acessar seus contratos e documentos na {imobiliária}.» Sem nome, a frase termina em «documentos.».
- **«E-mail da conta»:**
  - um `input type="email" readonly autocomplete="username"` com o e-mail da sessão;
  - o e-mail é lido com `client.auth.getUser()` quando o estado vira `pronto`;
  - se a leitura falhar ou não houver e-mail, o campo não aparece (Review Focus 4).
- **«Nova senha»:**
  - `<AuthPasswordField id="senha" textual autocomplete="new-password" />` com `aria-describedby="regra-senha"`;
  - abaixo, `<p id="regra-senha">` com «Pelo menos {MINIMO_DA_SENHA} caracteres», com «✓» `aria-hidden` à frente quando `senhaTemOTamanho(password)`.
- **«Repita a senha»:** `<AuthPasswordField id="confirma" textual autocomplete="new-password" />`.
- **Erro de validação:**
  - vem de `validarNovaSenha(password, confirmPassword)`, chamada como hoje;
  - vai para baixo do campo que tem o problema: «senha» quando `!senhaTemOTamanho(password)`, senão «confirma»;
  - fica num `<p id="erro-senha"|"erro-confirma">` com «!» `aria-hidden`;
  - o campo ganha `aria-invalid="true"` e passa a ser descrito também por esse id. O `AuthPasswordField` precisa repassar `aria-invalid` e `aria-describedby` ao `input`, com atributos herdados ou props: escolha uma forma e mantenha o painel igual;
  - no envio com erro, o foco vai para esse campo.
- **Erro do servidor** (`friendlyErrorMessage`): continua num `role="alert"` acima dos campos.
- `<PortalAuthBarra rotulo="Criar senha">` com o submit amarelo «Criar senha e entrar na Área do Cliente» («Salvando…»).

**`invalido` (passo 2b do canvas):**
- Ícone de link quebrado, decorativo (`aria-hidden`).
- h1 «Este link não vale mais».
- «Este link já foi usado ou passou do prazo. Por segurança, cada link vale uma vez só e por pouco tempo.»
- «Se você já criou sua senha, é só entrar. Se não lembra ou ainda não criou, peça um link novo: ele chega no seu e-mail em instantes.»
- `<PortalAuthBarra rotulo="Link usado ou vencido">` com dois `NuxtLink`, empilhados nesta ordem:
  - amarelo «Pedir um link novo» → `/area-cliente/recuperar-senha`;
  - contornado «Entrar» → `/area-cliente/login`.
- Não há `<form>` neste estado. A barra funciona do mesmo jeito fora dele.

**Testes e e2e que mudam de texto:**
- `test/app/telas-de-definir-senha.test.ts:56`: `'Definir senha e entrar na Área do Cliente'` → `'Criar senha e entrar na Área do Cliente'`. O painel continua com `'Definir senha e entrar no painel'`.
- `e2e/definir-senha.spec.ts`:
  - `/Definir senha e entrar/` → `/Criar senha e entrar/`;
  - `getByRole('link', { name: /Ir para o login/ })` → `getByRole('link', { name: 'Entrar', exact: true })`.
  
  A asserção `/já foi usado ou passou do prazo/` continua valendo.

- [ ] **Step 1: Escrever as guardas que falham**

Em `describe('Área do Cliente: definir senha', …)`, `definir-senha.vue`:
- contém `RECURSOS_DO_PORTAL`, `readonly`, `autocomplete="username"`, `aria-invalid`, `senhaTemOTamanho(`, `validarNovaSenha(` e `getUser(`;
- contém `<PortalAuthBarra rotulo="Confirmar o convite"`, `rotulo="Criar senha"` e `rotulo="Link usado ou vencido"`;
- contém «Este link não vale mais» e «Se você já criou sua senha, é só entrar. Se não lembra ou ainda não criou, peça um link novo: ele chega no seu e-mail em instantes.»;
- não contém «Ir para o login».

Atualize também a linha 56 de `telas-de-definir-senha.test.ts` como acima.

- [ ] **Step 2: Rodar e ver falhar.** Run: `pnpm vitest run test/app/telas-de-acesso.test.ts test/app/telas-de-definir-senha.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar** a página e o repasse de atributos no `AuthPasswordField`; ajustar os dois locators do e2e.

- [ ] **Step 4: Rodar e ver passar.** Run: o comando do Step 2, depois `pnpm test` e o `vue-tsc`. Expected: PASS e exit 0.

- [ ] **Step 5: Encerrar a tarefa:** sem commit.

---

### Task 5: Sessão expirada no meio do uso

**Files:**
- Modify:
  - `app/layouts/portal.vue:42,205-216,234-238`
  - `app/composables/usePortalSessionExpired.ts`
- Test: `test/shared/portal-mobile.test.ts`

**Interfaces:**
- Consumes: `loginDaSessaoExpirada` (Tarefa 1).
- Changes: `reconnect(caminhoAtual: string): Promise<void>`. Leva a `loginDaSessaoExpirada(caminhoAtual)` depois do `signOut`. O caminho entra por parâmetro, e não por `useRoute()` dentro do composable, porque `flag()` é chamado fora de `setup` (pelo `portalFetch`), onde `useRoute` não vale.

**Layout:**
- **Faixa:** a de hoje continua com `role="alert"` e a frase «Sua sessão expirou. Entre novamente para continuar.».
- **Botão «Entrar de novo» na faixa:**
  - continua no desktop, chamando `reconnect(route.fullPath)`;
  - some em `@media (max-width: 767px)`, porque no celular ele mora na barra.
- **No `.dock`, antes de `#portal-acao`:**
  - `<div v-if="expired" class="barra-sessao" role="region" aria-label="Sessão expirada">`, com um único `button` amarelo «Entrar de novo» (largura total, 48 px);
  - `.barra-sessao` é `display: none` por padrão e só aparece em `@media (max-width: 767px)`, com o mesmo acabamento da `.barra-acao` do `PortalBarraAcao` (padding, borda de cima e fundo `--paper`).
- **`#portal-acao` ganha `v-show="!expired"`:**
  - a ação da página some sem desmontar, porque é o alvo do `Teleport` das páginas;
  - desmontar o alvo quebraria o teleporte, e a ação não voltaria depois do login sem recarregar.
- **O que não muda:** as abas, e o fato de a faixa não roubar o foco.
- **Fica para a fatia 7 («Estados»):** desativar com o motivo as ações dentro dos cartões («Já paguei: enviar comprovante» do canvas). A spec desta fatia pede só a barra.

- [ ] **Step 1: Escrever as guardas que falham**

Em `test/shared/portal-mobile.test.ts`, teste «sessão expirada: a barra do pé fica só com «Entrar de novo»», lendo `app/layouts/portal.vue`:
- contém `class="barra-sessao"`, `aria-label="Sessão expirada"` e `id="portal-acao" v-show="!expired"` (aceite os atributos em qualquer ordem, com regex);
- contém `reconnect(route.fullPath)`.

E `usePortalSessionExpired.ts` contém `loginDaSessaoExpirada(`.

- [ ] **Step 2: Rodar e ver falhar.** Run: `pnpm vitest run test/shared/portal-mobile.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar** como descrito.

- [ ] **Step 4: Rodar e ver passar.** Run: o comando do Step 2, depois `pnpm test` e o `vue-tsc`. Expected: PASS e exit 0.

- [ ] **Step 5: Encerrar a tarefa:** sem commit.

---

## Fora deste plano

| Item | Por quê |
|---|---|
| Acréscimos ao texto do e-mail de convite (boletos, «o link vale uma vez só», «entre sempre por…») e o rodapé em duas variantes | O canvas marca como proposta que «vai para revisão jurídica»; a spec da fatia não os inclui |
| Tela da Área do Cliente desligada (403) com o contato | É estado («indisponível»), da fatia 7 |
| Ações dos cartões desativadas com o motivo durante a sessão vencida | A spec desta fatia pede só a barra; o padrão de «desativado com motivo» é da fatia 7 (sem conexão) |
| Foco no `h1` da tela de volta depois do login | Cada página já cuida do próprio foco; mexer em todas é outra fatia |
| Barra que acompanha o teclado no iOS (`visualViewport`) | Custo de script contra uma tela de dois campos, em que o «Ir» do teclado envia |
| `?l=` no convite de conta nova (link de definir senha) | A spec do D12 fala de conta existente; o convite novo cai em `/area-cliente?bemvindo=1` e tem um contrato só |
| Painel (`/admin/login`, `/admin/definir-senha`) | Fora da Área do Cliente, e o `/admin` está sendo descontinuado |
