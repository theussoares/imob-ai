# Classificados: lançamento

Spec: `docs/superpowers/specs/2026-12-16-classificados-design.md`. Política e
parecer: `docs/runbooks/lgpd-site-publico.md` (seção "Classificados"). Plano:
`docs/superpowers/plans/2026-12-17-classificados.md`.

O recurso fica **desligado em produção** até o passo 3. O código já está no ar
depois do merge, mas tudo atrás de `exigirClassificados`/`tenant.classificados`:
sem a linha em `tenant_features`, nenhuma rota responde, `/termos` dá 404, o
rastreamento não grava e a política não ganha as seções novas.

## Antes de tudo: o único projeto Supabase é produção

Não existe projeto de teste do Supabase para este repositório (develop e produção
dividem o banco). Quem vai aplicar decide **onde ensaiar**: um branch do Supabase,
um projeto novo restaurado do schema, ou um banco local com `supabase start`. O
ensaio não é opcional: o passo 1 manda rodar cada migration **duas vezes**.

Não houve ensaio nesta sessão (não havia banco com estas migrations), e a
conferência no navegador também ficou para depois, com mocks.

## Bloqueios de lançamento (resolver antes do passo 3)

- [ ] **Revisão jurídica** dos termos (`app/pages/termos.vue`, aviso no topo do
      arquivo) e das bases legais propostas em `lgpd-site-publico.md` Q1
      ("Classificados"). Em especial: consentimento verbal do cadastro em nome
      do dono, e a regra de a conta ir junto com o último anúncio apagado pelo
      ciclo (abaixo, "A conta sai com o último anúncio").
- [ ] **Segredos de produção**: `RATE_LIMIT_IP_SALT` definido (sem ele
      `requestIpHash` devolve nulo e o limite de cadastro, denúncia e recuperação
      de senha **não roda**, em silêncio além de um `logWarn`), e `MAIL_FROM` /
      remetente do tenant verificados na Resend.
- [ ] **Identidade**: o texto do selo é a constante `SELO_ANUNCIO` em
      `shared/models/classificados.ts`; a sessão de identidade pode trocá-lo
      ("Direto com o dono", "Direto com o proprietário"). Só essa linha muda.

## 1. Aplicar 0081, 0082 e 0083

Ordem: **0081, 0082, 0083** (a 0082 e a 0083 dependem das tabelas e do enum da
0081). Os rollbacks estão em `supabase/migrations/rollback/`.

Cada uma, **duas vezes seguidas** no banco de ensaio, sem erro na segunda:

```bash
# psql contra o banco de ENSAIO (ou cole o arquivo no SQL Editor dele)
psql "$DATABASE_URL_ENSAIO" -v ON_ERROR_STOP=1 -f supabase/migrations/0081_classificados.sql
psql "$DATABASE_URL_ENSAIO" -v ON_ERROR_STOP=1 -f supabase/migrations/0081_classificados.sql   # idempotência
# idem 0082 e 0083
```

Notas:

- A 0081 e a 0083 foram **editadas no próprio arquivo antes de qualquer
  aplicação**. Não há versão antiga rodando em lugar nenhum; **o arquivo do
  branch é a fonte da verdade**. Não procure um "diff entre versões".
- A 0081 refaz a constraint `tenant_features_feature_check` com a lista da 0072
  mais `classificados`. Se alguém tiver acrescentado outro recurso desde então
  (branch das 0073/0074, reservadas), **conferir a lista** no banco antes:
  recriar com lista menor derruba a migration (lição da 0056).
- Depois de aplicar em produção: `select count(*) from classificados_sal;` e
  `\d classificados_eventos` para ver que as tabelas existem, vazias, e com RLS
  (`relrowsecurity = true`, sem policies, sem GRANT para `anon` e `authenticated`).

## 2. Criar o tenant `imoveis`

```sql
insert into public.tenants (slug, name, city, state, site_layout, brand_primary, brand_accent, active)
values ('imoveis', 'Moradi Imóveis', 'Três Lagoas', 'MS', 'portal', '#2B2420', '#F4B400', true);
```

Cores provisórias: café `#2B2420` e ipê `#F4B400`, até a identidade fechar. Trocar
depois é `update` em `tenants`, sem deploy.

Preencher também `email` e `whatsapp` do tenant: a política mostra o canal do
titular a partir deles (`canalDoTitular`), e o `replyTo` dos e-mails é o
`tenants.email`.

