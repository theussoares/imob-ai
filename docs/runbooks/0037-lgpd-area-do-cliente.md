# LGPD da Área do Cliente — mapa de dados e retenção

> ⚠️ **Antes de publicar a política atualizada: conferir os 5 anos de guarda
> (`PORTAL_RETENCAO_ANOS`) com o jurídico da imobiliária piloto.** O número é decisão aprovada
> pelo usuário e tem fundamento (cobrança de aluguel prescreve em 3 anos, guarda
> fiscal costuma ser de 5), mas é proposta de engenharia, não parecer. A política
> lê a constante: se o jurídico mandar outro prazo, muda em
> `shared/models/portal.ts` e o texto, o cron e o teste seguem juntos.

> **Atualizado em 25/11** (Área do Cliente sobre o `/gestao`). As seções abaixo
> marcadas "legado" descrevem o portal antigo (`contract_*`, `portal_documents`),
> que o portal deixou de ler. O que vale hoje é a seção "A Área do Cliente sobre o
> gestão".

Card 3.2. Este documento é **insumo para advogado**, não substituto de um. Ele
responde o que só quem escreveu o sistema sabe — que dado existe, onde, quem
alcança, por quanto tempo — para que o texto legal seja escrito sobre fato, e
não sobre suposição.

## Quem é quem

Decidido no plano e reafirmado aqui porque tudo depende disso:

- **A imobiliária é CONTROLADORA.** Ela decide quais dados trata e por quê.
- **O imob-ai é OPERADOR.** Trata dado apenas sob instrução dela.

Consequência prática: o direito do inquilino de acessar o próprio contrato
(art. 18) é devido **pela imobiliária**. A política de privacidade que o cliente
final lê é dela, não nossa — o que fornecemos é a estrutura e este mapa.

## Que dado pessoal existe, e onde

| Onde | O que | De quem |
|---|---|---|
| `portal_users` | nome, e-mail, CPF/CNPJ, telefone | cliente final |
| `contracts` | endereço do imóvel, valores, vigência | contrato |
| `contract_parties` | quem é parte, em que papel | cliente final |
| `portal_documents` | metadado do arquivo | — |
| bucket `portal-docs` | **o documento em si** | todas as partes |
| `portal_document_access` (legado) | quem baixou o quê, quando, de que IP. **Ninguém grava mais nela**: `recordDocumentAccess` não tem chamador desde que o portal passou a ler o gestão. As linhas antigas, com IP, continuam lá (ver "Preocupações" no fim) | cliente final |
| `contract_internal` | anotação, taxa de administração, id no ERP | imobiliária |
| `payout_destinations` | chave Pix ou conta bancária do proprietário, com titular e documento | proprietário |
| `contract_charges`, `charge_settlements` | boletos do aluguel, pagamentos recebidos, linha digitável e Pix | inquilino |
| `payment_customers` | id do inquilino no provedor de cobrança | inquilino |
| **Asaas** (fora do nosso banco, 0051) | nome, CPF/CNPJ, e-mail e telefone do inquilino, e cada boleto emitido. Conta **da imobiliária** no Asaas, não da plataforma; processamento no Brasil. Base: execução do contrato de locação (art. 7º, V). Só existe quando a imobiliária conecta a cobrança em Configurações → Cobrança | inquilino |

O dado mais sensível não está em tabela: está **dentro dos PDFs**. O contrato de
locação real que modelou esta feature traz CPF de três pessoas, endereço
residencial, e o contrato de administração traz conta bancária e chave Pix do
proprietário. É por isso que o bucket é privado, o download é assinado com vida
curta, e há trilha.

## A Área do Cliente sobre o gestão

A locação do portal agora é a do `/gestao` (`gestao_locacoes`), e o cliente chega a
ela por um vínculo (`gestao_portal_vinculos`). Dado pessoal novo ou que mudou de
lugar:

