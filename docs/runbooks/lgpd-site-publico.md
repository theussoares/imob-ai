# LGPD do site público: mapa de dados, bases legais e lacunas

Auditoria de 25/09. Continua o `0037-lgpd-area-do-cliente.md`, que cobre só a
Área do Cliente. Este documento cobre o que um **visitante** do site de uma
imobiliária deixa com a gente.

A primeira metade é fato do sistema, verificado no código e no banco. A
segunda é o parecer: posição sobre cada questão jurídica em aberto, com
fundamento e fonte.

## Quem é quem

Igual ao 0037, e vale para o site público também:

- **A imobiliária é CONTROLADORA** do dado do visitante do site dela. Ela
  decide o que coletar no formulário e o que fazer com o contato.
- **A plataforma (imob-ai / Moradi) é OPERADORA.** Hospeda, grava e entrega o
  dado sob instrução da imobiliária.
- A exceção é `usemoradi.com.br`, a landing da própria plataforma. Lá a
  controladora é a plataforma. Hoje a landing não tem formulário; se ganhar um,
  precisa de política própria, não desta.

Consequência: a política de privacidade que o visitante lê é **da imobiliária**.
A página `/privacidade` é um modelo preenchido com o nome dela, e o canal para
exercer direitos é o contato dela.

## O que o site público trata

Verificado no código e no banco em 25/09.

