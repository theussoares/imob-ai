# Planos: novo Corretor (entrada) e Imobiliária Essencial

Rascunho. Limites e adicionais já estão na landing; a trava no sistema ainda não existe.

## Motivo

Hoje a landing vende dois planos: Corretor (R$ 149 com contrato, R$ 199 livre) e
Imobiliária (R$ 530 com contrato, R$ 580 livre). Hoje há um cliente pagante, a R$ 500. Falta uma porta de entrada
barata para o corretor que só quer anunciar, e falta um degrau entre o Corretor
atual e a Imobiliária para a imobiliária pequena, que precisa de contratos mas
não de Área do Cliente, vistoria e IA.

A concorrência com preço público (páginas oficiais, plano anual, consultadas em
2026-12-20) cobra pelo limite de imóveis, contratos e usuários:

| Concorrente | Plano | Preço/mês | Limites |
|---|---|---|---|
| Jetimob | Essential | R$ 269 | 250 imóveis, 2 usuários |
| Jetimob | Growth | R$ 479 | n/d |
| Jetimob | Aluguel Starter | R$ 190 | 50 contratos, 1 usuário |
| Kenlo | Prime | R$ 247 | 2 usuários, 100 contratos (Locação) |
| Kenlo | K | R$ 497 | 7 usuários, 175 contratos |
| Kenlo | usuário extra (Prime) | R$ 57 | |

Referências de terceiros, menos confiáveis 🟡: Tecimob R$ 129,90 com site e
R$ 19,90 por corretor extra; Simbo R$ 79; Loft/CRM R$ 65 por usuário.

## Escopo

Quatro degraus:

| Plano | Preço | Para quem |
|---|---|---|
| Corretor (novo) | R$ 39,90 na promoção até 31/01/2027, depois R$ 49,90 | Anunciar: postar, editar e remover imóveis, com página pública, domínio próprio e portais |
| Imobiliária Essencial (o antigo Corretor) | R$ 239,90 mensal, R$ 215,90 por mês no anual | Imóveis e contratos, com limites e adicionais |
| Imobiliária | R$ 500 mensal, R$ 450 por mês no anual (baixou de R$ 530) | Equipe, Área do Cliente, vistoria, IA |
| Sob medida | Sob consulta (mantém) | Redes e grandes carteiras |

### O que cada plano inclui

| Recurso | Corretor | Essencial | Imobiliária |
|---|---|---|---|
| Painel: postar, editar, remover imóvel | sim | sim | sim |
| Página pública do imóvel e catálogo | sim | sim | sim |
| WhatsApp em cada anúncio | sim | sim | sim |
| Funil de leads com retornos | não | sim | sim |
| Feed para ZAP, Viva Real e OLX | sim | sim | sim |
| Domínio próprio | sim | sim | sim |
| Painel de gestão de vendas e locações | não | sim | sim |
| Usuários | 1 | 3 | 8 |
| Imóveis ativos | 30 | 150 | 500 |
| Contratos ativos | não tem | 50 | 200 |
| Descrição por IA | não | não | sim |
| Área do Cliente (inquilino, proprietário, fiador) | não | não | sim |
| Vistoria digital | não | não | sim |
| Perfis com permissões, vários corretores | não | não | sim |

Limites de 20/12/2026, publicados na landing e no chat (`LIMITES` em
`moradi-roteiro.ts`) antes de o sistema travar: a trava é a próxima etapa.
Imóvel ativo é o publicado no site. Referências: Jetimob Essential 250 imóveis e
2 usuários a R$ 269; Kenlo Prime 2 usuários e 100 contratos a R$ 247, K 7 usuários
e 175 contratos a R$ 497. O Corretor é porta de entrada e não tem contratos.

Adicionais do Essencial e da Imobiliária (`ADICIONAIS`): pacote de +50 imóveis
por R$ 29,90 e usuário extra por R$ 39,90 por mês. O Corretor sobe de plano em vez
de comprar adicional. Referência de usuário extra: Kenlo R$ 57, Tecimob R$ 19,90.

## Fora do escopo por decisão

- Plano anual no Corretor. O anual existe na Imobiliária (R$ 450 contra R$ 500) e
  no Essencial (R$ 215,90 contra R$ 239,90), 10% nos dois; o Corretor é só mensal.
  A distinção atual entre contrato e mensalidade livre sai: vira mensal e anual.
- Tabela de planos no banco. Vale a decisão da spec da landing: preço é
  constante e muda raramente.
- Cobrança automática, pagamento e fatura por plano. As tabelas financeiras
  (0041 e 0042) seguem vazias; a cobrança continua manual.