| Onde | O que | De quem | Base |
|---|---|---|---|
| `Cobranca.boleto` + documento `financeiro` no bucket `gestao-docs` | arquivo do boleto anexado pela imobiliária (e os substituídos, em `boleto.anteriores`) | inquilino | execução de contrato (art. 7º, V) |
| `Cobranca.comprovantesCliente` + documento `financeiro` | **comprovante que o cliente envia**: arquivo (PDF/JPG/PNG/WEBP, até 15 MB, pode mostrar conta bancária), valor e data declarados, decisão (aceito/recusado, motivo) | inquilino | execução de contrato (art. 7º, V) |
| `Cobranca.segundaVia` | que houve pedido de segunda via: data e nome | inquilino | execução de contrato (art. 7º, V) |
| `garantia.fiadores` | nome, CPF, telefone e e-mail do fiador, cadastrados pela imobiliária no contrato; com acesso liberado, também `portal_users` | fiador | execução de contrato (art. 7º, V) |
| `gestao_eventos` | quem (id e nome do cliente, com «(Área do Cliente)»), o quê e quando: download, início de envio de comprovante, pedido de segunda via. **Sem IP** | cliente final | legítimo interesse (art. 7º, IX): saber quem acessou |
| `localStorage` do navegador do cliente | sessão (`imob-portal-auth`), tema (`gestao_tema`), atividades já vistas (`portal_atividades_vistas`). Nenhum cookie novo | cliente final | só no aparelho dele |
| e-mail pelo Resend (EUA) | convite, redefinição de senha, **acesso liberado** (qualquer papel) e, só ao inquilino, boleto anexado e comprovante aceito/recusado (com o motivo). Sem valor, CPF nem dado de outra parte. Remetente da imobiliária | cliente final | execução de contrato (art. 7º, V); transferência pelo art. 33, IX |
| `gestao_vistorias` (laudo publicado) + bucket **privado** `gestao-vistorias` (fotos e vídeos do vistoriador) | estado do imóvel na entrada e na saída, com fotos de dentro da casa | inquilino e proprietário | execução de contrato (art. 7º, V) |
| `gestao_vistoria_eventos` | `aberta_pelo_inquilino` (primeira leitura de cada inquilino), `aceita`, `contestada` (o **texto por item** e os ids das fotos citadas) e `aprovada_por_decurso` (`dados.prazoAte`). Ator: id do cliente; **sem IP** | inquilino | execução de contrato (art. 7º, V): é a prova da ciência do laudo e da resposta |
| `gestao_vistoria_midias` (`alvo_tipo = 'contestacao'`) + bucket `gestao-vistorias` | **foto que o inquilino envia** na contestação: refeita no canvas do aparelho (`resizeForUpload`), sem os metadados da câmera; até 10 por item. Guarda data do arquivo, sha256, tamanho e quem enviou | inquilino | execução de contrato (art. 7º, V) |
| `gestao_vistoria_ocorrencias` | **problema relatado pelo inquilino** durante a locação (a goteira): texto livre (até 4000 caracteres), autor (id do cliente), data; e, quando a imobiliária marca como visto, quem marcou e quando. Até 5 por dia por inquilino. Eventos `ocorrencia_registrada` e `ocorrencia_vista` em `gestao_vistoria_eventos`, só com o id | inquilino | execução de contrato (art. 7º, V): o contrato manda avisar o locador do dano |
| `gestao_vistoria_midias` (`alvo_tipo = 'ocorrencia'`) + bucket `gestao-vistorias` (`<tenant>/ocorrencias/<id>/`) | **foto do problema relatado**, pelo mesmo caminho da contestação (`resizeForUpload`, sem metadados da câmera); até 10 por relato, só enquanto a imobiliária não o marcou como visto | inquilino | execução de contrato (art. 7º, V) |
| e-mail pelo Resend (EUA), aviso de fim de acesso | a quem tem acesso à locação encerrada (inquilino, proprietário e fiador), a partir de `PORTAL_AVISO_FIM_ACESSO_DIAS` dias antes do corte: primeiro nome, imobiliária, endereço do imóvel, data e link da Área do Cliente. Marca `aviso_fim_acesso_em` no vínculo, que some com ele aos 90 dias | inquilino, proprietário e fiador | execução de contrato (art. 7º, V), a mesma dos outros avisos; transferência pelo art. 33, IX |
| e-mail pelo Resend (EUA), vistoria | ao inquilino, a publicação (imobiliária, endereço do imóvel, tipo, prazo e link); à imobiliária, o aviso de contestação e o de problema relatado (endereço e link do painel, **sem** o texto nem as fotos) | inquilino | execução de contrato (art. 7º, V); transferência pelo art. 33, IX |
| link `wa.me` da segunda via | montado **no aparelho** (`shared/utils/segunda-via.ts`); nome, imóvel, código da locação, mês, vencimento e valor. Sem CPF, telefone nem e-mail. O servidor não envia nada ao WhatsApp | inquilino | — (a mensagem é enviada por ele) |

