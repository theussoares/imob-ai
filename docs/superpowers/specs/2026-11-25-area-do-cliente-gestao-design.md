# Área do Cliente ligada ao painel de gestão

Data: 2026-11-25 · Status: **design, aguardando aprovação final**

Continuação de `2026-11-16-gestao-locacao-design.md` e `2026-11-19-gestao-asaas-design.md`.
Mockup de referência: prints enviados pelo usuário em 25/11 (`prints.zip`, telas de desktop e celular
para inquilino, proprietário e fiador). Fora do repositório.

## Motivo

O `/admin` vai ser descontinuado aos poucos, e o que tem valor nele passa para o `/gestao`, melhorado.
A primeira peça é a Área do Cliente.

Hoje ela não serve a quem usa o gestão. O portal (`/area-cliente`) lê `contracts`, `contract_parties`,
`portal_users` e `contract_charges`, que só o `/admin` cadastra. A locação do gestão vive inteira no
jsonb de `gestao_locacoes` (0062), com pessoas e cobranças próprias. **Uma locação criada no gestão não
aparece para o inquilino.** Para a imobiliária, cadastrar cliente, contrato e cobrança no admin é
redigitar o que o gestão já tem.

"Melhorada", nas palavras do usuário, é **facilitar o lado da imobiliária**. É o critério de desempate
de toda decisão abaixo.

Situação no banco em 25/11 (leitura): a Olmi tem 0 locações no gestão, 1 contrato no admin, 0 clientes
com acesso ao portal e 14 imóveis de aluguel no catálogo (3 `rented`, 11 `active`). Os 15 acessos de
portal existentes são das contas `apresentacao` e `demo`. Nenhum cliente real usa o portal hoje.

## Escopo

### Lado da imobiliária (`/gestao`)

1. **Contrato já vigente.** Opção na "Nova locação" para cadastrar um contrato que já está rodando,
   sem passar pelas etapas de documentos.
2. **Fiador como pessoa.** Garantia do tipo "Fiador" passa a cadastrar a pessoa, não só texto livre.
3. **Liberar Área do Cliente** a partir da locação, para locatário, locador e fiador.
4. **Boleto anexado à cobrança**, com o PDF e, opcionalmente, a linha digitável.
5. **Conferência de comprovante** enviado pelo inquilino: aceitar ou recusar.
6. **Documento "visível ao cliente"**, chave liga/desliga por documento da locação.
7. **Financeiro como fila de trabalho**: grupos "Sem boleto", "Segunda via pedida" e "Comprovante a
   conferir".
8. **Permissão nova "Cobranças do aluguel"** (anexar boleto, ver a fila, aceitar ou recusar
   comprovante), sem acesso a comissão nem repasse. Por ora ligada só para **Dono** e
   **Jurídico/financeiro**.

### Lado do cliente (`/area-cliente`)

9. Portal **redesenhado conforme o mockup**, lendo **só** do gestão.
10. Três papéis: **inquilino, proprietário e fiador**, cada um com seu recorte.
11. Inquilino **envia comprovante** de pagamento e **pede segunda via** de boleto vencido (registra no
    gestão e abre o WhatsApp da imobiliária com a mensagem pronta).
12. Avisos por **e-mail**: boleto disponível, comprovante aceito, comprovante recusado.
13. **Retenção**: arquivos e dados do portal guardados até 5 anos após o fim do contrato; acesso
    revogado sozinho 90 dias após o encerramento.

## Fora do escopo, por decisão

| Item | Por quê |
|---|---|
| Integração com banco (Sicoob ou Asaas) | Entra em janeiro de 2027. Até lá, boleto à mão e conferência manual. O campo de boleto é desenhado para receber o `externo` da spec de 19/11 sem refazer nada. A Cora foi descartada (a Olmi não ficou com ela). |
| Envio de boletos em lote e leitura automática do PDF | Carteira pequena (3 imóveis alugados). A tela do Financeiro recebe isso depois, se a carteira crescer. |
| Fluxo de Solicitações (abrir pedido, caixa de entrada no gestão) | Decisão do usuário: por ora Solicitações e Ajuda mostram WhatsApp e e-mail da imobiliária. O fluxo completo vem com o projeto do chat. |
| Vendas no portal | Primeira entrega é só locação. |
| Avisos por WhatsApp | Projeto do chat. Aqui só e-mail. |
| Importar a carteira por planilha | Volume não justifica. "Contrato já vigente" resolve. |
| Desligar o `/admin` e apagar `contracts`/`contract_charges` | As tabelas ficam até o admin sair. Esta entrega só deixa de lê-las no portal. |
| Migrar os contratos do admin para o gestão | A Olmi tem 1 contrato no admin; é recadastrado à mão como "contrato já vigente". |
| Locações de exemplo para as contas `apresentacao` e `demo` | Decisão do usuário ("agora não"). Os 15 acessos dessas contas ficam com o portal vazio até alguém cadastrar locações no gestão delas. |
| Recepção com acesso às cobranças | A permissão nova existe, mas por ora só Dono e Jurídico/financeiro a têm. Ligar para a recepção é mudar a matriz depois, sem código. |

