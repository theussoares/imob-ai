# Classificados de imóveis em Três Lagoas — MVP

**Data:** 2026-12-16 · **Status:** design aprovado na conversa de 16/12, revisada por um construtor, aguardando aprovação do documento

## Motivo

A Moradi vende site e gestão para imobiliárias, e o funil depende de venda
direta. A ideia é um produto de entrada voltado ao morador: um site de
classificados (referência: Aluga Aí) onde **proprietários** anunciam imóvel de
graça e quem procura casa fala direto com eles pelo WhatsApp. A Moradi só
exibe; não intermedia, não cobra comissão, não responde pelo negócio.

O MVP existe para responder uma pergunta: **as pessoas usam e gostam de usar?**
Se sim, ele vira porta de entrada de proprietários e imobiliárias para a
Moradi e, depois, receita com anúncio em destaque.

Começa em Três Lagoas, com o próprio dono do produto cadastrando os primeiros
anúncios em conversa com proprietários.

### Como saber se deu certo

Em **60 dias a partir do lançamento**:

| Meta | Valor | Por que importa |
|---|---|---|
| Anúncios ativos | 30 | O site precisa de oferta para valer a visita |
| Proprietários que se cadastraram **sozinhos** | 10 | A principal: diz se o site anda sem alguém empurrando |
| Cliques no WhatsApp (total) | 100 | Diz se quem procura está encontrando |

Essas três metas são o topo do painel de quem administra.

## Escopo

### Público e endereço

- Site em **`imoveis.usemoradi.com.br`**, debaixo da marca Moradi.
- Só **proprietário pessoa física** anuncia. Imobiliária e corretor ficam para
  depois.
- Imóveis dos clientes Moradi **não** entram no MVP.
- Aluguel e venda.

### O site para quem procura

- **Layout Portal** (`app/components/layout-portal/`, já liberado em
  `SITE_LAYOUT_PRONTO`), com busca, filtros, bairros com contagem e página do
  imóvel. O que vem por cima:
  - **Botão de WhatsApp do anúncio** leva ao número do proprietário, e não ao
    da imobiliária como nos sites de clientes. O número **não vem** no HTML
    nem no JSON da página: o botão chama um endpoint, que registra o clique e
    devolve o link `wa.me` (ver Segurança);
  - **Selo "direto com o proprietário"** em todo anúncio;
  - **"Denunciar anúncio"** em cada imóvel: motivo de uma lista fechada mais
    texto opcional, sem pedir dado de quem denuncia. Cai na fila de moderação;
  - **"Anuncie seu imóvel"** leva ao cadastro do anunciante.
- **Só o bairro é público**, nunca rua nem número (como no resto do catálogo).

### Quem anuncia (painel novo, simples, celular primeiro)

- **Conta:** nome, e-mail, WhatsApp e aceite dos termos de uso e da política de
  privacidade. Login pelo Supabase Auth.
- **Anúncio:** aluguel ou venda, tipo, preço, bairro, quartos, banheiros,
  vagas, área, descrição, até **15 fotos** e o WhatsApp de contato (por padrão,
  o da conta).
- **Limite de 3 anúncios ativos por conta.** Segura o corretor que se passa por
  proprietário, e mais tarde vira a diferença entre planos.
- **Ações:** criar, editar, tirar do ar, marcar como alugado ou vendido,
  renovar, excluir a conta.
- **Desempenho de cada anúncio** (ver Rastreamento).
- **Cadastro em nome de outra pessoa.** Quem administra pode criar a conta e o
  anúncio de um proprietário com o e-mail dele. O proprietário recebe um link
  para **assumir a conta**, e é nesse momento que aceita os termos. Até ele
  assumir, o anúncio fica sob responsabilidade de quem administra e registra
  quem cadastrou e quando o proprietário consentiu (de forma verbal, na
  conversa).

### Moderação

- Todo anúncio novo entra **em análise** e só vai ao ar depois de aprovado à
  mão.
- **Aviso:** a cada anúncio ou denúncia nova, um e-mail para quem administra
  com link direto para a fila. Usa o `server/utils/mailer.ts`, como o aviso de
  lead (`2026-09-25-aviso-de-lead-design.md`).
- **Fila no `/gestao` do tenant de classificados:** anúncios em análise (com
  fotos e dados), denúncias, e os botões aprovar e recusar. Recusar exige
  **motivo**, que vai por e-mail ao anunciante. Ele corrige e reenvia, sem
  recomeçar.