**Quem vê o quê** (o código é a barreira: service_role, sem RLS por baixo):
documento marcado «visível ao cliente» → todos os papéis vinculados à locação,
menos o laudo de vistoria (categoria `vistoria`), que nunca vai ao fiador, nem
na lista nem no download (`documentoServeAoPapel`, em `layers/gestao/domain/documentos.ts`);
boleto, comprovantes e segunda via → só o inquilino (`portal-arquivos.ts`);
extrato de repasse → só o proprietário (`portal-locacao.mapper.ts`). Vistoria
(`server/utils/portal-vistorias.ts`, `server/mappers/portal-vistoria.ts`): o laudo
publicado → inquilino e proprietário; a contestação (texto e fotos citadas) → os
inquilinos da locação e a imobiliária, **nunca o proprietário**; a foto reservada e
não citada → só quem a enviou; o problema relatado (texto e fotos) → quem o relatou
e a imobiliária (no painel, a gestão; o corretor só o da locação dele), **nem o
proprietário, nem os outros inquilinos, nem o vistoriador**; fiador → nada do módulo. O vistoriador pode ser
terceiro contratado pela imobiliária e só alcança a vistoria atribuída a ele,
enquanto ela está em rascunho ou devolvida.

### Prazos aplicados pelo cron diário

Constantes em `shared/models/portal.ts`; a política de privacidade as lê.
Implementação em `server/utils/portal-retencao.ts` e `layers/gestao/domain/retencao-portal.ts`.

- **`PORTAL_ACESSO_DIAS_APOS_FIM` = 90 dias** depois do encerramento: a leitura
  deixa de mostrar a locação e o cron apaga o vínculo.
- **`PORTAL_AVISO_FIM_ACESSO_DIAS` = 15 dias** antes do fim do acesso (o aviso sai a partir daí,
  não só no dia exato): quem tem
  acesso à locação encerrada (inquilino, proprietário e fiador) recebe um
  um e-mail por pessoa e locação com o primeiro nome, a imobiliária, o endereço do imóvel, a data
  e o link da Área do Cliente (execução de contrato, art. 7º, V; mesma base dos
  outros avisos). Fica só a data de envio em `aviso_fim_acesso_em`, no vínculo,
  que o cron apaga junto com ele aos 90 dias: não cria prazo de retenção novo.
- **`PORTAL_RETENCAO_ANOS` = 5 anos** depois do encerramento, o expurgo apaga o
  boleto anexado (inclusive os substituídos por segunda via), os comprovantes do
  cliente e os envios nunca confirmados — linha de documento e arquivo, com todas
  as versões. Tira da cobrança os campos `boleto`, `comprovantesCliente` (com
  valor, data e motivo) e `segundaVia`, e, no contrato, reduz o fiador ao nome.
- **O que sobra:** os documentos financeiros que a própria imobiliária subiu
  (comprovante de pagamento ou de repasse), o registro do pagamento (que guarda o
  **nome do arquivo** do comprovante do cliente, não o arquivo), o histórico da
  locação, o contrato e as partes. **O histórico (`hist`) não é tocado:** ele
  guarda «Pediu a segunda via do boleto de MM/AAAA» e «Enviou o comprovante de
  MM/AAAA», com o nome do cliente («Fulano (Área do Cliente)») e a data. A trilha
  (`gestao_eventos`) também não entra no expurgo.