## Abordagens consideradas

| Abordagem | Custo | Situação |
|---|---|---|
| **1. Portal lê o gestão, reaproveitando o login do portal** (`portal_users`, convite, definição e recuperação de senha). Tabela nova liga o cliente à locação com o papel. Endpoints do portal leem o jsonb pelo mapper, com recorte por papel. | Reescreve as telas e endpoints do portal. Login, convite e RLS do portal ficam como estão. | **Escolhida**, com a variação do usuário: **só o `/gestao` como fonte**, sem caminho duplo com `contracts` |
| 2. Copiar locações do gestão para `contracts`/`contract_charges` para o portal atual funcionar sem mudança | Duas fontes de verdade para o mesmo boleto, sincronizadas por código | Descartada. A spec de 19/11 já tinha descartado, e vai contra desligar o admin |
| 3. Portal novo dentro do layer `gestao`, com login próprio | Refaz convite, senha e RLS já endurecidos (0037, 0053) | Descartada. Trabalho de segurança repetido, sem ganho |

**Backend real, não mock.** A regra "telas em mock antes do backend" era da fase de aprovação de telas.
A Olmi já usa o `/gestao` com backend, então esta entrega é real, atrás de flag.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Portal lê **só** o gestão. Endpoints e telas do portal que leem `contracts`, `contract_parties` e `contract_charges` saem | Manter as duas fontes, escolhidas por flag | Decisão do usuário. Ninguém real usa o portal; caminho duplo seria código a manter até o admin sair |
| Login do portal mantido (`portal_users`, `requirePortalUser`, convite, senhas) | Login próprio no gestão | Já testado (inclusive e2e) e endurecido |
| Pessoas da locação **são** os clientes. "Liberar Área do Cliente" é um botão por pessoa na locação, usando o e-mail já cadastrado | Cadastro de cliente separado, como no admin | É o "facilitar": o admin obriga a redigitar nome, CPF e e-mail em três telas |
| Mesma pessoa em vários papéis ou locações = **um** `portal_user` por e-mail na imobiliária, com vários vínculos | Um acesso por locação | A pessoa entra uma vez e escolhe; é o seletor "Visualizando como" do mockup |
| Tabela nova de vínculo (`tenant_id`, `locacao_id`, `papel`, `portal_user_id`, quem e quando), só service role, RLS ligada sem policy e `revoke all` de anon e authenticated | Vínculo dentro do jsonb da locação | O portal precisa achar "minhas locações" a partir do usuário; procurar dentro de jsonb de todas as locações não escala nem indexa |
| Recorte por papel **no mapper do servidor**, com teste de guardrail | Recorte na tela | Invariante nº 3: o que não pode sair não sai no JSON |
| Inquilino envia comprovante; a imobiliária confere (aceita ou recusa com motivo). A imobiliária **também** continua registrando pagamento direto, como hoje | Só a imobiliária marca | Decisão do usuário. Tira o comprovante do WhatsApp; em janeiro o banco confirma sozinho e a fila esvazia |
| Aceitar comprovante = `registrarPagamento` com o comprovante já anexado, no modal atual, com valor, data e forma pré-preenchidos | Caminho de baixa próprio | Um só caminho de baixa (saldo, parcial, encargos, histórico), como a spec de 19/11 já exige para o webhook |
| Boleto como campo opcional da `Cobranca`, apontando para o arquivo em `gestao_documentos` | Tabela de boletos | Mesmo lugar onde o `externo` (Sicoob/Asaas) entra em janeiro; a origem muda, a tela não |
| Arquivos de boleto e comprovante em `gestao_documentos` + bucket privado `gestao-docs` (0061), categoria `financeiro` | Bucket `portal-docs` | Reaproveita upload por URL assinada, conferência de formato e limite de 15 MB. O cliente só baixa por URL assinada emitida pelo servidor após checar o vínculo |
| Boleto anexado à **cobrança**, na locação, e o Financeiro mostra a fila | Tela de envio em lote | Volume pequeno (3 alugados). Decisão do usuário |
| "Pedir segunda via" registra o pedido no gestão **e** abre o WhatsApp com a mensagem pronta; atender = anexar o novo boleto | Só abrir o WhatsApp; ou só registrar no painel | Pedido do usuário. Só WhatsApp se perde na conversa; só painel ninguém vê a tempo. Os dois juntos: a fila mostra o que falta e a recepção é avisada onde já trabalha |
| Mensagem do WhatsApp sem CPF | Mensagem com todos os dados do cadastro | Ela fica no aparelho do cliente e no WhatsApp da imobiliária; o código da locação basta para achar a cobrança |
| Permissão nova (`PermChave`) "Cobranças do aluguel": anexar boleto, ver a fila, aceitar e recusar comprovante. Matriz padrão: Dono e Jurídico/financeiro `sim`, Recepção e Corretor `nao`. Quem tem `valores` continua podendo tudo isso | Ligar `valores` para a recepção; ou separar anexar (sem valores) de aceitar (com valores) | Decisão do usuário. Não abre comissão e repasse para quem só cuida de cobrança. Exige recorte "cobranças sem comissão e sem repasse" no mapper |
| Liberar e revogar o acesso ao portal: quem tem `convidar` | Permissão própria | Já é a permissão de "dar acesso a alguém" do painel |
| Retenção: comprovantes, boletos e dados do fiador guardados até **5 anos após o fim do contrato**, depois apagados por rotina; vínculos do portal revogados sozinhos **90 dias após o encerramento** | Guardar para sempre; apagar no encerramento | Cobrança de aluguel prescreve em 3 anos e a guarda fiscal costuma ser de 5. Aprovado pelo usuário; conferir com o jurídico da Olmi antes de publicar a política |
| Portal exige as flags `portal` **e** `gestao`. Quem tem só `portal` vê "nenhum contrato disponível" | Portal antigo até migrar; 403 | Minha decisão. Coerente com "só o gestão como fonte"; ninguém real está nessa situação |
| e2e do portal reescrito sobre locações do gestão | Manter o e2e sobre `contracts` | Minha decisão. O caminho antigo sai |
| "Contrato já vigente": etapas 2 a 6 marcadas como **dispensadas** ("contrato anterior ao sistema"), registradas na auditoria; documentos podem ser anexados depois sem bloquear | Passar pelas 8 etapas com "concluir sem documento" | Decisão do usuário. Não enfraquece o bloqueio das locações novas e deixa claro para sempre por que faltam documentos |
| Documento com chave **"visível ao cliente"**. Liga por padrão no contrato assinado e nos laudos de vistoria; desliga em todo o resto. Visível = todos os papéis vinculados àquela locação veem | Liberação por documento e por pessoa, como no admin | Inquilino não vê documento pessoal do locador e vice-versa, sem a imobiliária ter de pensar documento a documento |
| Avisos por e-mail (remetente por imobiliária, já existe) | WhatsApp | WhatsApp é o projeto do chat |
| Cores do **painel de gestão** (`gestao-tema.css`), com **tema claro e escuro**; o **logo da imobiliária** onde o mockup mostra "morada." | Verde fixo do mockup; cores do site da imobiliária | Decisão do usuário. O mockup define estrutura e componentes, não a paleta |
| Solicitações e Ajuda mostram WhatsApp e e-mail da imobiliária | Fluxo de pedidos | Decisão do usuário |
| Atrás das flags já existentes: `gestao` e `portal` em `tenant_features` | Flag nova | Sem migration de constraint; a Olmi liga quando quiser. Develop e produção dividem o banco |