## 3. Ligar os recursos

```sql
insert into public.tenant_features (tenant_id, feature, enabled, enabled_at)
select id, f, true, now() from public.tenants, unnest(array['gestao', 'classificados']) as f
where slug = 'imoveis'
on conflict (tenant_id, feature) do update set enabled = true, enabled_at = now();
```

`gestao` é onde fica a moderação; `classificados` abre o site público, o
rastreamento e o ciclo de e-mails. **Só ligue depois dos bloqueios acima.**

## 4. Moderador, com segundo fator

Moderar é decidir o que vai ao ar e ver nome, e-mail e WhatsApp dos anunciantes:
exige a permissão `admin` da matriz do `/gestao` (perfil `dono`). Convide o
moderador pelo `/gestao` (`gestao_members`, perfil `dono`) e confira que o
**segundo fator** (OTP do `gestao-otp`) está exigido no login dele. A conta que
modera não pode ficar só com senha. Pelo menos **duas** pessoas com o perfil, para
a fila não parar quando uma estiver fora; os avisos de fila vão aos membros do
tenant e ao `tenants.email`.

Os links nos e-mails de aviso são `CAMINHO_MODERACAO` (`/gestao/classificados/fila`,
para anúncio e edição) e `CAMINHO_DENUNCIAS` (`/gestao/classificados/denuncias`)
(`server/utils/classificados-aviso.ts`). Abra os dois logado antes do lançamento.

## 5. `classificados_config.lancado_em`: só no dia do lançamento

```sql
insert into public.classificados_config (tenant_id, lancado_em)
select id, current_date from public.tenants where slug = 'imoveis'
on conflict (tenant_id) do update set lancado_em = excluded.lancado_em;
```

**Não adiantar.** `lancado_em` é o marco zero das metas do painel (30 anúncios
ativos, 10 anunciantes que se cadastraram sozinhos, 100 cliques no WhatsApp,
contados desde essa data). Inserida cedo, conta o que foi testado antes. Anúncios
de teste: apague-os (conta em `/anunciar`, "excluir conta") antes do dia.

## 6. Domínio

Conferir `https://imoveis.usemoradi.com.br`: o subdomínio da plataforma
(`<slug>.<NUXT_PLATFORM_DOMAIN>`, `usemoradi.com.br` por padrão) resolve o tenant
sem linha em `tenant_domains`. Conferir:

- a home mostra o layout Portal, com as cores do tenant;
- `/privacidade` mostra as seções de classificados, e `/termos` abre (em qualquer
  outro tenant, `/termos` dá 404 e a `/privacidade` fica como antes);
- o HTML não carrega `va.vercel-scripts.com` (Vercel Analytics e Speed Insights
  ficam fora deste tenant: `app/plugins/observabilidade.client.ts`);
- nenhum cookie em Application (só o `localStorage` `imob-anunciante-auth` depois
  de entrar).

## 7. Checklist dos e-mails

Com uma conta de teste real (e-mail seu), confira que cada um **chega**, não cai
no spam, sai com o nome e o remetente do tenant e tem o link certo para
`https://imoveis.usemoradi.com.br`:

- [ ] confirmação de cadastro (`emailConfirmarCadastroAnunciante`)
- [ ] "você já tem conta" ao cadastrar e-mail existente (`emailContaJaExiste`)
- [ ] senha fraca (`emailSenhaFraca`)
- [ ] recuperação de senha do anunciante (`emailRecuperacaoSenhaAnunciante`)
- [ ] convite para assumir a conta, em nome do dono (`emailAssumirConta`)
- [ ] anúncio aprovado e recusado, com o motivo (`emailAnuncioAprovado`, `emailAnuncioRecusado`, também a edição recusada)
- [ ] aviso de fila para a equipe: anúncio, edição e denúncia (`emailNovoNaFila`)
- [ ] anúncio saiu do ar aos 30 dias, com os links de renovar e encerrar (`emailAnuncioSaiuDoAr`)
- [ ] anúncio apagado aos 60 (`emailAnuncioApagado`)

O de "30 dias" e o de "apagado" só saem pelo cron: para ver, ajuste `expira_em`
e `saiu_do_ar_em` de um anúncio de teste para o passado e dispare
`/api/cron/leads-parados` (com o segredo do cron). Faça isso no banco de ensaio.