- **O WhatsApp é conferido antes da primeira aprovação.** Quem modera manda
  uma mensagem ("recebemos seu anúncio...") para o número informado e só
  aprova depois da resposta. Na fila, o botão aprovar fica bloqueado até
  marcar "número conferido", e a data fica registrada. Trocar o número de um
  anúncio já aprovado exige nova conferência. Não há SMS nem verificação
  automática: seria um serviço externo a mais, e com o volume do começo a
  conferência à mão dá conta e ainda abre conversa com o proprietário.
- **Fotos em análise não são públicas.** O anunciante envia pelo servidor
  para um bucket **privado** de espera; ao aprovar, as fotos são copiadas para
  o `property-images` público. Ver Decisões.
- **Editar um anúncio aprovado:** preço e "alugado/vendido" mudam na hora.
  Para texto, fotos, tipo ou bairro, a **versão aprovada continua no ar**, e a
  alteração fica guardada na tabela lateral (fotos novas no bucket de espera)
  até você aprovar. Aprovou, a alteração substitui a versão no ar; recusou, a
  versão no ar continua e o anunciante recebe o motivo.
- **Resposta da página por situação:** um anúncio que nunca foi ao ar responde
  **404**, para não revelar que existe. Um que saiu do ar (expirou, alugou ou
  vendeu) responde **410**, como o resto do catálogo.

### Ciclo de vida do anúncio

```
dia 0    aprovado → no ar
dia 30   sai do ar → e-mail ao anunciante:
           "ainda disponível? reative por mais 30 dias"
           "já alugou/vendeu? confirme" + "foi por aqui? sim/não"
dia 60   sem resposta → fotos, texto e WhatsApp apagados
```

- O prazo conta da **última** aprovação ou renovação.
- Ao apagar, fica um **registro mínimo sem dado pessoal**: tipo, finalidade,
  bairro, faixa de preço, quantos dias ficou no ar, como terminou (alugou ou
  vendeu, pelo site ou não, ou expirou sem resposta) e os contadores de
  desempenho. É o dado que mede o MVP e que, depois, sustenta a venda de
  destaque.
- Roda no cron diário da Vercel. O plano Hobby só aceita uma execução por dia,
  e o ciclo não precisa de mais que isso.

### Rastreamento próprio (sem GA4, GTM, cookie ou pixel)

**Vercel Analytics e Speed Insights desligados** no tenant de classificados:
`app/plugins/observabilidade.client.ts` não injeta nenhum dos dois quando o
recurso `classificados` está ligado. Os números ficam num lugar só, e a
política desse site não cita estatísticas processadas nos Estados Unidos. O
custo é perder o monitoramento de velocidade da Vercel nesse site.

Endpoint nosso, no padrão de `server/api/whatsapp-clicks.post.ts`: o servidor
valida, deduplica e grava por `serviceSupabase()`, e a tabela fica fechada para
o `anon`.

**Eventos** (lista fechada): visita de página, busca (com os filtros usados),
**busca sem resultado**, aparição do anúncio na lista de resultados,
abertura do anúncio, clique no WhatsApp, denúncia, e as etapas do cadastro do
anunciante (começou, enviou fotos, concluiu).

**Origem:** os links divulgados levam `?origem=<canal>` (por exemplo
`instagram`, `facebook`, `grupo-centro`). O site guarda a origem só no evento
de chegada, junto com o domínio de referência. Os eventos seguintes do mesmo
visitante no mesmo dia herdam essa origem no servidor, pelo código do dia (a
seguir), sem nada gravado no aparelho.

**Clique no WhatsApp:** no tenant de classificados, o clique é gravado **só**
na tabela de eventos nova, e não em `whatsapp_clicks`. Aquela tabela guarda
`ip_hash` com sal fixo (0046), o que desfaria o anonimato do sal diário.

**Visitante único sem cookie e sem IP guardado:** código =
`sha256(sal_do_dia + ip + user-agent)`. O sal é sorteado a cada dia, guardado
no banco e **apagado** no dia seguinte pelo cron. O "dia" vai de 00:00 a 23:59
no horário de Brasília, tanto para o sal quanto para os contadores. O sal do dia
D é apagado pelo cron de D+1, que roda às 9h de Brasília (`nuxt.config.ts`). Depois disso, ninguém consegue
ligar o código a uma pessoa. O IP nunca é gravado. Limites conhecidos, e
aceitos: a mesma pessoa em dois dias conta duas vezes, e o CGNAT das operadoras
móveis junta ou separa pessoas. Serve para ver tendência, não para contar
gente com exatidão.

**Aparições na busca:** uma chamada por página de resultados com os códigos
exibidos. Grava **um contador por anúncio por dia**, não uma linha por
aparição.