## O que cada papel vê

O mapper decide. Tudo que não está na coluna do papel **não sai no JSON**.

| Informação | Inquilino | Proprietário | Fiador |
|---|---|---|---|
| Imóvel (endereço, tipo, foto do catálogo) | sim | sim | sim |
| Contrato: início, fim, dia de vencimento | sim | sim | sim |
| Valor do aluguel | sim | sim | sim |
| Cobranças: competência, vencimento, valor atualizado (multa e juros), situação | sim | situação de cada mês (paga, em aberto, em atraso), **sem** multa e juros | "em dia" ou "em atraso", meses em atraso e **valor em atraso** |
| Boleto (PDF, linha digitável) e "Pedir segunda via" | sim | não | não |
| Enviar comprovante e ver o estado dele | sim | não | não |
| Taxa de administração | **nunca** | sim | não |
| Repasses: aluguel, taxa descontada, valor repassado, data | não | sim | não |
| Documentos marcados "visível ao cliente" | sim | sim | sim |
| Dados pessoais das outras partes (CPF, telefone, e-mail) | não | não | não |
| Atividades recentes e notificações (sino) | do que ele vê | do que ele vê | do que ele vê |

## Fluxos

### Liberar acesso

Na locação, ao lado de cada pessoa (locatário, locador, cada fiador): botão **"Liberar Área do Cliente"**.
Exige e-mail cadastrado. O servidor procura um `portal_user` com aquele e-mail na imobiliária. Se não
houver, cria e manda o convite pela mesma regra de token do convite atual. Em seguida grava o vínculo.
Botão **"Revogar acesso"** remove o vínculo (o `portal_user` fica, porque pode ter outros vínculos).
Trocar o e-mail da pessoa na locação **não** move o acesso: o vínculo aponta para o `portal_user`.