## 8. Links `?origem=` por canal

A origem é um slug (`[a-z0-9-]`, até 40 caracteres) que o rastreio grava no evento
e o painel lê para dizer de onde vieram os cadastros e cliques. Um link por canal,
sempre apontando para `/anunciar` (quem divulga o canal pede anunciantes) ou para
a home (quem divulga os imóveis):

| Canal | Link |
|---|---|
| Bio do Instagram | `https://imoveis.usemoradi.com.br/anunciar?origem=instagram-bio` |
| Stories do Instagram | `https://imoveis.usemoradi.com.br/anunciar?origem=instagram-stories` |
| Grupos de Facebook | `https://imoveis.usemoradi.com.br/anunciar?origem=facebook-grupos` |
| Grupos de WhatsApp | `https://imoveis.usemoradi.com.br/anunciar?origem=whatsapp-grupos` |
| Status do WhatsApp | `https://imoveis.usemoradi.com.br/anunciar?origem=whatsapp-status` |
| Cartaz ou placa (QR code) | `https://imoveis.usemoradi.com.br/anunciar?origem=cartaz-qr` |
| Panfleto | `https://imoveis.usemoradi.com.br/anunciar?origem=panfleto` |
| Indicação de cliente | `https://imoveis.usemoradi.com.br/anunciar?origem=indicacao` |

Origem com maiúscula, espaço ou acento é descartada em silêncio (a coluna fica
vazia), então não improvise: use os slugs acima ou acrescente aqui.

## Riscos aceitos e armadilhas

- **Apagar usuário do Auth pelo painel do Supabase deixa imóveis órfãos.** O
  cascade do banco leva a linha do anunciante e a lateral, mas **não** o imóvel
  (`properties`), as fotos públicas nem o bucket `classificados-pendentes`. Para
  excluir uma pessoa, use a **exclusão de conta no app** (`DELETE
  /api/classificados/conta`, botão na área do anunciante), que apaga tudo na ordem
  certa. O mesmo vale para o pedido de exclusão feito por e-mail: peça que a pessoa
  entre e exclua, ou faça o equivalente por `excluirContaAnunciante`.
- **Pré-sequestro de conta não confirmada (risco aceito no MVP).** O pool do Auth é
  um só: quem se cadastra com o e-mail de outra pessoa cria a conta não confirmada
  com a senha que escolheu. Quando o dono verdadeiro confirmar pelo link, a conta
  já tem a senha do outro. Aceito porque o anúncio só é público depois da conferência
  manual e do número de WhatsApp conferido, e a conta não dá acesso a nada além de
  anunciar. Se o canal crescer, trocar por confirmação antes de definir a senha.
- **Um único cron diário.** O plano Hobby da Vercel permite um cron por dia
  (`0 12 * * *`, 09h de Brasília, em `nuxt.config.ts`), e é nele que o ciclo dos
  classificados roda (`/api/cron/leads-parados`, depois dos leads e do portal):
  tirar do ar aos 30 dias, apagar aos 60, apagar eventos com mais de 180 dias, o
  sal de antes de hoje e as tentativas com mais de 24 horas. Consequências: o prazo
  tem granularidade de um dia; o sal de ontem fica vivo até as 09h de hoje
  (a política diz "dia seguinte"); e se o cron falhar, **nada** disso acontece,
  inclusive o apagamento. Olhe o log `classificados.ciclo.*` nos primeiros dias.
- **Teto por execução**: 200 anúncios por tenant (`MAX_ANUNCIOS_POR_TENANT`); o
  excedente sai na execução seguinte.
- **A conta sai com o último anúncio.** Quando o ciclo apaga o último anúncio de
  uma conta (em qualquer situação: não sobrou nenhum), apaga também o usuário do
  Auth, se ele não tem outro papel na plataforma (`temOutroPapel`), ou só a linha
  de anunciante, se tem. O e-mail "anúncio apagado" diz isso e leva ao cadastro. A
  conta que nunca teve anúncio apagado não é tocada (quem acabou de se cadastrar
  fica). Falha vira `classificados.ciclo.conta_falhou` no log, sem e-mail, e a
  conta fica até a pessoa excluir. A política diz isso.
- **Preço é a única edição sem moderação**; o resto de um anúncio no ar volta à
  fila. A política e os termos dizem isso.