| Tratamento | Dado | Onde fica | Por quanto tempo |
|---|---|---|---|
| Formulário de contato e "Quero vender" | nome, telefone, mensagem, imóvel de interesse; no "Quero vender", tipo e bairro do imóvel | `leads` (Supabase, São Paulo) | **Sem prazo.** Fica até a imobiliária apagar |
| Anti-abuso dos formulários | hash do IP com sal (sha256), não o IP | `leads.ip_hash` | junto com o lead |
| Clique no botão de WhatsApp | imóvel, destino (corretor ou imobiliária), origem do clique, hash do IP | `whatsapp_clicks` | **90 dias**, apagado pelo cron diário |
| Código de 2º fator e sessão verificada do `/gestao` (só IDs e hashes, sem dado de pessoa do site) | usuário, tenant, HMAC do código | `gestao_otp`, `gestao_sessions` | código: 1 dia após vencer; sessão: 90 dias, pelo cron diário. `gestao_login_falhas` se limpa a cada gravação (1 dia) |
| Verificação anti-robô no login do painel (/gestao) | IP e sinais do navegador de quem faz login (equipe da imobiliária; o visitante do site não passa por ela) | Cloudflare Turnstile (EUA), só com a site key configurada | conforme a Cloudflare; o servidor guarda só o resultado, nunca o token |
| Erro técnico do servidor (`NUXT_SENTRY_DSN`) | nome do erro, rota sem query, imobiliária (slug), stack; **sem** IP, cabeçalhos, cookies, corpo, e-mail/CPF/CNPJ/telefone (`limparTexto` em `server/utils/sentry.ts`) | Sentry (EUA), só com a DSN configurada | conforme o projeto no Sentry (definir 30–90 dias nas configurações do projeto); só o servidor reporta |
| Aviso de lead novo para a imobiliária | nome e telefone do lead | e-mail enviado pela Resend (EUA) | caixa de entrada da imobiliária |
| Avisos da Área do Cliente (acesso liberado, redefinição de senha; ao inquilino, boleto anexado, comprovante aceito/recusado e vistoria publicada; a quem tem acesso à locação encerrada (inquilino, proprietário e fiador), o aviso de fim de acesso, a partir de `PORTAL_AVISO_FIM_ACESSO_DIAS` dias antes; à imobiliária, contestação de vistoria e problema relatado) | e-mail e primeiro nome do cliente; o aviso de recusa leva o motivo; os de vistoria, o endereço do imóvel e o prazo; o de fim de acesso, o endereço do imóvel e a data (os de contestação e de problema relatado vão sem o texto nem as fotos). Sem valor, CPF nem dado de outra parte | e-mail enviado pela Resend (EUA), com o remetente da imobiliária (`server/utils/portal-avisos.ts`, `email-templates.ts`) | caixa de entrada do cliente. Detalhe e prazos em `0037-lgpd-area-do-cliente.md` |
| Status de entrega do aviso de vistoria (aceito pelo servidor de destino ou devolvido) | id da mensagem na Resend, cliente destinatário (id, não o e-mail), data e, na devolução, o tipo de falha | webhook da Resend (`server/api/webhooks/email.post.ts`), assinado; gravado em `gestao_vistoria_eventos` (Supabase, São Paulo) | o mesmo da vistoria: 5 anos depois do encerramento da locação, salvo guarda suspensa |
| Sessão, tema e atividades vistas da Área do Cliente | token de sessão, preferência de tema, ids de atividades já vistas | `localStorage` do navegador (`imob-portal-auth`, `gestao_tema`, `portal_atividades_vistas`); **não é cookie** | até o cliente limpar o navegador |
| Estatísticas de visita | URL visitada (sem query exceto `utm_*`), país, navegador, dispositivo; visitante identificado por hash do request que **zera todo dia** | Vercel Web Analytics e Speed Insights | conforme a Vercel |
| **Classificados** (só no tenant com `classificados`; migrations 0081, 0082, 0083): conta e anúncio | nome, e-mail, WhatsApp, data do aceite dos termos; no cadastro em nome do dono, `criado_por` e `consentimento_verbal_em`; campos do anúncio e fotos (privadas, bucket `classificados-pendentes`, enquanto pendentes) | `classificados_anunciantes`, `classificados_anuncios`, `properties` e Storage (Supabase, São Paulo) | anúncio: 30 dias no ar + 30 fora, apagado no dia 60 (recusado: 30 dias após a recusa); conta: apagada junto com o último anúncio que o ciclo diário apaga (e o login, se não serve a outro papel: `temOutroPapel`), ou antes, a pedido do titular (`conta.delete` ou pedido à imobiliária); conta que ainda não teve anúncio apagado não expira |
| Classificados: WhatsApp do anúncio | número do anunciante, entregue só num 302 de `GET /api/classificados/contato/[codigo]`, nunca no HTML, JSON ou sitemap; o clique vira evento `clique_whatsapp` | `classificados_eventos` | 180 dias (`RETENCAO_EVENTOS_DIAS`) |
| Classificados: rastreamento próprio, sem cookie | `visitante` = sha256(sal do dia : IP : user-agent); `chave_ip` = sha256(sal do dia : IP), sem o user-agent, só para o limite por IP; tipo, dia, anúncio, `origem` (slug de `?origem=`), host de quem indicou, filtros (lista fechada), resultados, caminho sem query. IP e user-agent nunca gravados | `classificados_eventos`, `classificados_sal` (sal por dia, sem tenant) | eventos: 180 dias; sal: apagado no dia seguinte pelo cron, e sem ele nenhum dos dois hashes se refaz. Contagem diária (`classificados_aparicoes`) e resumo `classificados_encerrados` (tipo, finalidade, bairro, faixa de preço, dias no ar, encerramento, pelo_site, contagens, dia sem hora) não têm dado pessoal nem prazo |
| Classificados: limite de tentativas | hash do IP com `RATE_LIMIT_IP_SALT` (sal fixo, não o diário) e a ação (cadastro, denúncia, recuperação) | `classificados_tentativas` | até 48 horas: o cron diário apaga as de mais de 24 horas |
| Classificados: denúncia | motivo (lista fechada), texto livre até 500 caracteres, anúncio. Sem IP, visitante nem contato de quem denuncia (o limite de denúncias guarda à parte o hash do IP, na linha "limite de tentativas") | `classificados_denuncias` | apagada com o anúncio (cascade) |
| Classificados: sessão do anunciante | token de sessão | `localStorage` (`imob-anunciante-auth`); **não é cookie** | até o anunciante sair ou limpar o navegador |
| Classificados: e-mails (Resend, EUA) | confirmação de cadastro, conclusão de cadastro (recadastro de e-mail ainda não confirmado: link que confirma e pede a senha), recuperação de senha, convite para assumir a conta, anúncio aprovado/recusado (com motivo), saiu do ar aos 30 dias, apagado; à equipe, aviso de fila (tipo e link) | e-mail enviado pela Resend, remetente do tenant | caixa de entrada de quem recebe |
| Processamento de toda requisição | IP, user-agent, URL | funções da Vercel, região `gru1` (São Paulo) desde 25/09; antes `iad1` (EUA) | logs de runtime da Vercel, retenção curta do plano |