### Boleto

Na cobrança: **"Anexar boleto"** (PDF; linha digitável opcional). Substituir é permitido e fica no
histórico. Ao anexar, e-mail "boleto disponível" para o inquilino com acesso. Depois do vencimento o
portal continua mostrando o boleto, com o valor atualizado calculado por nós e o botão **"Pedir
segunda via"**.

### Segunda via (pedido do usuário em 25/11)

1. No portal, em cobrança **vencida e não quitada** com boleto: botão **"Pedir segunda via"**.
2. O clique faz duas coisas:
   - **registra o pedido** na cobrança (quem, quando). No gestão a cobrança ganha o estado **"Segunda
     via pedida"**, com selo na cobrança e grupo próprio na fila do Financeiro;
   - **abre o WhatsApp da imobiliária** (`wa.me`) com a mensagem pronta: nome do inquilino, imóvel,
     código da locação, competência, vencimento original e valor atualizado. **Sem CPF** nem outro
     dado pessoal além do nome: a mensagem sai do aparelho do cliente e fica no histórico do WhatsApp.
3. O link do WhatsApp abre no próprio clique (navegador bloqueia janela aberta depois de uma resposta
   de rede); o registro vai em paralelo e, se falhar, o portal avisa e deixa tentar de novo.
4. Enquanto o pedido estiver em aberto, o portal mostra "Segunda via pedida em dd/mm". O botão de
   WhatsApp continua disponível (o cliente pode insistir), mas não cria um segundo pedido.
5. **Atender** = anexar o novo boleto na mesma cobrança. O pedido fecha sozinho, vai para o histórico,
   e o e-mail "boleto disponível" avisa o inquilino.
6. Imobiliária sem WhatsApp cadastrado: o pedido é registrado e o portal mostra o e-mail da imobiliária.

### Comprovante

1. Inquilino, na cobrança em aberto, em atraso ou parcial: **"Enviar comprovante"** (PDF, JPG, PNG ou
   WEBP, até 15 MB). Informa valor e data do pagamento, pré-preenchidos com o saldo e o dia de hoje.
2. Para o cliente, a cobrança aparece como **"Em conferência"** enquanto houver comprovante pendente.
   A situação interna (`situacaoCobranca`) não muda até a imobiliária decidir.
3. No gestão, o comprovante aparece na cobrança e no grupo **"Comprovante a conferir"** do Financeiro,
   para quem tem "Cobranças do aluguel" ou `valores`.
4. **Aceitar** abre o modal de recebimento atual, já preenchido, com o comprovante anexado. Confirmar
   chama `registrarPagamento`. E-mail "pagamento confirmado".
5. **Recusar** exige motivo. E-mail "comprovante recusado" com o motivo. O inquilino pode enviar outro.
6. Tudo entra no histórico da locação (`hist`) e na auditoria.

Gravação com a mesma concorrência otimista de `gestao_locacoes` (`versao`): o envio do inquilino e uma
edição no painel ao mesmo tempo não se sobrescrevem; quem perde recebe 409 e tenta de novo.

### Contrato já vigente

Na "Nova locação", opção **"Contrato já vigente"**. Pede partes, imóvel, valor, dia de vencimento,
início e fim, reajuste, taxa e garantia (com fiador, se for o caso). A locação nasce já no
acompanhamento, com as etapas 2 a 6 como **"dispensada: contrato anterior ao sistema"**. Cobranças e
repasses ficam acessíveis como em qualquer locação ativa.

## Portal (telas)