- **Tempo de resposta do cadastro revela se o e-mail já tem conta (auditoria L2).**
  O corpo do 202 é igual, mas o e-mail novo passa pela criação no Auth e o
  existente não; medindo o tempo, dá para saber se um e-mail tem conta em qualquer
  produto da plataforma. Limitado a 3 tentativas por IP a cada 10 minutos. Correção
  quando valer: responder 202 antes do trabalho (`event.waitUntil`).
- **Métricas infláveis por qualquer visitante (auditoria L3).** Aparições,
  aberturas (trocando o user-agent) e etapas do cadastro aceitam evento de qualquer
  um, até o limite de 120 por IP a cada 10 minutos. Falseia o "Desempenho" do
  anunciante, as metas do painel e o resumo dos encerrados; não vaza dado. Antes de
  vender destaque com base nesses números: gravar antes de contar, deduplicar
  aparição por visitante, anúncio e dia e exigir sessão nos eventos de funil.
- **Limite de 3 anúncios contornável para inundar a fila de e-mails (auditoria
  L5).** Criar e cancelar o envio (o anúncio nunca publicado é apagado na hora e
  libera a vaga) repete o aviso de fila a todos os membros, sem limite de
  frequência por anunciante. As fotos pendentes saem junto com o cancelamento, e
  anúncio nunca publicado não vai mais para `fora_do_ar`, então o bucket privado
  não cresce por esse caminho. Correção quando aparecer abuso: limite por
  anunciante na criação, gravando antes de contar.
- **O limite por IP depende de `RATE_LIMIT_IP_SALT` e do cabeçalho de IP da
  plataforma.** Sem IP identificável, o limite de cadastro, denúncia e
  recuperação de senha não roda (só um `logWarn`), e os eventos ficam sem
  `chave_ip`. O IP sai de `x-vercel-forwarded-for` (depois `x-real-ip` e
  `x-forwarded-for`, nesta ordem — `server/utils/request-ip.ts`), que só é
  confiável porque a Vercel o reescreve; fora dela (outro proxy, acesso direto)
  ele é falsificável e o limite some.
- **Raspagem do WhatsApp freada só por IP (auditoria L4, parcial).** O limite é de
  20 anúncios distintos por IP a cada 10 minutos, sem teto diário por IP e sem
  agrupar IPv6 em /56: quem tem muitos IPs ou um bloco IPv6 coleta mais. Por
  anúncio não há bloqueio, de propósito (um teto com 429 deixava um concorrente
  fechar o WhatsApp do anúncio de outro): passou de 30 IPs distintos em 10
  minutos, sai `classificados.contato.pico` no log, uma vez por janela e por
  instância, só com o código do anúncio e a contagem. Ao ver o alerta, conferir
  os cliques do anúncio no painel e decidir com o anunciante.
- **Cadastro em dobro em menos de 10 segundos fica sem link válido (re-revisão
  N2).** A segunda chamada troca o token da primeira e recebe "você já tem conta",
  sem link. A pessoa recupera pelo "Esqueci a senha".
- **Janela de 10 segundos e troca de token de convite pendente (re-revisão N6,
  auditoria B-N2).** Um usuário não confirmado criado por outro fluxo nos 10
  segundos anteriores passa por "criado nesta chamada" num cadastro público com o
  mesmo e-mail (o fluxo da equipe leva 409/500 e refaz). E qualquer cadastro
  público, ou convite do `/admin` que responde 409 por "cadastro pendente", chama
  o Auth para um e-mail não confirmado de outro tenant ou produto e invalida o
  link de convite que a pessoa tem na caixa. Nada é apagado nem vinculado; o
  custo é reenviar o convite (nos classificados, "Reenviar convite" na fila).

## Depois do lançamento

- Em 24 horas: `select count(*) from classificados_eventos where tenant_id = (...)`
  cresce; `classificados_sal` tem no máximo duas linhas (hoje e, até as 09h, ontem);
  `classificados_tentativas` não guarda linha com mais de 48 horas (o cron das 09h
  apaga as de mais de 24 horas, então logo antes dele pode haver linha de quase 48).
  A conferência é `select max(now() - created_at) from classificados_tentativas;`,
  que deve dar menos de 48 horas.
- Conferir no painel do `/gestao` as metas contando a partir de `lancado_em`.
- Revisar a política e os termos a cada mudança de dado coletado: o guardrail
  (`test/server/privacidade-guardrail.test.ts`) cai e diz qual seção rever.