**Quem administra vê:** as três metas; visitantes, buscas e cliques por dia;
origem dos visitantes e dos cliques; buscas sem resultado (bairro, tipo e faixa
de preço que as pessoas procuram e não acham); o funil de cadastro do
anunciante; anúncios por situação.

**Quem anuncia vê, por anúncio:** aparições, aberturas, cliques no WhatsApp,
taxa de cada passo, origem e gráfico por dia (7 e 30 dias).

```
Casa 3 quartos · Jardim Alvorada        últimos 30 dias
  aparições na busca   1.240
  aberturas do anúncio   184   (15%)
  cliques no WhatsApp     11   (6%)
  de onde vieram: grupos de WhatsApp 52% · Instagram 30% · Google 18%
```

**Proteção dos números:** robôs são filtrados pelo user-agent. Abertura e
clique contam **uma vez por visitante, por anúncio, por dia**. Sem isso, o
próprio anunciante incha o número recarregando a página, e o dado que vai
sustentar a venda de destaque perde o valor.

### Privacidade e termos

- **Política de privacidade do site de classificados**, no mesmo
  `app/pages/privacidade.vue`, com seções que só aparecem quando o recurso
  `classificados` está ligado. Assim o guardrail continua lendo um arquivo só.
  Ela descreve:
  os dados do anunciante, o WhatsApp do anunciante tornado público por escolha
  dele, o rastreamento sem cookie com sal diário, os prazos (30 e 60 dias do
  anúncio, retenção dos eventos) e o e-mail como serviço externo.
  `test/server/privacidade-guardrail.test.ts` e
  `docs/runbooks/lgpd-site-publico.md` mudam junto.
- **Termos de uso:** a Moradi exibe anúncios e não participa da negociação; o
  anunciante declara ser o proprietário ou ter autorização; as regras de
  moderação e de denúncia. **Pedem revisão jurídica antes do lançamento**, e
  este documento não substitui essa revisão.

## Fora do escopo, por decisão

- **Imóveis dos clientes Moradi no site.** Exigiria uma leitura que cruza
  tenants e disputaria o Google com o próprio cliente: a OLMI está no topo para
  "imóveis para alugar em Três Lagoas".
- **Imobiliárias e corretores anunciando.** Cadastro em lote, CRECI e
  aprovação de 80 anúncios de uma vez são outro produto.
- **Cobrança e destaque pago.** Vêm depois que as metas forem atingidas. O
  rastreamento já nasce pensando nisso.
- **Comparação com a média do bairro** no painel do anunciante. Precisa de
  volume para a média valer.
- **Cookie, visitante que volta em outro dia, GA4/GTM.** Exigiriam o banner que
  bloqueia o script até o aceite.
- **Aviso por WhatsApp** (para o anunciante ou para quem administra). Depende
  da verificação da empresa na Meta. Primeiro só e-mail.
- **Mapa com ponto do imóvel, condomínio e IPTU.** Os mesmos motivos da spec dos
  layouts.
- **Identidade visual e kit de posts** (Instagram, Facebook, grupos de
  WhatsApp). É trabalho de marca, sem dependência do código, e tem rodada
  própria. Este documento só assume que o site usa as cores e fontes da Moradi
  (amarelo-ipê `#F4B400`, grafite, Schibsted Grotesk e Figtree) até a submarca
  existir.

## Abordagens