- **Vistorias** (laudo, mídias do vistoriador e do inquilino, eventos e
  ocorrências): a política já diz `PORTAL_RETENCAO_ANOS` depois do encerramento,
  decisão da spec `2026-12-02-vistorias-design.md`. O mesmo expurgo apaga os
  arquivos do bucket `gestao-vistorias` (a pasta de cada vistoria e de cada
  problema relatado, inteira, inclusive envio abandonado) e depois as linhas das
  quatro tabelas. ⚠️ O DELETE em `gestao_vistoria_eventos` depende da migration
  **0068**, que abre o trigger append-only só para locação encerrada há mais de
  5 anos. Sem ela aplicada, o cron loga `portal.retencao_locacao_falhou` em toda
  locação vencida com vistoria, e ela fica na fila com as fotos além do prazo.
- O **cadastro** (`portal_users`: nome, e-mail, CPF/CNPJ, telefone) **não** é
  apagado pelo cron: só o vínculo. Fica até a imobiliária remover o cliente ou o
  titular pedir.

## Quem alcança o quê

- **Cliente final:** só o que é do contrato dele e endereçado ao papel dele.
  Verificado contra as policies reais — ver `supabase/tests/isolamento-portal.sql`.
- **Imobiliária (painel):** tudo do próprio tenant, inclusive
  `contract_internal` e a trilha (leitura). No gestão, o recorte por permissão
  (`Cobranças do aluguel` não abre comissão nem repasse).
- **Plataforma (service role):** tudo. É o poder que sustenta o download
  assinado e a gravação da trilha.
- **`anon`:** nada. Nenhuma das sete tabelas tem grant para o papel anônimo.

## Retenção

### `portal_document_access` — a trilha

**Não entra no expurgo.** Decisão do plano, e a razão é que ela não é dado
tratado *para* o cliente: é **registro da operação de tratamento**. Apagá-la
junto com o resto destruiria justamente a prova de quem acessou o quê — que é o
que responde a pergunta "quem baixou meu contrato?".

Base legal para sobreviver: art. 16, I e II (cumprimento de obrigação legal e
estudo/auditoria), e o interesse legítimo de manter registro de acesso a dado
pessoal.

**Prazo proposto: 5 anos após o encerramento do contrato de locação.** Alinhado
ao prazo geral de prescrição de pretensões de reparação civil (art. 206, §3º, V
do Código Civil), que é o horizonte em que alguém poderia questionar um acesso.

⚠️ **Esse prazo é proposta de engenharia, não parecer.** Precisa de confirmação
do advogado — é o tipo de número que parece arbitrário e não é.

### Boleto, comprovante e fiador (Área do Cliente sobre o gestão)

Os prazos estão em "A Área do Cliente sobre o gestão" acima, e a base é a
**execução de contrato** (art. 7º, V): o boleto, o comprovante que o inquilino
envia e os dados do fiador existem para cobrar e provar o pagamento do aluguel
daquele contrato. Depois de 5 anos o dado deixa de ser necessário e é apagado
(art. 15, I e 16).

⚠️ **Conferir os 5 anos com o jurídico da imobiliária piloto antes de publicar.**

### Documentos e cadastro (legado)

Seguem a régua de inadimplência já decidida no plano: janela de exportação até
**D+90** após a suspensão, eliminação depois, com as exceções do art. 16.

A suspensão por inadimplência **corta o serviço, não retém o dado**: o painel da
imobiliária nunca é cortado (cortar o painel *é* reter dado do cliente, e há
precedente condenando isso), e os arquivos permanecem devolvíveis a ela.

### O que ainda não tem rotina

**Nada disso está automatizado.** Não há job de expurgo, não há exportação em um
clique. Hoje a eliminação seria manual, e a exportação também. Isso é aceitável
enquanto a carteira é de 10 contratos e nenhum cliente pediu; deixa de ser no
dia em que alguém exercer o direito do art. 18 e a resposta depender de alguém
lembrar de rodar um SQL.

