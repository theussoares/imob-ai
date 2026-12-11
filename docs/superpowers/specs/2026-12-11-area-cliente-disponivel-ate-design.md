# Área do Cliente: «disponível até» na locação encerrada, e aviso por e-mail antes do fim do acesso

Data: 2026-12-11 · Status: **aguardando aprovação do usuário**

Item B3 da tabela «Fora do escopo» de `2026-12-10-area-cliente-ui-design.md`, o primeiro da fila,
recomendado pelo jurídico. Decisões do usuário em 11/12, dadas na sessão mãe: tela e e-mail; os três
papéis; um aviso, 15 dias antes; devolução não acompanhada; entra junto com a flag `portal`.

## Motivo

Quando a locação é encerrada, o cliente mantém o acesso à Área do Cliente por
`PORTAL_ACESSO_DIAS_APOS_FIM` (90) dias e depois perde a locação de vista: o vínculo é apagado pelo cron
(`server/utils/portal-retencao.ts`). Hoje a tela diz só «Locação encerrada: os dados ficam só para
consulta.», sem prazo, e ninguém é avisado antes do corte. O jurídico recomendou dizer a data: quem
precisa guardar o contrato, os comprovantes ou os repasses tem que saber até quando consegue baixá-los.

A tela sozinha não basta, porque quem não entra mais no portal nunca a vê. Daí o e-mail.

## Escopo

### 1. A data no modelo
- **`disponivelAte: string | null`** (ISO `aaaa-mm-dd`) em `BasePortal` e em `ResumoLocacaoPortal`
  (`shared/models/portal-gestao.ts`). Calculado no mapper (`server/mappers/portal-locacao.mapper.ts`):
  `encerradaEm + PORTAL_ACESSO_DIAS_APOS_FIM`, só quando `locacaoFinal(status)` e `encerradaEm` existe.
- É o **último dia em que o cliente ainda entra**. `acessoPortalEncerrado` corta quando
  `encerradaEm < hoje − 90`, então no dia `encerradaEm + 90` ainda entra e no seguinte não. A função
  pura mora em `layers/gestao/domain/retencao-portal.ts`, ao lado do corte, para as duas regras não
  divergirem (`disponivelAte(encerradaEm)`), e o teste prova que no dia `disponivelAte` o acesso ainda
  vale e no dia seguinte, não.
- **Locação encerrada sem `encerradaEm`** (encerrada antes de o painel gravar a data): não tem corte, e
  `disponivelAte` vem `null`. A tela continua como hoje e ninguém recebe e-mail. Não se inventa data.
- Locação em curso: `null`.

### 2. A data na tela
- **Aviso de encerrada** (`linhasDaEncerrada` em `shared/utils/portal-estados.ts`): a primeira linha
  ganha «Disponível até 08/03/2027.» no fim, quando há data. Exemplos:
  - inquilino: «Locação encerrada: boleto e comprovante ficam só para consulta. Disponível até 08/03/2027.»
  - proprietário e fiador: «Locação encerrada: os dados ficam só para consulta. Disponível até 08/03/2027.»
  - A linha da vistoria de saída, quando existe, não muda.
- **Troca de contrato** (`PortalTrocaContrato.vue:103`): «Proprietário · Encerrada» vira
  «Proprietário · Encerrada · até 08/03» (dia e mês, para caber na linha a 188 px). Sem data, fica como
  hoje.
- Data em `dd/mm/aaaa` no aviso e `dd/mm` na troca, pelo formatador que a Área do Cliente já usa.

### 3. O e-mail
- **Quem recebe:** inquilino, proprietário e fiador com **vínculo** na locação
  (`gestao_portal_vinculos`), cadastro ativo e e-mail preenchido, pelo mesmo critério de
  `inquilinosParaAviso` (`server/utils/portal-avisos.ts`) sem o filtro de papel. Quem tem dois papéis
  na mesma locação recebe **um** e-mail. Quem tem duas locações encerradas recebe um por locação, cada um
  com o seu endereço.
- **Quando:** um aviso só, no primeiro dia (fuso do painel) em que faltarem
  `PORTAL_AVISO_FIM_ACESSO_DIAS` (15, constante nova em `shared/models/portal.ts`, que a política lê) dias
  ou menos para `disponivelAte`, enquanto o acesso ainda vale. É uma janela, e não um dia exato: se o
  cron falhar num dia, o aviso sai no seguinte.
- **Só com o portal ligado:** `areaClienteAtiva(tenantId)`, o mesmo critério dos outros avisos do portal.
- **Conteúdo** (`emailFimDeAcesso` em `server/utils/email-templates.ts`, no padrão dos outros, com
  `html` e `texto`):
  - assunto: «Seu acesso à locação termina em 08/03/2027»;
  - corpo: o primeiro nome, o endereço do imóvel, a data, «baixe o que quiser guardar até lá» e o botão
    para a Área do Cliente;
  - sem valor, CPF nem dado de outra parte;
  - remetente da imobiliária (`remetenteDoTenant`, `replyTo` do tenant), como os outros avisos.