Estrutura do mockup: menu lateral (no celular, menu que abre por cima), **Visão geral, Meu imóvel,
Financeiro, Documentos, Solicitações**, cartão "Precisa de ajuda?" e **Ajuda**. Login igual ao mockup.

- **Paleta e tema:** tokens do gestão (`gestao-tema.css`) e mesma preferência claro/escuro/sistema do
  `useGestaoTema`. O portal renderiza no servidor; o tema precisa estar certo no primeiro quadro, sem
  piscar.
- **Logo da imobiliária** no lugar de "morada." (menu, login, rodapé). Sem faixa "Ambiente de
  demonstração", sem botão "Entrar na minha conta" com o usuário já logado.
- **Seletor "Visualizando como"** só aparece com mais de um papel. Com mais de uma locação (proprietário
  de vários imóveis, caso que o mockup não cobre), seletor de imóvel.
- **Visão geral:** cartões do mockup por papel (próximo aluguel, próximo repasse, situação da locação),
  imóvel ao lado, atividades recentes.
- **Financeiro (inquilino):** cobranças em aberto primeiro, com boleto, linha digitável copiável,
  "Enviar comprovante" e o estado; histórico abaixo. **Financeiro (proprietário):** extrato de
  repasses por mês. **Financeiro (fiador):** situação.
- **Meu imóvel:** dados do imóvel e do contrato do recorte. **Documentos:** os visíveis ao cliente.
- **Solicitações e Ajuda:** WhatsApp e e-mail da imobiliária.
- **Sino e atividades:** derivados do histórico da locação, filtrados pelo recorte do papel.
- No celular, o cabeçalho do mockup encavala breadcrumb, botão e avatar: corrigir.

## Privacidade (LGPD)

Muda **no mesmo PR**, conforme o CLAUDE.md:

- `app/pages/privacidade.vue`: o cliente passa a enviar **comprovante de pagamento** (arquivo com dados
  bancários) pelo portal; o **fiador** passa a ter dados pessoais cadastrados e acesso ao portal; prazo
  de guarda: **5 anos após o fim do contrato**, e acesso ao portal encerrado 90 dias após o fim. O
  prazo deve vir de uma constante única que a política lê (como `LEAD_RETENCAO_MESES`).
- `docs/runbooks/lgpd-site-publico.md` e `docs/runbooks/0037-lgpd-area-do-cliente.md`: base legal
  (execução de contrato) e a tabela.
- `test/server/privacidade-guardrail.test.ts` atualizado junto com a política, nunca sozinho.
- Preferência de tema fica no navegador (como no gestão), não em cookie.
- Segunda via pelo WhatsApp: o portal só monta um link `wa.me`; nada é enviado pelo servidor a
  terceiro. Conferir se a seção de WhatsApp da política (hoje sobre o clique do site público) cobre o
  portal, e ajustar o texto se não cobrir.

## Segurança

- `tenant_id` vem de `useTenantContext`; o cliente vem de `requirePortalUser`; as locações vêm **do
  vínculo**, nunca do corpo ou da URL sem checagem.
- Toda query por `serviceSupabase()` com `tenant_id` no `where`.
- Download de boleto, comprovante e documento: URL assinada curta, emitida depois de checar vínculo,
  papel e "visível ao cliente".
- Teste de guardrail do recorte: inquilino nunca recebe taxa nem repasse; fiador nunca recebe boleto,
  taxa, repasse nem multa e juros detalhados; proprietário nunca recebe multa e juros nem comprovante
  do inquilino; ninguém recebe CPF, telefone ou e-mail de outra parte.
- Teste do recorte do painel: quem tem só "Cobranças do aluguel" nunca recebe comissão nem repasse.
- Rodar o agente `tenant-security-reviewer` antes do commit.

## O que fica para o construtor

- Nome e forma exata da tabela de vínculo e da migration (padrão da casa: idempotente, comentário de porquê).
- Campos exatos de `boleto`, `comprovantesCliente` e `segundaVia` na `Cobranca`, e como entram no Zod
  do mapper.
- Texto exato da mensagem de segunda via e de onde sai o WhatsApp da imobiliária.
- Como "dispensada" entra em `concluidas` e no stepper sem quebrar `pendenciasEtapa`.
- Coluna de "visível ao cliente" em `gestao_documentos` e o padrão por requisito.
- Textos dos e-mails e das telas, seguindo o tom do mockup.
- Endpoints e páginas antigos do portal a remover, e o que o `/admin` ainda mostra sobre o portal.
- Divisão em fases para o plano.