**O que o site público NÃO faz** — e é o que sustenta a decisão sobre banner
abaixo:

- não grava cookie nenhum em produção. O único `setCookie` do código
  (`dev_tenant`) só existe fora de produção (`allowTenantSwitch`);
- não carrega pixel de anúncio (Meta, Google Ads), Google Analytics, Tag
  Manager, Hotjar, Clarity ou similar;
- não manda para o Analytics as páginas do painel nem da Área do Cliente
  (`shared/utils/rastreio.ts` descarta os eventos).

## Parecer

Revisão feita em 25/09, depois do mapa acima, com o método de uma verificação
de conformidade: para cada questão, a posição adotada, o fundamento, o risco
que sobra e a ação que falta.

⚠️ **Não é parecer de advogado inscrito na OAB.** Foi pedido que a revisão
fosse feita sem advogado, e ela foi. Onde a conclusão depende de fato que o
sistema não mostra (porte da imobiliária, texto dos contratos com
fornecedores), isso está dito. Se um dia houver advogado, este é o ponto de
partida dele, não o ponto final.

### Q1. Bases legais

| Tratamento | Base | Fundamento |
|---|---|---|
| Formulário de contato e "Quero vender" | **art. 7º, V** | O titular pede para ser contatado sobre um imóvel: é procedimento preliminar a um contrato (compra, venda, locação, intermediação) a pedido dele. Consentimento seria pior: revogável a qualquer momento, e revogado obriga a parar de responder |
| E-mail de aviso à imobiliária | **art. 7º, V** | É o próprio atendimento do pedido |
| Anti-abuso (hash de IP) | **art. 7º, IX** | Legítimo interesse em segurança do formulário. Passa no teste do art. 10: finalidade legítima e concreta (barrar envio em massa), necessidade (sem isso não há limite por origem), expectativa razoável do titular, dado pseudonimizado |
| Clique no WhatsApp | **art. 7º, IX** | Legítimo interesse em saber de qual imóvel veio a conversa. Não identifica quem clicou; 90 dias de retenção. **Só os botões do site público**: o link de segunda via da Área do Cliente é montado no aparelho do cliente e não passa por este registro |
| Boleto, comprovante enviado pelo cliente, pedido de segunda via e dados do fiador (Área do Cliente) | **art. 7º, V** | Execução do contrato de locação: cobrar e provar o pagamento do aluguel e identificar quem garante o contrato. Guarda de 5 anos após o encerramento, depois apagados. **Conferir os 5 anos com o jurídico da Olmi antes de publicar.** Mapa completo em `0037-lgpd-area-do-cliente.md` |
| Vistoria na Área do Cliente: laudo, abertura e aceite registrados, texto e fotos da contestação e do problema relatado pelo inquilino | **art. 7º, V** | Execução do contrato de locação: o laudo é o estado do imóvel que o contrato manda devolver, e a abertura, o aceite e o decurso são a prova da ciência; o problema relatado é o aviso de dano que o contrato pede ao inquilino. As fotos de dentro de casa não saem para o proprietário, e o laudo não sai para o fiador (necessidade, art. 6º, III: o interesse dele é a dívida, que já vê no resumo de atraso). Guarda de `PORTAL_RETENCAO_ANOS` após o encerramento, pelo expurgo da Área do Cliente (o histórico depende da migration 0068). Mapa em `0037-lgpd-area-do-cliente.md` |
| Contestação de vistoria recebida fora da Área do Cliente e registrada pela imobiliária: texto por item, data e meio do recebimento, documento opcional, nome de quem registrou | **art. 7º, V** | Execução do contrato: a cláusula da vistoria admite a contestação entregue à imobiliária, e sem o registro o decurso a ignoraria. O nome do membro fica no `/gestao`; a Área do Cliente mostra a contestação sem ele. Mesma guarda da vistoria |
| Status de entrega do aviso de vistoria | **art. 7º, V** | Prova de que o aviso saiu e de como o servidor de destino respondeu; a devolução de todos os avisos suspende o prazo em favor do inquilino. Só o id do cliente, nunca o e-mail. Mesma guarda da vistoria |
| Encerramento presumido da locação parada antes do contrato (`PORTAL_RETENCAO_ANOS` sem movimento) | **art. 15, I e art. 16** | Não é tratamento novo: é o fim do tratamento quando a finalidade (fechar o contrato) se esgotou. Sem a presunção, o dado de quem só fez proposta ficaria para sempre, porque o expurgo conta do encerramento |
| Guarda além de `PORTAL_RETENCAO_ANOS` por disputa (suspensão do expurgo por locação) | **art. 7º, VI** | Exercício regular de direitos em processo judicial, administrativo ou arbitral. Só com processo ou notificação, com motivo, data e autor no histórico, e só pela permissão jurídica; retirada a suspensão, vale o prazo normal. **Conferir com o jurídico antes de usar a primeira vez** |
| Registro de quem fez o quê na Área do Cliente (`gestao_eventos`, sem IP) | **art. 7º, IX** | Legítimo interesse em saber quem acessou documento com dado pessoal. Sem IP, dado mínimo; não entra no expurgo |
| Estatísticas de visita | **art. 7º, IX** | O Guia de Cookies da ANPD admite legítimo interesse para medição de audiência. Aqui nem há cookie |
| Classificados: conta, anúncio e e-mails do anunciante | **art. 7º, V** | Serviço pedido pelo titular e termos de uso. **Proposta de engenharia, pede revisão jurídica** junto dos termos |
| Classificados: cadastro em nome do dono | **art. 7º, I** | Consentimento verbal dado à equipe, com data (`consentimento_verbal_em`) e quem criou (`criado_por`); o aceite dos termos vem quando ele assume a conta. **Pede revisão jurídica**: consentimento verbal é difícil de provar; avaliar registro escrito (mensagem de WhatsApp guardada) |
| Classificados: rastreamento sem cookie, clique no WhatsApp, limite contra abuso e denúncia | **art. 7º, IX** | Mesma lógica do clique e da estatística do site: finalidade concreta (provar metas, proteger os telefones contra raspagem, manter anúncio correto), dado mínimo e pseudônimo com sal diário. Ver a ressalva do sal em "Classificados" abaixo. **Pede revisão jurídica** |