| Abordagem | O que custa | Situação |
|---|---|---|
| **Um tenant de classificados + tabela lateral.** O anúncio aprovado é uma linha normal em `properties` do tenant `imoveis`. O que é só de classificado (dono, WhatsApp, situação na moderação, prazos, motivo de recusa, quem cadastrou) fica numa tabela 1:1 ao lado | O telefone do proprietário passa a ser público, mas só pelo endpoint do clique, nunca no payload da página. `properties` ganha um segundo tipo de dono dentro de um tenant | **Escolhida.** Busca, páginas de bairro, SEO, sitemap, fotos e o layout Portal vêm prontos, uns 70% do site |
| Tabelas próprias (`anuncios`, `anunciantes`) no mesmo app e banco | Busca, bairro, sitemap e SEO refeitos; o Portal precisaria de um adaptador | Descartada. Zero risco para os imóveis dos clientes, mas o dobro do trabalho para um MVP |
| App e banco separados | Deploy, login, catálogo e pipeline de fotos duplicados | Descartada. Isolamento total que um teste de ideia não justifica |

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Subdomínio da Moradi | Marca e domínio próprios | Nenhuma marca nova a construir para validar; migra com 301 se der certo |
| Tenant + tabela lateral | Tabelas próprias | Reaproveita o catálogo inteiro; ver Abordagens |
| Recurso `classificados` em `tenant_features`, ligado só no tenant `imoveis` (e na demo para teste) | Checar o slug no código | Develop e produção dividem o banco; os endpoints do anunciante são globais e precisam de uma trava que não dependa de nome |
| Anúncio pendente, recusado ou expirado fica `draft` em `properties`, e a situação real vive na tabela lateral | Novos valores no enum `property_status` | O enum é lido por todo o catálogo e pelo painel dos clientes, e `draft` já fica fora do site. O `encerrado.get.ts` precisa distinguir, pela tabela lateral, o anúncio que nunca foi publicado (404) do que saiu do ar (410) |
| Registro mínimo sem dado pessoal sobrevive à exclusão | Apagar tudo no dia 60 | Sem ele, não há como medir o MVP nem vender destaque. O peso no banco são as fotos, não a linha |
| Limite de 3 anúncios ativos | Sem limite | Freio barato contra corretor disfarçado; vira degrau de plano |
| Fotos em análise num bucket privado, copiadas ao aprovar | Upload direto no bucket público | Com o bucket público, qualquer pessoa teria um link aberto no nosso domínio para uma imagem que ninguém moderou |
| Edição de texto ou fotos espera aprovação com a versão antiga no ar | Tirar o anúncio do ar até aprovar | Fora do ar a página responderia 410, e o Google trataria a URL como encerrada para sempre. O bucket de espera, que já existe por causa das fotos, deixa a versão pendente barata |
| Anúncio nunca publicado responde 404 | 410, como o `draft` de hoje | O 410 revela que o anúncio existe |
| Preço e "alugado/vendido" mudam sem moderação | Tudo volta para análise | Baixar o preço é a edição mais comum e não abre espaço para golpe |
| Sal diário apagado pelo cron | Sal fixo, como o `ip_hash` dos cliques (0046) | Sal fixo deixa o código ligável à mesma pessoa para sempre; com o sal diário apagado, vira anônimo |
| Origem herdada no servidor pelo código do dia | Guardar a origem no `sessionStorage` | Armazenar no aparelho entra no mesmo debate do cookie; a política promete não gravar nada |
| Contador diário para aparições | Uma linha por aparição | Uma página de resultados mostra uns 20 cards; linha por aparição incharia a tabela sem ganho |
| Moderação no `/gestao` do tenant `imoveis` | Tela no `/admin` | O `/admin` está sendo descontinuado |
| Telas construídas já com backend | Telas do `/gestao` primeiro em mock (decisão de 17/11) | A regra valia para o módulo de gestão das imobiliárias. A fila e o painel do anunciante são simples, e o MVP precisa de dado real desde o primeiro anúncio |
| WhatsApp conferido à mão por quem modera | Verificação por SMS ou WhatsApp automático | Seria um serviço externo novo, que mexe na política e esbarra na Meta. O volume do começo cabe na conferência manual |
| Vercel Analytics desligado nesse site | Manter, como em todo tenant | Rastreamento duplicado e uma transferência internacional a mais na política |
| WhatsApp devolvido só pelo endpoint do clique | Número no payload da página | Com o número no HTML, um robô coleta todos os telefones de uma vez. Pelo endpoint, cada número custa um clique, com limite de frequência |
| Aviso por e-mail | WhatsApp ou automação externa | O e-mail já existe e funciona; WhatsApp depende da Meta |
| Conta criada em nome do proprietário, assumida por link | Anúncio na conta de quem administra | Só assim o proprietário vira usuário, que é o objetivo; e é no "assumir" que ele aceita os termos |

## Segurança: o que não pode vazar

Este é o primeiro produto da Moradi em que **qualquer pessoa cria conta**. Até
aqui, só entrava no sistema quem a imobiliária convidava. Isso muda o modelo
de ameaça: o atacante agora pode ser um usuário logado legítimo.

### O que é dado sensível aqui

| Dado | Quem pode ver |
|---|---|
| E-mail e nome do anunciante | Ele mesmo e quem modera. **Nunca** público |
| WhatsApp do anúncio | Público por escolha do anunciante, mas **só** pela resposta do endpoint do clique |
| Fotos e texto em análise | O anunciante e quem modera, por URL assinada de curta duração |
| Denúncias | Só quem modera. Não guardam dado de quem denunciou |
| Eventos de rastreamento | Agregados: quem modera vê tudo, o anunciante só o dos próprios anúncios |
| Dados de quem administra e dos clientes Moradi | Nada do tenant `imoveis` alcança outro tenant |

### Ameaças e defesas