- **Link:** `urlContratoPortal(origem, locacaoId, papel)` (D12), que abre na locação certa. Com dois
  papéis, vale o primeiro na ordem inquilino, proprietário, fiador.
- **Texto com a data real, nunca «em 15 dias»:** no primeiro dia depois do deploy, quem já estiver
  dentro da janela recebe o aviso com menos folga.

### 4. Registro de quem foi avisado
- **Migration `0071_portal_aviso_fim_acesso.sql`:**
  `alter table public.gestao_portal_vinculos add column if not exists aviso_fim_acesso_em timestamptz;`
  - Comentário no topo com o porquê: marcar o envio para o cron não repetir.
  - Rollback em `supabase/migrations/rollback/0071_rollback.sql`.
  - A tabela já tem RLS e `revoke all` do anon e do authenticated (0065), e a coluna herda.
  - **A migration vai no PR para o usuário aplicar.** Sem ela aplicada, o passo do cron falha no select
    da coluna e loga. O resto do cron (lembrete de leads, retenção) não pode cair junto: o passo roda
    dentro de um `try` próprio.
- O registro some junto com o vínculo no corte dos 90 dias. Não nasce prazo de guarda novo.

### 5. O passo no cron
- Entra no cron diário que já existe (`server/api/cron/leads-parados.get.ts`, 12:00 UTC), **depois** da
  revogação de acessos, em `server/utils/portal-retencao.ts` ou num arquivo irmão
  (`server/utils/portal-aviso-fim-acesso.ts`).
- Percorre os vínculos com `aviso_fim_acesso_em is null`, em lotes, como `revogarAcessos`. Para cada
  tenant com o portal ligado, pega as locações do lote que estão na janela (repository novo, no molde de
  `encerradasAntesDe`, escopado por `tenant_id`) e agrupa os vínculos por pessoa.
- **Reserva, envio e desfaz em caso de falha:**
  1. um `update ... set aviso_fim_acesso_em = now() where id in (...) and aviso_fim_acesso_em is null`
     devolve os ids reservados. Se não reservou nenhum, outra execução já pegou e pula;
  2. envia com `await`;
  3. se o provedor recusou ou lançou, volta a coluna para `null` nesses ids e loga
     `portal.aviso_fim_acesso` com tenant e locação, **nunca o endereço**. O cron tenta de novo no dia
     seguinte, enquanto houver janela.
- **Teto por execução** (constante) para não estourar o tempo da função da Vercel no primeiro dia.
  Primeiro vão as locações com a data mais próxima. O que sobrar vai no dia seguinte. Para a ordem valer,
  a varredura junta primeiro os candidatos da janela e só depois aplica o teto. A janela tem no máximo 15
  dias de encerramentos, então essa lista é pequena. Aplicar o teto lote a lote, na ordem do `id`,
  deixaria para depois justamente quem perde o acesso amanhã. (Decisão minha.)
- Endereço que o provedor recusa na hora é tentado de novo a cada dia até o fim da janela, no máximo 15
  vezes. Aceito: é o preço de não perder o aviso por uma falha passageira, e o log mostra o padrão.
  (Decisão minha.)
- A resposta do cron ganha a contagem `avisosFimDeAcesso`, como as outras.

### 6. Política de privacidade e LGPD (mesmo PR)
- `app/pages/privacidade.vue`, «Avisos por e-mail»: entra a frase «Quando a locação é encerrada, quem
  tem acesso a ela (quem aluga, o proprietário e o fiador) recebe um aviso
  a partir de {{ PORTAL_AVISO_FIM_ACESSO_DIAS }} dias antes de o acesso acabar, com o endereço do imóvel e a data.»
- Mesmo arquivo, item **Resend**: o aviso de fim de acesso entra na lista do que é enviado, e o que ele
  leva é o primeiro nome, o endereço e a data.
- `docs/runbooks/lgpd-site-publico.md`, linha «Avisos da Área do Cliente»: o aviso de fim de acesso, aos
  três papéis. Base legal: a mesma dos outros avisos do portal.
- `docs/runbooks/0037-lgpd-area-do-cliente.md`: o aviso entra onde o runbook lista os prazos do acesso.
- `test/server/privacidade-guardrail.test.ts`: o comentário da entrada `api.resend.com` passa a citar o
  aviso de fim de acesso.
- O que **não** muda: os 90 dias de acesso, os 5 anos de guarda, o webhook do provedor e o que se guarda
  sobre entrega.