**Posição:** confirmadas. **Risco residual:** baixo. **Ação:** o art. 10, §2º
exige transparência para o legítimo interesse, e a política agora descreve os
três tratamentos que usam essa base.

### Q2. Prazo de retenção dos leads

**Posição:** 24 meses sem interação, depois eliminação. Lead que virou negócio
sai da regra, porque passa a ser dado do contrato.

**Fundamento:** o art. 15, I encerra o tratamento quando a finalidade é
alcançada ou o dado deixa de ser necessário, e o art. 16 manda eliminar
depois. A LGPD não fixa prazo; a ANPD diz que o controlador o define pela
finalidade (FAQ 5.5). Venda de imóvel tem ciclo longo: quem pergunta hoje pode
comprar daqui a um ano. Com 24 meses sem contato, a finalidade "responder a
este pedido" já se esgotou com folga.

**Feito em 25/09.** O cron diário apaga leads sem nenhuma alteração há 24
meses (`purgeStaleLeads`, prazo em `LEAD_RETENCAO_MESES`). Ficam de fora os
leads `fechado` e os que têm retorno agendado no futuro. A política mostra o
prazo lido da mesma constante, então o número prometido e o aplicado não têm
como divergir. No dia em que foi ligado, havia um lead só, de 09/09, e nada
seria apagado antes de 2028.

**Risco residual:** baixo.

### Q3. Transferência internacional

**Posição:** o caminho principal do dado já está coberto. Um fluxo menor não
está.

**Fundamento:** o art. 33, IX permite a transferência "quando necessário para
atender as hipóteses previstas nos incisos II, V e VI do art. 7º". Então:

- **formulário e e-mail de aviso** (art. 7º, V): a passagem pelas funções da
  Vercel nos EUA e o envio pela Resend estão cobertos pelo art. 33, IX, sem
  depender de cláusula contratual;
- **estatísticas da Vercel:** a Vercel declara guardar só dado anonimizado.
  Dado anonimizado não é dado pessoal (art. 12). O IP bruto só existe durante
  o processamento da requisição;
- **clique no WhatsApp e anti-abuso** (art. 7º, IX): legítimo interesse **não**
  está na lista do art. 33, IX. O hash de IP é pseudonimizado, não anonimizado:
  a plataforma tem o sal e consegue refazer a associação, então continua sendo
  dado pessoal. Até 25/09 ele era calculado numa função em `iad1` (EUA), o
  que exigiria outro mecanismo do art. 33, na prática as cláusulas-padrão da
  Res. CD/ANPD 19/2024 no contrato com a Vercel.