- **Anunciante lendo ou editando o anúncio de outro.** Toda rota do anunciante
  filtra por `tenant_id` (de `useTenantContext`, invariante 1) **e** pelo dono
  (o id do usuário da sessão), nunca por id vindo do body. Teste com
  `fakeSupabase`: o usuário A pede o anúncio, as fotos pendentes e o desempenho
  do anúncio de B e recebe 404 em todos.
- **Usuário logado lendo tabela pelo `/rest/v1`.** As tabelas novas nascem com
  `revoke all ... from anon, authenticated` (padrão da 0059) e só são lidas
  pelo servidor, via `serviceSupabase()` com o filtro acima (invariantes 2 e 4).
- **Sessão de outro papel.** O Supabase Auth é um pool só: a mesma pessoa pode
  ser membro de painel, cliente da Área do Cliente e anunciante. A autorização é
  sempre pela tabela do papel, nunca pela simples existência de sessão. Ser
  anunciante não dá acesso ao `/gestao`, e ser membro de outra imobiliária não
  dá acesso à fila.
- **Coleta em massa de telefones.** O WhatsApp não está no HTML, no JSON da
  página nem no sitemap. O endpoint do clique devolve um número por vez, com
  limite de frequência por visitante (código do dia). Por anúncio não há
  bloqueio: na implementação o teto por anúncio virou só alerta em log
  (`classificados.contato.pico`), porque bloquear deixava qualquer um derrubar
  o "Falar no WhatsApp" do anúncio de outra pessoa com dois IPs.
- **Payload público com coluna interna (invariante 3).** As colunas da tabela
  lateral entram em `INTERNAL_PROPERTY_COLUMNS`/`INTERNAL_MODEL_KEYS` do
  `public-payload-guardrail.test.ts`, e a leitura pública lista colunas
  explicitamente. O teste cai se e-mail, WhatsApp, dono ou situação da
  moderação aparecerem no catálogo.
- **Revelar anúncio que não foi ao ar.** Nunca publicado responde 404, e as
  fotos pendentes ficam no bucket privado.
- **Abuso de formulário** (cadastro, denúncia, eventos). Os endpoints são
  públicos e têm limite de frequência. O e-mail precisa estar confirmado antes
  do primeiro envio para análise. Sem CAPTCHA de terceiro, porque seria script
  externo e mudaria a política.
- **Link para assumir a conta** (cadastro feito por quem modera): de uso único
  e com validade curta, pelo convite do Supabase Auth. Expirou, gera outro.
- **Dado pessoal em log.** `server/utils/log` não registra e-mail, telefone nem
  IP. Registra o id do anúncio e o do usuário.
- **Dado que sobra.** No dia 60 e na exclusão de conta somem o nome, o e-mail,
  o WhatsApp, as fotos (inclusive as pendentes) e o texto. Fica só o registro
  mínimo sem dado pessoal. O sal diário apagado torna os eventos anônimos.
- **Revisão antes de cada commit** que toque `server/`, `supabase/migrations/`
  ou os mappers: rodar o agente `tenant-security-reviewer` do repositório.

### Invariantes do CLAUDE.md, resumidos

- **1:** `tenant_id` do contexto, mais o dono do anúncio em toda rota do
  anunciante.
- **2:** `serviceSupabase()` sempre com `tenant_id` e dono no `where`.
- **3:** nenhuma coluna da tabela lateral no payload público. O WhatsApp sai
  só pelo endpoint do clique.
- **4 (escrita pública pelo endpoint):** eventos, denúncias e anúncios nunca
  aceitam `insert` do `anon`. As tabelas novas nascem com `revoke all ... from
  anon, authenticated`, como a 0059. O anunciante loga como `authenticated`, e
  revogar só do `anon` deixaria qualquer usuário logado ler a tabela pelo
  `/rest/v1`.

## Deixado para quem constrói

- Nomes de tabelas, colunas e rotas.
- Layout das telas do anunciante e do painel. Seguem o Portal e a identidade
  atual da Moradi.
- Retenção dos eventos brutos. Sugestão: 180 dias, com os contadores diários
  agregados mantidos sem prazo, porque não têm dado pessoal.
- Lista exata de motivos de denúncia e de recusa.
- Compressão e limite de tamanho das fotos, seguindo a 0048.

## Implantação

1. Migrations: tabela lateral, eventos, contadores diários, sal diário,
   denúncias, e o recurso `classificados`.
2. Criar o tenant `imoveis` com layout Portal e ligar o recurso.
3. Deploy com o recurso desligado em produção; testar na demo.
4. Política, termos e revisão jurídica.
5. Ligar no tenant `imoveis`, cadastrar os primeiros anúncios, divulgar com
   `?origem=` e marcar a data de lançamento (o dia 0 das metas).