### 7. Testes
- **Domínio:** `disponivelAte`, com o dia do corte e o dia seguinte, coerente com
  `acessoPortalEncerrado`. A janela do aviso, com:
  - o 16º dia antes (fora) e o 15º (dentro);
  - o último dia (dentro);
  - o dia seguinte (fora);
  - sem `encerradaEm` (fora);
  - fuso: 22h em Campo Grande.
- **Mapper:** `disponivelAte` em encerrada com data, em encerrada sem data e em locação em curso.
- **`linhasDaEncerrada`** com e sem data, e o rótulo da troca.
- **Template:** assunto e corpo com a data; sem valor, CPF nem e-mail de outra parte.
- **Passo do cron** com `fakeSupabase`:
  - dois papéis da mesma pessoa geram um envio e marcam os dois vínculos;
  - falha no envio volta a coluna para `null`;
  - a reserva vazia não envia;
  - o tenant com o portal desligado não envia;
  - nenhum endereço sai no log;
  - toda query leva `tenant_id`.
- **Política:** `privacidade-guardrail` continua passando.

## Fora do escopo, por decisão

| Item | Por quê |
|---|---|
| Acompanhar a devolução do e-mail e mostrar no painel | Decisão do usuário: o aviso é cortesia, o prazo vem da política e a data está na tela. Fica como item à parte, se a imobiliária pedir |
| Estender o acesso quando o e-mail volta | Mudaria a regra de 90 dias que a política promete |
| Segundo aviso, ou aviso no dia do encerramento | Decisão do usuário: um aviso, 15 dias antes |
| Outros e-mails ao proprietário e ao fiador (B10) | Este é o único. O resto do B10 continua fora |
| Data para encerrada sem `encerradaEm` | Não há corte para ela; inventar data seria prometer um prazo que não existe |
| Flag nova para o aviso | Decisão do usuário: entra junto com a flag `portal` |

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Tela e e-mail | Só a data na tela | Decisão do usuário: quem não entra mais no portal nunca veria a data |
| Os três papéis recebem | Só o inquilino, como os outros avisos | Decisão do usuário: o corte dos 90 dias vale igual para os três, e o proprietário é quem mais tem documento a guardar |
| Um aviso, 15 dias antes, por janela | Dia exato; dois avisos (30 e 7); aviso no encerramento | Decisão do usuário. A janela é para o aviso não se perder num dia em que o cron falhe |
| Devolução não acompanhada | Guardar e mostrar no painel; estender o acesso | Decisão do usuário: nada de dado novo de entrega nem de webhook novo |
| **Entra junto com a flag `portal`, sem flag nova.** Consequência aceita pelo usuário: no primeiro dia depois do deploy, quem estiver com 15 dias ou menos de acesso recebe o e-mail de uma vez, nas imobiliárias reais com o portal ligado, inclusive proprietários e fiadores, que nunca receberam e-mail do portal | Flag nova (`aviso_fim_acesso`), ligada só na demo | Decisão do usuário: o mesmo critério dos outros avisos do portal, e a decisão da spec da UI de não criar flag nova para a Área do Cliente |
| Registro em coluna no vínculo (`aviso_fim_acesso_em`, migration 0071) | Tabela nova de avisos enviados; entrada no histórico da locação | O vínculo já é pessoa × locação × papel, e o registro morre com ele no corte, sem prazo de guarda novo. A tabela genérica prepararia um futuro sem uso. O histórico guarda por 5 anos e disputa versão com o operador |
| Reservar, enviar e desfazer em caso de falha | Enviar e depois marcar | Duas execuções ao mesmo tempo (reexecução manual, cron repetido) mandariam o e-mail em dobro. Desfazer na falha mantém a nova tentativa no dia seguinte |
| Data calculada no servidor (`disponivelAte`) | Mandar `encerradaEm` e calcular na tela | A regra do corte fica num lugar só, ao lado de `acessoPortalEncerrado`, e o fuso do painel não precisa ir ao navegador |
| `dd/mm` na troca de contrato | `dd/mm/aaaa` | Cabe na linha a 188 px; o ano completo aparece no aviso da página |
| Frase da política: «a partir de» 15 dias antes | «15 dias antes», como estava | Decisão do usuário em 11/12: o cron também avisa com menos de 15 dias (primeiro dia após o deploy, cron parado, nova tentativa depois de falha), então «15 dias antes» seria falso nesses casos |

## O que fica para quem constrói

- O nome exato do arquivo do passo do cron, e o valor do teto por execução.
- O texto final do corpo do e-mail, dentro do que a seção 3 diz, no tom dos outros avisos de
  `email-templates.ts`.
- As etiquetas do envio para o provedor. Precisa conferir que o webhook (`avisoDoProvedor`) ignora esse
  tipo e responde 200, como faz com os avisos de boleto.