**Feito em 25/09.** As funções da Vercel rodam em `gru1` (São Paulo),
configurado em `nitro.vercel.functions.regions` no `nuxt.config.ts`. O hash
passa a ser calculado no Brasil, e a lacuna fecha sem depender de contrato.
Também cai a latência: antes, cada requisição ia a Washington e voltava a São
Paulo para falar com o banco.

**Risco residual:** baixo. O que continua saindo do país (e-mail de aviso,
estatísticas anonimizadas) tem fundamento, como descrito acima.

### Q4. Registros de acesso (Marco Civil, art. 15)

**Posição:** **a obrigação existe e é da plataforma.** Hoje não é cumprida.

**Fundamento:** o art. 15 obriga "o provedor de aplicações de internet
constituído na forma de pessoa jurídica e que exerça essa atividade de forma
organizada, profissionalmente e com fins econômicos" a guardar os registros de
acesso por 6 meses. Registro de acesso é "data e hora de uso de uma
determinada aplicação de internet a partir de um determinado endereço IP"
(art. 5º, VIII). Quem opera a aplicação, profissionalmente e com fins
econômicos, é a plataforma, não a imobiliária. A imobiliária é cliente dela.

**Risco residual:** baixo no dia a dia, alto no dia em que chegar uma ordem
judicial pedindo quem acessou o painel ou o formulário numa data, e não houver
o que entregar.

**Ação:** guardar, por 6 meses e sob sigilo, data/hora, IP e aplicação (host)
de cada requisição. A base legal é o art. 7º, II (obrigação legal), e o
tratamento é o mínimo que a lei pede: nada de corpo de requisição nem de
URL completa. O caminho mais barato é um log drain da Vercel para um
armazenamento com retenção de 180 dias. Tem custo e é infraestrutura, então é
decisão de quem paga a conta. Não é código deste repositório.

### Q5. Encarregado e canal do titular

**Posição:** a imobiliária típica está **dispensada** de indicar encarregado e
cumpre a lei com o e-mail dela como canal. A plataforma, como operadora, não é
obrigada a indicar.

**Fundamento:** a Res. CD/ANPD 2/2022 dispensa o agente de pequeno porte
(microempresa, empresa de pequeno porte, startup) de indicar encarregado, desde
que mantenha canal com o titular (art. 11). Ela deixa de valer quando o
tratamento é de **alto risco**, que exige ao mesmo tempo um critério geral
(larga escala, ou afetar significativamente direitos) e um específico
(tecnologia inovadora, vigilância, decisão automatizada, dado sensível ou de
criança). Uma vitrine de imóveis com formulário de contato não atende nenhum
critério específico. A Área do Cliente tem documentos com CPF, mas CPF não é
dado sensível no sentido do art. 5º, II.

**Risco residual:** depende do porte, que o sistema não sabe. Imobiliária que
não seja ME/EPP precisa indicar encarregado, e o nome dele entra na política
(Res. CD/ANPD 18/2024: identidade e contato em destaque no site).

**Feito:** a política mostra um canal mesmo quando a imobiliária não tem
e-mail. A ordem é e-mail, depois WhatsApp, depois telefone
(`shared/utils/canal-titular.ts`). Antes, a frase de direitos terminava sem
canal nenhum, e esse era o caso da `tatiane` em 25/09.

**Ação:** perguntar o porte no cadastro de cada cliente novo. Para quem não for
de pequeno porte, adicionar o nome do encarregado à página.

### Q6. Incidente de segurança

**Posição:** obrigação da imobiliária (controladora), com dependência da
plataforma.

**Fundamento:** a Res. CD/ANPD 15/2024 dá 3 dias úteis ao controlador para
comunicar à ANPD e aos titulares (6 para pequeno porte), contados de quando ele
sabe do incidente. Quem vai saber primeiro é a plataforma.

**Ação:** cláusula no contrato com a imobiliária: a plataforma avisa em até 24
horas de quando tomar conhecimento de incidente com dado dela. É texto de
contrato, não código.

### Q7. Publicação da política