Registrado como dívida, não como pronto.

## Para o texto da política, o essencial

O que o cliente final precisa saber, e que o sistema de fato faz:

1. **Quem trata:** a imobiliária, com o imob-ai como operador.
2. **O quê:** nome, e-mail, CPF/CNPJ, telefone, e os documentos do contrato.
3. **Para quê:** dar acesso aos documentos da locação.
4. **Quem mais vê:** documento marcado como visível vai a todos os papéis da
   locação, menos o laudo de vistoria, que não vai ao fiador; boleto e comprovantes só ao inquilino; extrato de repasse só ao
   proprietário. **Adimplência do inquilino sai para os outros dois papéis**
   (`portal-locacao.mapper.ts`): o proprietário vê a `situacao` de cada mês
   (paga, aberta ou atrasada, sem multa e juros), e o fiador vê `emDia`,
   `mesesEmAtraso` e `valorEmAtraso`. Inquilino não vê extrato de repasse; proprietário não vê
   comprovante de pagamento. Vale dizer isso explicitamente — é uma garantia, e
   é contraintuitiva.
5. **Registro de acesso:** todo download, envio de comprovante e pedido de
   segunda via é registrado com quem, o quê e quando. **Sem IP desde que o
   portal passou a ler o gestão** (nenhum caminho grava IP); os downloads do
   portal antigo guardaram o IP e a política diz isso (ver "Preocupações").
6. **Por quanto tempo:** 90 dias de acesso depois do fim da locação; 5 anos para
   o boleto, o comprovante e os dados do fiador; ver "Prazos aplicados".
7. **Como exercer direitos:** pela imobiliária, que é a controladora.
8. **Vistoria:** o inquilino envia texto e fotos de dentro do imóvel ao contestar
   e ao relatar um problema (este, visto só pela imobiliária);
   ficam registradas a primeira abertura do laudo, o aceite e o decurso; o
   proprietário vê só o laudo e a situação, o fiador nada; o vistoriador pode ser
   terceiro contratado; guarda de `PORTAL_RETENCAO_ANOS`.

## Conferências desta rodada (16/09)

- `anon` sem grant nas 7 tabelas ✅ (consultado no banco)
- trilha e `tenant_features` fechadas para escrita de `authenticated`
  (migration 0036) ✅ — antes a proteção era só a ausência de policy, que some
  em silêncio se alguém acrescentar uma `for all`
- `notes`, `external_id` e `admin_fee_percent` fora de todo caminho do portal ✅
  (travado por teste, inclusive contra o mapper voltar a espalhar a row)
- URL assinada com 60s, travada por teste entre 30 e 300 ✅
- isolamento entre clientes verificado contra as policies reais ✅

## Preocupações em aberto (25/11)

- **Os 5 anos** esperam conferência com o jurídico da imobiliária piloto antes de a política
  ir ao ar (nota no topo).
- **IP nas linhas antigas.** `portal_document_access` guarda IP em cada download
  feito antes de o portal ler o gestão (consulta de leitura em 30/11: 12 linhas,
  todas com IP, de 12/09 a 27/09), e nada a expurga. **Decisão do controlador:**
  a política qualifica a frase («desde que a Área do Cliente passou a usar o
  gestão, não guardamos o IP; os downloads anteriores guardaram o endereço»).
  Apagar esses IPs (`update public.portal_document_access set ip = null`) é
  **decisão do jurídico e escrita no banco de produção**: só com aprovação, e
  nada foi rodado. Se for apagar, a frase da política perde a segunda metade no
  mesmo PR.
- **Cadastro do cliente** (`portal_users`) sem prazo automático depois que o
  acesso acaba. A política diz isso; se o jurídico quiser prazo, é cron novo.
- **Arquivos fora das listas do expurgo.** O expurgo apaga pelo que a locação
  aponta (`documentosDoCliente`) e pelas pastas órfãs da locação no bucket.
  Documento `financeiro` que a imobiliária subiu e que não é o boleto nem o
  comprovante do cliente fica, de propósito (é livro dela).