- Cobrança de assinatura eletrônica por documento (o Jetimob cobra R$ 3,50).

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Renomear o antigo Corretor para Imobiliária Essencial e reusar "Corretor" para o plano de entrada | Chamar o novo de "Anunciante" ou "Solo" e manter o Corretor | O cliente de entrada se descreve como corretor; o nome fica mais óbvio. Custo: quem assina hoje o Corretor precisa ser comunicado. |
| Corretor a R$ 39,90 só na promoção e R$ 49,90 depois | Lançar direto a R$ 49,90 | A promoção tem prazo (31/01/2027, horário de Brasília) e cria urgência. O preço volta sozinho pela data em `PRECOS`, sem depender de deploy. |
| Na promoção, o preço de R$ 39,90 vale por 3 meses sem contrato, ou até o fim do contrato, de 6 ou 12 meses | Preço promocional para sempre, ou reajuste de todos em 01/02/2027 | Decisão do dono em 22/12/2026. O contrato não muda o valor, só garante o preço por mais tempo. |
| Preço único no Corretor, com ou sem contrato | Repetir os dois preços (contrato e livre) | Em R$ 40 a R$ 50 a diferença entre modalidades é pequena e só complica a página. |
| Teste de R$ 59,90 ou mais para quem entrar depois da promoção 🔴 | Fixar R$ 49,90 para sempre | O mercado com site vai de R$ 79 a R$ 130 (Simbo, Tecimob). R$ 49,90 é entrada, não preço de equilíbrio. A decisão é do dono do produto. |
| Essencial a R$ 239,90 | Manter em R$ 149 | Fica logo abaixo do Kenlo Prime (R$ 247) e do Jetimob Essential (R$ 269), que cobram por limites parecidos. |
| Limite de imóveis ativos e de usuários como métrica de valor, com pacotes adicionais | Preço fixo sem limite | Jetimob e Kenlo escalam por imóveis, contratos e usuários; o cliente grande paga mais. |
| Página pública no Corretor | Só painel, sem site | Decisão do dono: sem site o corretor não tem como mostrar o imóvel, e é o que justifica o preço mesmo abaixo do mercado. |
| Domínio próprio e feed de portais em todos os planos | Reservar os dois ao Essencial | Decisão do dono em 22/12/2026. Custo: a cerca do Essencial fica menor, e o registro do domínio pesa mais na mensalidade de R$ 39,90. |
| Painel de gestão no Essencial, com até 50 contratos | Gestão só na Imobiliária | Decisão do dono em 22/12/2026: o cartão já prometia contratos, e contrato sem o painel não entrega nada. A Imobiliária se separa por Área do Cliente, vistoria, IA, permissões e limites. |
| Funil de leads e contratos fora do Corretor | Dar tudo no Corretor | Com os limites de imóveis e usuários, é o que separa o Corretor do Essencial. |
| Área do Cliente, vistoria, IA e perfis só na Imobiliária | Levar para o Essencial | É o bloco que justifica R$ 500 contra R$ 239,90. |
| Imobiliária a R$ 500 mensal e R$ 450 no anual (era R$ 530 e R$ 580), substituindo contrato e mensalidade livre | Manter R$ 530 | Hoje há um cliente pagante, a R$ 500. Fica no preço dele e o preço novo vale para quem entrar. Fica ao lado do Kenlo K (R$ 497) e do Jetimob Growth (R$ 479). |
| Sem período de transição para o antigo Corretor | Preservar R$ 149 por 6 a 12 meses | Não há cliente nesse plano hoje, então não há base a proteger. |
| Anual pago mês a mês, por 12 meses; quem sai antes devolve só o desconto dos meses já pagos | Pagamento de uma vez, multa, ou saída sem custo | Decisão do dono em 22/12/2026. Pagar tudo de uma vez pesa para a imobiliária pequena; sem devolução, bastaria assinar o anual e sair no segundo mês para levar os 10%. |
| Anual com 10% no Essencial e na Imobiliária, sem anual no Corretor | Anual em todos, ou desconto maior | O plano de R$ 39,90 a R$ 49,90 não comporta desconto sem sumir a margem, e o anual serve para travar quem já subiu de degrau. |

## Riscos

- **Canibalização:** o Corretor tem página pública. Se o catálogo dele for
  tão bom quanto o do Essencial, o cliente fica no mais barato. Mitigação: a
  cerca de recursos acima e o limite de imóveis do Corretor.
- **Limite sem trava no servidor:** hoje preço é só texto na landing e no chat.
  Limite de imóveis e usuários exige checagem em `server/` (sempre por
  `tenant_id`, nunca do corpo da requisição) e mensagem clara ao bater no limite.
  É o maior item de trabalho.
- **Preço desalinhado:** `PRECOS` em `app/utils/moradi-roteiro.ts` alimenta a
  landing, o FAQ e o chat. Mudar um sem os outros deixa preços diferentes na
  mesma página.
- **Dados de terceiros:** os valores de Tecimob, Simbo e Loft são de
  comparadores. Os de Jetimob e Kenlo vêm das páginas oficiais. Reconferir
  antes de publicar.

## Perguntas em aberto

1. Os limites de imóveis, usuários e contratos precisam de revisão depois dos primeiros clientes reais?
2. Depois da promoção, o Corretor fica em R$ 49,90 ou sobe?
3. Quando o Corretor ganha plano anual, se ganhar?

## Arquivos que mudam na implementação (fora desta spec)

- `app/utils/moradi-roteiro.ts` (`PRECOS`, texto do chat)
- `app/components/MoradiLanding.vue` (cartões de plano, FAQ)
- Novo: limite de imóveis e usuários por plano no servidor, com testes.
- `app/pages/privacidade.vue` não muda: nenhum dado novo é coletado.