**Feito em 25/09.** A página está em `STATIC_FOOTER_PAGES` como
`obrigatoria`: aparece no rodapé de todas as imobiliárias, e o painel deixa
trocar o nome do link mas não esconder. Saiu o `noindex`, e os dois
formulários (contato e "Quero vender") ganharam o link no aviso de coleta.

## Banner de cookies: decisão

**Não implementar agora.**

- O Guia Orientativo de Cookies da ANPD (out/2022) se aplica a cookies **e a
  tecnologias semelhantes**, e pede consentimento para o que não é
  estritamente necessário, com botão de rejeitar tão visível quanto o de
  aceitar. O banner existe para coletar essa escolha.
- O site público não tem o que pôr em escolha: não grava cookie (o único é o de sessão do painel `/gestao`, estritamente necessário e só para a equipe logada, descrito na política), e a medição de
  audiência não usa cookie nem identificador persistente (hash de request que
  zera todo dia, sem rastrear entre dias nem entre sites). O próprio guia
  admite legítimo interesse para medição de audiência.
- Um banner sem escolha real é o que o guia chama de má prática: informa sem
  dar controle. E custa conversão no primeiro contato de quem está procurando
  imóvel.

O que a transparência exige está na seção "Cookies e estatísticas" da política.

**Quando isto muda:** no dia em que entrar Meta Pixel, Google Ads, Google
Analytics, Tag Manager ou qualquer ferramenta que grave cookie ou identificador
persistente. Nesse dia o banner é obrigatório, e precisa **bloquear o script
até o aceite**, não só avisar. Um banner que avisa mas carrega o pixel antes do
clique é pior que nenhum, porque documenta a violação.

## Painel de gestão: documentos das partes (fora do site público)

Entrou em 17/11 com a F3 do backend do `/gestao`
(`supabase/migrations/0061_gestao_documentos.sql`). **Não é tratamento do site
público** e `app/pages/privacidade.vue` NÃO foi alterada: aquela página fala com
o visitante do site e com o cliente da Área do Cliente, e as pessoas aqui são
outras — vendedor, comprador, locador e locatário de um negócio em andamento,
cujos papéis a imobiliária junta no atendimento. Nenhuma frase da política
passou a ser falsa: nada de cookie, de terceiro novo ou de campo em formulário
público. (A **Área do Cliente** sobre o gestão, de 25/11, é outro caso: ela muda
a política no mesmo PR, e o mapa está em `0037-lgpd-area-do-cliente.md`.)

| Dado | Onde fica | Por quanto tempo | Quem acessa |
|---|---|---|---|
| RG/CNH, certidões, comprovantes de renda e de residência, matrícula, IPTU, comprovantes de pagamento (PDF/imagem, até 15 MB) | bucket **privado** `gestao-docs` (Supabase, São Paulo) + metadados em `gestao_documentos` | **Sem prazo automático.** «Apagar» manda para a lixeira (não exclui o arquivo) | membros do painel com a permissão da matriz; corretor só vê os do próprio processo; download por URL assinada de 60 s, com registro em `gestao_eventos` |

**Vistoria no aparelho do vistoriador** (fase 3 do plano de vistorias). O app de
campo guarda no IndexedDB do navegador o laudo em andamento e as fotos e vídeos
até subirem (`useFilaVistoria`); o que o servidor recusa fica retido no aparelho
para o vistoriador decidir. Guarda também a marca `gestao-campo` no
`localStorage` (membro, sessão e vistorias abertas com rede, 24 h), para abrir
sem sinal; sair da conta ou entrar com outro membro a apaga. Nenhum dos dois é
cookie. O vistoriador pode ser terceiro contratado pela imobiliária: é operador
dela, e a política diz isso ao cliente. `privacidade.vue` descreve as duas coisas
no parágrafo do painel, em "Cookies e estatísticas de visita".

Base legal provável: art. 7º, V (procedimento preliminar/execução de contrato a
pedido do titular) e II (obrigação legal de guarda, no caso de contrato).
**Ainda precisa de decisão da imobiliária (controladora):** prazo de retenção e
expurgo definitivo da lixeira, e se o titular dessas partes recebe um aviso por
outro canal (o contrato, por exemplo). Se ela decidir publicar isso na política,
a seção entra em `privacidade.vue` no mesmo PR da decisão.

## Painel de gestão: consulta cadastral (Rede Busca)

Entrou em 17/12 (spec `docs/superpowers/specs/2026-12-17-consulta-rede-busca-design.md`,
migration `0081`). Diferente dos documentos das partes acima, este **muda
`privacidade.vue`**: é serviço externo novo que recebe dado de pessoa, e quem é
consultado (inquilino, comprador, fiador) é cliente da Área do Cliente. A política ganhou a
Rede Busca em "Com quem compartilhamos" e o prazo em "Por quanto tempo
guardamos"; `test/server/privacidade-guardrail.test.ts` trava as duas coisas.

| Dado | Onde fica | Por quanto tempo | Quem acessa |
|---|---|---|---|
| CPF/CNPJ consultado | vai à Rede Busca no POST; no banco só a máscara e um HMAC (`gestao_consultas.documento_hmac`), nunca o número inteiro | máscara: com o registro; HMAC: **6 meses** (`CONSULTA_RETENCAO_MESES`) | membros com a permissão `consulta` |
| Resultado (score, situação, restrições) e XML bruto cifrado (AES-256-GCM, `NUXT_CONSULTA_ENCRYPTION_KEY`) | `gestao_consultas` (Supabase, São Paulo) | **6 meses**, apagado pelo cron diário (`aplicarRetencaoConsultas`) | membros com a permissão `consulta`; o XML não sai em nenhum endpoint |
| Quem consultou, quando, finalidade, produto, código de retorno, se foi cobrada | `gestao_consultas` + `gestao_eventos` | **sem prazo**: é a trilha que a imobiliária confere com a fatura da Rede Busca | idem |
| Login e senha da imobiliária na Rede Busca | `gestao_rede_busca_conta` (senha cifrada) | até a imobiliária remover | só `admin`; a senha nunca volta ao navegador |

Papéis: a imobiliária é **controladora** (decide consultar, com o login e a
conta dela); a Rede Busca é **operadora/fonte**. Base legal provável: art. 7º,
X (proteção do crédito) e V (procedimento preliminar a contrato, a pedido do
titular). **Pendente:** a Rede Busca não informou a origem dos dados ("questão
comercial", e-mail de 14/12). Se o titular pedir a fonte (art. 18, VII), a
resposta hoje é "Rede Busca"; cobrar dela a informação antes de escalar o uso.

## Ações, por dono

| # | Ação | Dono | Prioridade |
|---|---|---|---|
| 1 | ~~Publicar `/privacidade` (Q7)~~ feito em 25/09 | engenharia | — |
| 2 | ~~Expurgo de leads em 24 meses (Q2)~~ feito em 25/09 | engenharia | — |
| 3 | Guarda de registros de acesso por 6 meses (Q4) | infraestrutura (custo) | média |
| 4 | ~~Funções da Vercel em `gru1` (Q3)~~ feito em 25/09 | engenharia | — |
| 5 | Cláusula de incidente no contrato com a imobiliária (Q6) | comercial | média |
| 6 | Porte do cliente no cadastro; encarregado de quem não for pequeno porte (Q5) | comercial | baixa |

## Mantendo isto verdadeiro

Este documento e a política descrevem o sistema de 25/09. Cada coisa nova que
colete dado, grave cookie ou fale com terceiro os desatualiza. Duas travas
existem para isso:

- `CLAUDE.md`, seção "Privacidade (LGPD)": a regra, lida no começo de toda
  sessão de desenvolvimento;
- `test/server/privacidade-guardrail.test.ts`: cai quando aparece cookie,
  script de terceiro na CSP, serviço externo no servidor, campo novo gravado
  sobre o visitante ou endpoint da Área do Cliente que recebe dado do cliente
  sem trecho na política, e diz qual seção rever.

No tenant dos classificados o teste vigia também `server/api/classificados` e
`server/api/gestao/classificados`: endpoint que lê corpo, código que deriva dado
do IP e e-mail enviado precisam estar ligados a um trecho dos blocos
`v-if="tenant?.classificados"` da política.

O teste não vê tudo. Mudar a região das funções da Vercel, trocar de
fornecedor por configuração ou mudar um prazo de retenção não quebra nada, e
também pede revisão da tabela "O que o site público trata" e da questão
correspondente acima.

## Fontes

O texto oficial no Planalto e no portal da ANPD não pôde ser aberto do ambiente
onde este documento foi escrito (bloqueio de rede). Os dispositivos foram
conferidos por busca, em fontes secundárias que reproduzem o texto legal. Vale
conferir contra o texto compilado vigente antes de citar em qualquer
documento externo.

- LGPD, Lei 13.709/2018 — [texto compilado, Planalto](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- Marco Civil da Internet, Lei 12.965/2014, art. 15 — [Planalto](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm)
- ANPD, Guia Orientativo Cookies e Proteção de Dados Pessoais (out/2022) — [PDF](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf)
- Resolução CD/ANPD nº 2/2022, agentes de pequeno porte — [ANPD](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-2-de-27-de-janeiro-de-2022)
- Resolução CD/ANPD nº 15/2024, comunicação de incidente — [LegisWeb](https://www.legisweb.com.br/legislacao/?id=458235)
- Resolução CD/ANPD nº 18/2024, encarregado — [cópia no TJBA](https://www.tjba.jus.br/extrajudicial/wp-content/uploads/2024/08/RESOLUCAO-ANPD-No-18-Encarregado-de-Dados.pdf)
- Resolução CD/ANPD nº 19/2024, transferência internacional — [ANPD](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024); fim do prazo de adaptação — [Mayer Brown](https://www.mayerbrown.com/pt/insights/publications/2025/08/end-of-grace-period-implementation-of-brazils-standard-contractual-clauses-in-international-transfers-of-personal-data)
- ANPD, FAQ 5.5 "Por quanto tempo os dados pessoais podem ser tratados?" — [ANPD](https://www.gov.br/anpd/pt-br/acesso-a-informacao/perguntas-frequentes/perguntas-frequentes/5-adequacao-a-lgpd/5-5-por-quanto-tempo)
- LGPD art. 33, IX (transferência para atender art. 7º, II, V e VI) — [Aurum, arts. 33 a 36 comentados](https://www.aurum.com.br/blog/lgpd-comentada/art-33-a-36-lgpd/)
- LGPD art. 12 (dado anonimizado) e art. 13, §4º (pseudonimização) — [Migalhas](https://www.migalhas.com.br/coluna/migalhas-de-protecao-de-dados/332299/o-dado-pseudonimizado-e-um-dado-protegido-pela-lei-geral-de-protecao-de-dados)
- LGPD art. 7º, V e IX e art. 10 — [Aurum, arts. 7 a 10 comentados](https://www.aurum.com.br/blog/lgpd-comentada/art-7-a-10-lgpd/)
- Marco Civil art. 5º, VIII (definição de registro de acesso) — [Jusbrasil](https://www.jusbrasil.com.br/topicos/27363883/inciso-viii-do-artigo-5-da-lei-n-12965-de-23-de-abril-de-2014)
- Res. CD/ANPD 2/2022, critérios de alto risco (art. 4º) — [Migalhas](https://www.migalhas.com.br/depeso/362499/resolucao-cd-anpd-2-22-analise-baseada-em-risco-e-alcance-da-norma)
- Vercel Web Analytics, privacidade (sem cookies, hash diário) — [Vercel](https://vercel.com/docs/analytics/privacy-policy)

## Classificados: o que a política afirma e a ressalva honesta

Spec: `docs/superpowers/specs/2026-12-16-classificados-design.md`. Lançamento:
`docs/runbooks/classificados-lancamento.md`.

- **O hash não é anonimização.** `visitante` e `chave_ip` são pseudônimos: com o
  banco e o sal do dia, quem conhece um IP refaz o hash. A garantia é o
  **apagamento do sal** pelo cron, não a matemática; por isso a política diz isso
  em claro. Se o cron do dia parar, o sal de ontem fica vivo e os dois dias se
  ligam. Conferir `classificados_sal` (deve ter a linha de hoje, no máximo a de
  ontem até o cron rodar).
- **A conta do anunciante sai com o último anúncio.** Quando o ciclo diário apaga
  o último anúncio de uma conta, apaga também o cadastro (nome, e-mail, WhatsApp)
  e o login, se ele não serve a outro papel. Conta recém-criada e ainda sem
  anúncio apagado não expira; decidir com o jurídico se uma conta que nunca
  anunciou deve ter prazo.
- **Vercel Analytics e Speed Insights ficam desligados** neste tenant
  (`app/plugins/observabilidade.client.ts` sai antes de injetar), e a política
  esconde a menção à medição da Vercel só nele. Os scripts continuam na CSP
  (`va.vercel-scripts.com`) porque a CSP é global.
