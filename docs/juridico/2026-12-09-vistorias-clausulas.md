> ⚠️ **Rascunho técnico, não é parecer.** Precisa ser validado por advogado(a) com inscrição na OAB antes de ir a
> qualquer contrato ou cliente. As teses e as decisões citadas vêm de pesquisa em fontes públicas e devem ser
> conferidas nos textos oficiais e nos acórdãos completos.

# Vistorias: cláusulas contratuais, base legal e conferência com o sistema

Data: 2026-12-09 · Status: **rascunho para validação jurídica**

Fecha o item 5 do handoff (`docs/superpowers/plans/2026-12-05-vistorias-handoff.md`, PR 164): o jurídico que
falta antes de ligar a flag `vistorias` para o primeiro cliente. Parte da seção «Base legal» de
`docs/superpowers/specs/2026-12-02-vistorias-design.md`, que já dizia o essencial: **a lei não dá prazo para
contestar o laudo nem diz que o silêncio vale como aceite; quem cria essa regra é o contrato.** O sistema só
aplica.

## Resumo

**Cláusulas** (seção 2): entrega e ciência do laudo pela Área do Cliente com aviso por e-mail; 5 dias corridos,
contados em 120 horas a partir do envio, para aceitar ou contestar item a item com fotos; o silêncio gera
**presunção relativa** de concordância com o laudo; adendo ou nova vistoria vinculada reabrem o prazo; laudo
travado desde o envio para revisão; vistoria de saída comparada com a de entrada; relato de problemas durante a
locação; guarda de 5 anos depois do encerramento e eliminação em seguida. Há também cláusulas para o contrato de
administração entre a imobiliária e o proprietário.

**Sólido:**

- o laudo como prova do estado do imóvel (Lei 8.245/91, arts. 22, V, e 23, III);
- o meio eletrônico, quando as partes o admitem no contrato (MP 2.200-2/2001, art. 10, § 2º);
- a foto digital com hash SHA-256 (CPC, art. 422, § 1º; CC, art. 225);
- a contagem do prazo definida pelas partes (CC, art. 132, que admite convenção em contrário);
- a base legal LGPD de execução do contrato (art. 7º, V).

**Discutível:**

- o silêncio como aceite num contrato de adesão (CC, arts. 111, 423 e 424). Escrito como presunção relativa e
  com ressalva dos vícios ocultos, tende a se sustentar; escrito como renúncia, tende a cair;
- o e-mail sem prova de **entrega**: o STJ oscila e, quando aceita, costuma exigir a prova de que a mensagem
  chegou;
- o aceite de um co-locatário obrigando os demais;
- **os 5 anos de guarda.** Cobrem a prescrição de 3 anos que parte dos tribunais estaduais aplica a danos no
  imóvel locado (CC, art. 206, § 3º, V). Não cobrem os 10 anos que a Corte Especial do STJ fixou para a
  responsabilidade contratual em geral (EREsp 1.281.594/SP, 2019; CC, art. 205).

**Lacunas no código** (seção 5, 14 itens). Antes do primeiro cliente:

- **L2:** «e-mail enviado» quer dizer aceito pelo provedor, não entregue; devolução não suspende o prazo;
- **L5:** a imutabilidade do laudo só existe na aplicação: o banco aceita regravar o laudo e os adendos, e não
  há hash do texto do laudo;
- **L7:** o evento de aceite pode faltar sem ninguém perceber, e o PDF sai sem a data do aceite;
- **L10:** não há como registrar uma contestação recebida fora da plataforma;
- **L11:** locação sem `encerrada_em` nunca é expurgada, e não há suspensão do expurgo durante um processo.

Nenhuma delas impede o uso. Cada uma enfraquece uma frase da cláusula, e a seção 5 diz qual.

> **Atualização de 09/12:** as cinco foram corrigidas no PR 172 (theussoares/imob-ai#172), ainda não mesclado.
> Elas só valem em produção **depois do merge e das migrations 0069 e 0070**. A L2 depende também do webhook
> configurado no provedor de e-mail. Até lá, as ressalvas das cláusulas continuam valendo. O que o PR fez está
> em cada lacuna da seção 5, na linha «Corrigida».


## 1. Como o sistema funciona hoje (premissas das cláusulas)

Conferido no código em 09/12 (`main` em `fd2d8c5`):

1. O vistoriador preenche o laudo por cômodo e item, com fotos e vídeos, no app de campo. As fotos são
   reduzidas no aparelho, o que remove o EXIF, inclusive a localização.
2. **Enviar para revisão trava o laudo.** A imobiliária só publica ou devolve com motivo; quem tem a permissão
   `publicarVistoria` publica direto do rascunho.
3. **Publicar** exige o inquilino com a Área do Cliente ativa e grava `publicada_em`. O e-mail sai em seguida.
   **O prazo só abre quando o provedor de e-mail aceita a mensagem**: `email_enviado_em` e
   `prazo_ate = envio + 5 × 24 h`.
4. A primeira abertura do laudo pelo inquilino grava o evento `aberta_pelo_inquilino`. Aceitar e contestar
   (item a item, com texto e fotos) só valem dentro do prazo.
5. Prazo vencido sem resposta: a tela já mostra «aprovada por decurso», e o cron diário grava o estado e o
   evento `aprovada_por_decurso`, com a data do prazo.
6. Contestação → **adendo** (correção por item, guardada à parte do laudo original) ou **nova vistoria
   vinculada**. As duas reabrem o ciclo de e-mail e 5 dias.
7. A saída nasce como cópia do laudo vigente da entrada (original mais adendos) e é comparada item a item.
8. As fotos têm SHA-256 calculado pelo servidor quando o arquivo chega, e o laudo impresso lista os hashes.
9. Os eventos ficam numa tabela append-only. Cinco anos depois de `encerrada_em`, o cron apaga laudo, fotos,
   contestação, relatos e histórico (migrations 0067/0068).

Papéis na LGPD: **a imobiliária é controladora; a plataforma é operadora** (art. 5º, VI e VII; art. 39), como
`app/pages/privacidade.vue` já declara. O vistoriador terceirizado é operador da imobiliária.

## 2. Cláusulas

As cláusulas estão escritas para o modelo de contrato da imobiliária. Termos entre colchetes são do contrato
dela. «Área do Cliente» é o ambiente de acesso individual, com login e senha, que a ADMINISTRADORA disponibiliza
ao LOCATÁRIO.

### 2.1 Contrato de locação

**Cláusula [X]: Da vistoria e do laudo**

[X].1. O estado do imóvel na entrega das chaves será registrado em **laudo de vistoria de entrada**, descrito por
cômodo e por item, com fotografias e, quando houver, vídeos. O laudo integra este contrato para todos os fins,
inclusive os dos arts. 22, V, e 23, III, da Lei 8.245/1991.

[X].2. Ao fim da locação, a **vistoria de saída** registrará o estado do imóvel item a item, comparado com o
laudo de entrada vigente (o original com os adendos publicados). O LOCATÁRIO responde pelas diferenças, salvo
as deteriorações decorrentes do uso normal (art. 23, III).

[X].3. A vistoria pode ser feita por empregado da ADMINISTRADORA ou por vistoriador contratado por ela.

**Cláusula [X+1]: Do meio eletrônico de entrega, ciência e resposta**

[X+1].1. As partes elegem a **Área do Cliente** como meio de entrega do laudo de vistoria, de seus adendos e de
nova vistoria vinculada, e como meio de resposta do LOCATÁRIO (aceite ou contestação). Elegem também o
**e-mail cadastrado pelo LOCATÁRIO** como meio de aviso da publicação. As partes reconhecem esses meios como
válidos para comprovar autoria e integridade dos documentos e das manifestações, nos termos do art. 10, § 2º,
da Medida Provisória 2.200-2/2001.

[X+1].2. O LOCATÁRIO obriga-se a manter o e-mail cadastrado atualizado e a guardar sigilo da senha da Área do
Cliente. Responde pelas manifestações feitas com o seu acesso, salvo se comunicar antes à ADMINISTRADORA o uso
indevido.

[X+1].3. Havendo mais de um LOCATÁRIO, cada um nomeia os demais seus procuradores, com poderes para receber o
aviso de publicação, aceitar ou contestar o laudo. O aviso enviado a qualquer deles e a resposta dada por
qualquer deles valem para todos.

[X+1].4. O LOCATÁRIO que não puder acessar a Área do Cliente durante o prazo pode, **dentro do mesmo prazo**,
pedir à ADMINISTRADORA cópia do laudo e entregar a contestação por escrito no endereço [da ADMINISTRADORA] ou
pelo e-mail [da ADMINISTRADORA]. A ADMINISTRADORA registra a contestação na plataforma com a data do
recebimento. *(Depende da lacuna L10: hoje não há como registrar essa contestação no sistema. Até lá, a
ADMINISTRADORA precisa de procedimento manual, e o decurso não pode ser tratado como aceite nesse caso.
Corrigida no PR 172: depois do deploy, a ressalva sai.)*

**Cláusula [X+2]: Do prazo para aceitar ou contestar**

[X+2].1. O LOCATÁRIO terá **5 (cinco) dias corridos**, contados **hora a hora (120 horas)** a partir do envio do
aviso de publicação ao e-mail cadastrado, para aceitar ou contestar o laudo pela Área do Cliente. O prazo
termina no dia e na hora informados no aviso e na Área do Cliente.

[X+2].2. Nos termos do art. 132, *caput*, do Código Civil, as partes convencionam que esse prazo **não se
prorroga** por sábado, domingo ou feriado e **não exclui o dia do começo**.

[X+2].3. Considera-se envio o registro da aceitação da mensagem pelo serviço de envio de e-mail da plataforma.
Se a mensagem retornar como não entregue, o prazo não corre até novo envio com sucesso. *(Segunda frase
condicionada à lacuna L2: hoje o sistema não sabe de devoluções. Sem L2 resolvida, retire a frase e mantenha a
L4 como regra operacional. Corrigida no PR 172, com uma diferença de redação: o sistema suspende o prazo
quando **nenhuma** das mensagens do envio é entregue (havendo dois locatários, basta um receber para o prazo
correr), e só quando o provedor informa a devolução. Sugestão: «Se nenhuma das mensagens for entregue e o
serviço de envio informar a devolução, o prazo não corre até novo envio».)*

**Cláusula [X+3]: Da contestação e do efeito do silêncio**

[X+3].1. A contestação é feita **item a item** do laudo, com a descrição da divergência e, quando possível,
fotografias. Os itens não contestados seguem a regra do [X+3].3.

[X+3].2. Recebida a contestação, a ADMINISTRADORA publica **adendo** com a correção dos itens que acolher,
justificando os que não acolher, ou faz **nova vistoria vinculada** à original. O laudo original fica
preservado. O adendo e a nova vistoria passam pelo mesmo procedimento de aviso e prazo desta cláusula.

[X+3].3. Decorrido o prazo sem aceite nem contestação, **presume-se que o LOCATÁRIO concorda** com a descrição
do laudo, nos termos do art. 111 do Código Civil. A presunção admite prova em contrário e **não alcança**:

- (a) os vícios ou defeitos anteriores à locação que não pudessem ser percebidos numa inspeção visual comum,
  pelos quais o LOCADOR continua responsável (art. 22, IV, da Lei 8.245/1991);
- (b) os itens que o laudo não descreve.

[X+3].4. O aceite expresso tem o mesmo efeito do [X+3].3.

**Cláusula [X+4]: Da integridade do laudo e dos registros**

[X+4].1. Enviado para revisão ou publicado, o laudo **não é mais editado**. Qualquer alteração deixa registro:
devolução ao vistoriador com motivo (antes da publicação), adendo ou nova vistoria vinculada (depois dela).

[X+4].2. A plataforma registra, com data e hora, a publicação, o envio do aviso, a primeira abertura do laudo
pelo LOCATÁRIO, o aceite, a contestação, o decurso do prazo e a publicação de adendos. Registra também a
**impressão digital (SHA-256)** de cada fotografia e vídeo, listada no laudo impresso. As partes aceitam esses
registros como prova, nos termos do art. 225 do Código Civil e do art. 422 do Código de Processo Civil, sem
prejuízo de outras provas.

[X+4].3. O laudo impresso pela plataforma pode ser assinado eletronicamente pelas partes em serviço de
assinatura de sua escolha. A assinatura reforça a prova, mas não é condição para os efeitos desta cláusula.

**Cláusula [X+5]: Dos problemas surgidos durante a locação**

[X+5].1. O LOCATÁRIO comunica à ADMINISTRADORA, pela Área do Cliente («Registrar problema») ou por escrito,
qualquer dano ou defeito cuja reparação caiba ao LOCADOR, logo que surgir (art. 23, IV, da Lei 8.245/1991). O
relato fica registrado com data e hora e é usado como referência na vistoria de saída.

**Cláusula [X+6]: Do tratamento de dados e da guarda dos registros**

[X+6].1. A ADMINISTRADORA trata o laudo, as fotografias e os vídeos do imóvel, as respostas do LOCATÁRIO e os
registros desta cláusula para executar este contrato e, depois do seu término, para o exercício regular de
direitos em eventual processo judicial, administrativo ou arbitral (Lei 13.709/2018, art. 7º, V e VI). Os
detalhes estão na política de privacidade disponível na Área do Cliente.

[X+6].2. Os registros são guardados por **5 (cinco) anos contados do encerramento da locação** e eliminados em
seguida, salvo se houver processo ou procedimento em curso sobre a locação, caso em que são guardados até o fim
dele. *(A ressalva final depende da lacuna L11: hoje não há suspensão do expurgo. Até ela existir, a
ADMINISTRADORA precisa exportar e guardar fora da plataforma o que estiver em disputa. Corrigida no PR 172. O
PR também presume encerrada, no dia da última movimentação, a locação que parou antes do contrato e ficou 5
anos parada. Sugestão de acréscimo: «ou, se a locação não chegar a ser contratada, da última movimentação».)*

[X+6].3. O LOCATÁRIO evitará fotografar pessoas, documentos e objetos pessoais nas fotos de contestação e de
relato de problema, limitando-se ao item do imóvel.

### 2.2 Contrato de administração (imobiliária e proprietário)

**Cláusula [Y]: Das vistorias**

[Y].1. O PROPRIETÁRIO autoriza a ADMINISTRADORA a fazer as vistorias de entrada e de saída pela plataforma
digital que utiliza, com vistoriador próprio ou contratado, e a adotar com o LOCATÁRIO o procedimento de
ciência eletrônica, prazo de 5 dias corridos e presunção de concordância descrito no contrato de locação.

[Y].2. O PROPRIETÁRIO terá acesso ao laudo publicado, aos adendos e à situação de cada vistoria. A contestação
e os relatos de problema do LOCATÁRIO, por mostrarem o interior do imóvel habitado, são repassados pela
ADMINISTRADORA na medida do necessário.

[Y].3. A ADMINISTRADORA é controladora dos dados pessoais tratados nas vistorias. A plataforma e o vistoriador
contratado atuam como operadores. Os registros são guardados por 5 (cinco) anos depois do encerramento da
locação, nos termos do contrato de locação.

[Y].4. Ao fim da guarda, o PROPRIETÁRIO que quiser manter cópia do laudo deve pedi-la à ADMINISTRADORA antes
da eliminação. Depois de entregue, a cópia fica sob a responsabilidade dele.

> O contrato de administração é relação de consumo (seção 3.4). Cláusula que limite a responsabilidade da
> ADMINISTRADORA pela condução da vistoria seria nula (CDC, art. 51, I). Por isso não há uma aqui.

### 2.3 Fiança (opcional)

O fiador não vê a vistoria no sistema (decisão da spec). Se a imobiliária pretende cobrar do fiador os danos
apurados na saída, recomenda-se cláusula na fiança: o fiador declara conhecer o procedimento das cláusulas
[X] a [X+4] e aceita que o laudo assim formado vale para a garantia. A fiança se interpreta restritivamente
(CC, art. 819), e há decisões que exigem o acompanhamento do fiador na vistoria (seção 4, risco R8).

## 3. Base legal por cláusula

| Cláusula | Fundamento | Solidez | Observação |
|---|---|---|---|
| [X] Vistoria e laudo | Lei 8.245/91, art. 22, V (descrição do estado do imóvel, se pedida), art. 23, III (devolver como recebeu, salvo desgaste normal) | **Sólida** | A lei não obriga a vistoria, mas sem ela o locador quase não prova dano. TJs negam indenização sem laudos de entrada e saída, ou com laudo feito sem o locatário |
| [X+1] Meio eletrônico | MP 2.200-2/2001, art. 10, § 2º; CC, art. 107 (forma livre); CPC, arts. 411, II, e 441; Lei 8.245/91, art. 58, IV (notificação por meio que o contrato autoriza, por analogia) | **Sólida** com a cláusula | A Lei 14.063/2020 trata de interações com entes públicos (art. 1º). Entre particulares vale a MP. A classificação do art. 4º da Lei 14.063 (simples, avançada, qualificada) serve de referência: o aceite pela plataforma é assinatura **simples** |
| [X+1].3 Procuradores recíprocos | Lei 8.245/91, art. 2º (solidariedade entre locatários); CC, arts. 653 e 278 | **Discutível** | Sem a cláusula, o aceite de um co-locatário dificilmente obriga os demais (CC, art. 278: o ajuste com um devedor solidário não agrava a posição dos outros). Com ela, a tese fica razoável e é comum em contratos |
| [X+2] Prazo em 120 h | CC, art. 132, *caput* (contagem «salvo disposição legal ou convencional em contrário») e § 1º (prorrogação em feriado) | **Sólida**, se escrita | Sem a cláusula vale a regra do art. 132: exclui o dia do começo, inclui o do vencimento e prorroga no feriado. O sistema **não** conta assim (L1). A cláusula alinha o contrato ao código |
| [X+3].3 Silêncio | CC, art. 111 (o silêncio é anuência quando as circunstâncias ou os usos o autorizam e a lei não exige declaração expressa); arts. 423 e 424 (adesão); Lei 8.245/91, arts. 22, IV, e 45 | **Discutível** | O contrato cria a «circunstância» do art. 111. O risco é o contrato de adesão: se a cláusula for lida como renúncia antecipada de direito, é nula pelo art. 424, e cláusula que afaste o art. 22 é nula pelo art. 45. Por isso a redação fala em **presunção relativa** e ressalva os vícios ocultos. Não achei acórdão que julgue o decurso de prazo contratual de vistoria; o que há trata da ausência de laudo ou do laudo sem o locatário |
| [X+3].2 Adendo e nova vistoria | CC, arts. 421 e 422 (boa-fé) | **Sólida** | Responder a cada item contestado é o que dá à presunção do [X+3].3 o lastro de boa-fé |
| [X+4] Integridade | CC, art. 225 (reprodução eletrônica faz prova plena se não impugnada); CPC, art. 422, § 1º (foto digital impugnada pede autenticação eletrônica ou perícia); MP 2.200-2, art. 10, § 2º | **Sólida** para as fotos; **parcial** para o texto | O SHA-256 de cada foto é a «autenticação eletrônica» do art. 422. O texto do laudo não tem hash nem trava no banco (L5) |
| [X+5] Problemas na locação | Lei 8.245/91, art. 23, IV | **Sólida** | O registro com data é a prova de que o aviso foi dado |
| [X+6] Dados e guarda | LGPD, arts. 6º, 7º, V e VI, 9º, 15, 16; CC, arts. 205 e 206, § 3º, I e V | **Sólida** na base legal; **discutível** no prazo | Ver 3.1 |
| [Y] Administração | CDC, arts. 2º, 14, 27, 51; LGPD, arts. 5º, VI e VII, e 39 | **Sólida** | STJ: o CDC se aplica à administração imobiliária (3ª Turma, 2013) |

### 3.1 Os 5 anos de guarda

A guarda serve para a imobiliária e o proprietário se defenderem, ou cobrarem, enquanto a pretensão não
prescreve. As candidatas:

| Pretensão | Prazo | Fonte |
|---|---|---|
| Aluguéis e encargos | 3 anos | CC, art. 206, § 3º, I |
| Danos ao imóvel locado, lidos como reparação civil | 3 anos da entrega das chaves | CC, art. 206, § 3º, V; acórdão do TJRJ encontrado na pesquisa |
| Danos ao imóvel lidos como inadimplemento contratual (art. 23, III) | **10 anos** | CC, art. 205; STJ, Corte Especial, EREsp 1.281.594/SP (15/05/2019): «a pretensão indenizatória decorrente do inadimplemento contratual sujeita-se ao prazo decenal» quando a lei não fixa outro |
| Proprietário contra a administradora (fato do serviço) | 5 anos | CDC, art. 27 |
| Dívida líquida em instrumento particular | 5 anos | CC, art. 206, § 5º, I |

**Leitura:** 5 anos cobrem as pretensões de 3 anos e as de 5, mas não a tese decenal, que é a do STJ para
responsabilidade contratual. Não achei acórdão do STJ que aplique especificamente o art. 205 a danos no imóvel
locado. Na prática, a cobrança de danos costuma vir nos primeiros meses depois da saída, junto com a caução.

**Decisão pendente (D1):** manter 5 anos (risco baixo, já prometido na política) ou guardar por 10 anos só o
**núcleo probatório**: laudo vigente, lista de hashes e eventos, sem as fotos da contestação e dos relatos.
Mudar o prazo muda código (`PORTAL_RETENCAO_ANOS`, migration 0068), política e runbook juntos.

### 3.2 LGPD

- **Base legal.** Durante a locação, execução do contrato (art. 7º, V). Depois do encerramento, o contrato já
  não justifica guardar: a base passa a ser o **exercício regular de direitos** (art. 7º, VI). A política e o
  runbook citam só o inciso V (proposta na seção 6). O término do tratamento (art. 15, I) só ocorre quando a
  finalidade de defesa se esgota, o que justifica o prazo com o art. 16.
- **Dados sensíveis incidentais (art. 11).** A foto de dentro de casa habitada pode mostrar objeto religioso,
  remédio ou pessoa, inclusive criança (art. 14). O tratamento não tem esse fim. O controle é orientar quem
  fotografa: o vistoriador, a tela de contestação e a cláusula [X+6].3.
- **Necessidade (art. 6º, III).** O EXIF, que leva a localização, é removido no aparelho. O proprietário não vê
  contestação nem relatos. O vistoriador não vê dados das partes. Está bem resolvido.
- **Transparência (arts. 6º, VI, e 9º).** A política já descreve abertura, aceite, decurso, fotos e prazo. Falta
  dizer que o silêncio por 5 dias vale como aceite e a partir de quando o prazo corre (seção 6).
- **Transferência internacional (art. 33).** O e-mail de aviso passa pelo provedor nos EUA, como já declarado
  em `lgpd-site-publico.md`. Fotos e banco ficam em São Paulo.
- **Direitos do titular (art. 18).** Pedido de eliminação durante a guarda pode ser recusado com base no art.
  16 e no art. 7º, VI. A resposta deve dizer o motivo e a data prevista de eliminação.

### 3.3 Marco Civil (Lei 12.965/2014)

- Art. 7º, VIII: informação clara sobre coleta e guarda. É atendido pela política.
- **Art. 15: o provedor de aplicação que atua como pessoa jurídica com fins econômicos deve guardar por 6 meses
  os registros de acesso** (IP, data e hora). O runbook diz que os logs de runtime da Vercel têm «retenção curta
  do plano», e a política afirma que a Área do Cliente não guarda IP. É uma pendência **geral** da plataforma,
  não só das vistorias, mas pesa aqui: o IP no aceite é a contraprova natural de autoria (L8).

### 3.4 CDC

- **Locação (locador e locatário):** o STJ afasta o CDC dos contratos regidos pela Lei 8.245/91, por serem
  microssistemas distintos. Entendimento firme, reafirmado em 2025. A proteção do inquilino vem dos arts. 423 e
  424 do CC (adesão) e do art. 45 da Lei 8.245.
- **Administração (proprietário e imobiliária):** relação de consumo (STJ, 3ª Turma, 2013: o proprietário é
  destinatário final do serviço). Isso pesa no contrato de administração ([Y]) e no prazo de 5 anos do art. 27.

## 4. Riscos e mitigação

| # | Risco | Probabilidade × impacto | Mitigação |
|---|---|---|---|
| R1 | **Silêncio como aceite** anulado como cláusula abusiva de adesão | Média × alto | Presunção relativa, ressalva dos vícios ocultos e dos itens não descritos, cláusula em destaque (negrito) e prazo informado no próprio aviso, que o sistema já faz. Avaliar prazo maior (7 ou 10 dias) se a imobiliária aceitar: custa pouco e tira o argumento de prazo exíguo |
| R2 | **E-mail sem prova de entrega**: «nunca recebi» | Alta × alto | O evento `aberta_pelo_inquilino` é a prova mais forte de ciência. Regra operacional: **vistoria sem abertura até o 3º dia → a imobiliária contata o inquilino por outro meio e registra**. O `/gestao` mostra se abriu. Código: L2 e L4 |
| R3 | **Inquilino sem internet** ou que não consegue entrar | Baixa × médio | Publicar já exige a conta ativa. A cláusula [X+1].4 dá canal presencial; o sistema precisa de L10 para registrá-lo |
| R4 | **Foto contestada** por falta de metadados («foto de outro imóvel», «foto antiga») | Média × médio | Quem tem o ônus é quem impugna: o CPC, art. 422, § 1º, pede autenticação ou perícia. A autenticação é o SHA-256 listado no PDF mais `recebida_em` do servidor, mais o histórico de quem enviou. A remoção do EXIF é proposital (privacidade) e deve ser explicada no laudo. Reforço: assinar o PDF em serviço de assinatura avançada (gov.br, por exemplo) logo depois do aceite ou do decurso, o que congela texto e hashes |
| R5 | **Texto do laudo alterado** depois da publicação, ou acusação de que foi | Baixa × alto | Hoje só a aplicação impede (L5). Código: trigger no banco e hash do laudo no evento `publicada` |
| R6 | **Co-locatário** alega que não foi avisado ou que não aceitou | Média × médio | Cláusula [X+1].3; código: L3 |
| R7 | **Prescrição decenal** cobrada depois do expurgo | Baixa × médio | Decisão D1. Exportar o PDF assinado e guardá-lo fora quando houver disputa à vista |
| R8 | **Fiador** contesta laudo que não acompanhou | Média × médio | Cláusula 2.3. Opção de produto: mostrar o laudo publicado ao fiador, só leitura (decisão de produto, não jurídica) |
| R9 | **Dado sensível** ou de criança em foto de contestação | Baixa × médio | Orientação na tela e na cláusula [X+6].3. A imobiliária pode recortar ou ocultar ao repassar ao proprietário |
| R10 | **Expurgo durante processo** apaga a prova | Baixa × alto | L11 (suspensão do expurgo, corrigida no PR 172). Até o deploy, procedimento manual de exportação |

## 5. Conferência com o código

O que cada cláusula afirma e o que o sistema prova hoje. **Nenhum código foi alterado.** As lacunas ficam como
pendências.

| Promessa da cláusula | Onde o sistema registra | Situação |
|---|---|---|
| Data e hora da publicação | `gestao_vistorias.publicada_em`; evento `publicada` (`server/utils/gestao-vistorias.ts`) | ✅ |
| Data e hora do envio do aviso | `email_enviado_em` e evento `email_enviado` com `prazoAte` (`server/utils/vistoria-avisos.ts`), gravados só quando o provedor aceita | ⚠️ aceite ≠ entrega (L2); destinatários não registrados (L3) |
| Prazo de 5 dias corridos | `prazoDe` = envio + 5 × 24 h (`layers/gestao/domain/vistoria-estados.ts`); vencido é estritamente depois; o e-mail informa data, hora e fuso | ⚠️ conta em horas, não pelo CC, art. 132 (L1); a cláusula [X+2] alinha |
| Abertura pelo inquilino | evento `aberta_pelo_inquilino`, uma vez por cliente por ciclo (`server/utils/portal-vistorias.ts`) | ✅ (falha silenciosa: L7) |
| Aceite com data e autor | estado `aceita` e evento `aceita` com `ator_portal_user_id` e nome | ⚠️ evento pode faltar (L7); sem IP (L8) |
| Contestação item a item com fotos | evento `contestada` com `dados.itens`; fotos conferidas como do inquilino, deste item, confirmadas | ✅ (a falha do evento devolve 503, não se perde) |
| Silêncio → decurso | `estadoEfetivo` na leitura e cron `aplicarDecurso`, evento do `sistema` com `prazoAte` | ✅ (decurso independe de abertura: L4) |
| Adendo e nova vistoria reabrem o prazo | `publicarAdendo` → `publicada` zerando e-mail e prazo; `origem_id` e `substituida` | ✅ (adendo sem foto nova, fora do escopo; correções em coluna mutável: L5) |
| Laudo imutável desde o envio para revisão | `podeGravarLaudo` (só rascunho e devolvida); `EDITAVEIS` nas mídias; trigger `gestao_vistoria_midias_trava_item` | ⚠️ fotos travadas no banco; **texto do laudo e adendos só na aplicação** (L5) |
| Hash das fotos | `sha256` calculado no servidor na confirmação; `check (not confirmada or sha256 is not null)`; listado no laudo impresso | ✅ (hash só a partir do recebimento; `recebida_em` fora do PDF: L6) |
| Trilha de eventos | `gestao_vistoria_eventos` append-only por trigger (0067), UPDATE sempre recusado | ✅ (sem IP: L8; o PDF não mostra a trilha: L9) |
| Vistoria de saída comparada | saída copia o laudo vigente da entrada (`entrada_id` com FK na mesma locação) | ✅ |
| Relato de problema com data | `gestao_vistoria_ocorrencias.criado_em` e evento `ocorrencia_registrada` | ✅ |
| Guarda de 5 anos e expurgo | `expurgarVistorias` (`server/utils/portal-retencao.ts`): arquivos e quatro tabelas; 0068 libera o DELETE de eventos só para locação encerrada há mais de 5 anos, no mesmo fuso e com a mesma comparação do cron | ⚠️ depende de `encerrada_em`; sem suspensão por litígio (L11) |
| Contestação recebida fora da plataforma | — | ❌ (L10) |

### Lacunas

Severidade: **A** = resolver antes do primeiro cliente ou retirar a frase da cláusula; **B** = resolver logo
depois; **C** = melhoria.

- **L1 (C, resolvida pela cláusula): o prazo é contado em 120 horas, não pelo CC, art. 132.**
  - `prazoDe` soma 5 × 24 h ao instante do envio. Pelo art. 132, um envio às 15h do dia 1 venceria às 23h59 do
    dia 6, prorrogado se o dia 6 for feriado; o sistema encerra às 15h do dia 6.
  - A cláusula [X+2] convenciona a contagem em horas, como o art. 132 permite.
  - Resta um detalhe: o fuso do aviso é fixo (`FUSO_GESTAO`, Mato Grosso do Sul), e a imobiliária de outro
    estado precisa saber disso. A cláusula diz «no dia e na hora informados no aviso».
- **L2 (A): «envio» quer dizer aceito pelo provedor, não entregue.**
  - O sistema grava o prazo quando a API do provedor aceita a mensagem. Não guarda o id da mensagem, não recebe
    webhook de entrega ou devolução, e uma devolução não suspende o prazo.
  - O STJ, quando aceita notificação por e-mail, costuma pedir prova de entrega (protocolo do provedor).
  - Pendência:
    - guardar o id da mensagem no evento `email_enviado`;
    - receber os webhooks de entrega e devolução;
    - na devolução, gravar evento e suspender o prazo.
  - Sem isso, retirar a segunda frase de [X+2].3.
  - **Corrigida no PR 172:**
    - `email_enviado` guarda, por destinatário, o `portalUserId` e o id da mensagem, o que resolve também a L3;
    - o webhook assinado `/api/webhooks/email` grava `email_entregue` e `email_devolvido`;
    - quando todas as mensagens do envio atual voltam, o evento `prazo_suspenso` zera o prazo, e a imobiliária
      reenvia depois de corrigir o endereço.
- **L3 (B): os destinatários do aviso não ficam registrados.**
  - O prazo abre se **ao menos um** inquilino recebeu (`algum = true`), e o evento não diz quais.
  - O aceite de qualquer inquilino encerra o ciclo para todos.
  - Pendência: registrar no evento os `portal_user_id` dos destinatários aceitos e dos que falharam (ids, não
    e-mails).
- **L4 (B): o decurso não depende de abertura.**
  - O cron aprova por decurso mesmo sem `aberta_pelo_inquilino`, e o PDF não diz se o laudo foi aberto.
  - Pendência: o PDF e o `/gestao` marcarem «aprovada por decurso **sem abertura**», e um alerta no 3º dia sem
    abertura (regra operacional do R2).
- **L5 (A): a imutabilidade do texto do laudo existe só na aplicação.**
  - `gravarVistoria` regrava as colunas `laudo` e `adendos` em toda transição. Nenhum trigger impede UPDATE
    nelas a partir de `em_revisao`.
  - O evento `publicada` não leva hash do laudo, e `adendo_publicado` leva só o número.
  - As fotos têm essa proteção (trigger e hash); o texto não.
  - Pendência:
    - trigger que recuse mudar `laudo` fora de rascunho e devolvida, e mudar `adendos` além de acrescentar;
    - SHA-256 do laudo canônico no evento `publicada` e de cada adendo no `adendo_publicado`;
    - o PDF mostrar esses hashes.
  - **Corrigida no PR 172:**
    - o trigger `gestao_vistorias_trava_laudo` (0069) impede três coisas: mudar o laudo fora de rascunho e
      devolvida, mexer em `adendos` além de acrescentar, e trocar `publicada_em`;
    - todo evento de transição leva o SHA-256 do laudo e dos adendos, calculado pelo banco;
    - o laudo impresso mostra o selo.
- **L6 (C): hash e datas das fotos.**
  - O hash prova a integridade do recebimento em diante, não do aparelho ao servidor. É aceitável, e a cláusula
    não promete mais.
  - `capturada_em` é o relógio do aparelho (descartado se estiver no futuro).
  - `recebida_em`, a contraprova do servidor, não aparece no PDF.
  - O objeto no bucket pode ser sobrescrito pela service_role: o hash revela, mas não impede.
  - Pendência: mostrar `recebida_em` no PDF e uma linha explicando a remoção do EXIF.
- **L7 (A): um evento pode faltar sem ninguém perceber.**
  - `aberta_pelo_inquilino`, `aceita`, `publicada`, `email_enviado` e `aprovada_por_decurso` são gravados
    **depois** do estado, e a falha vai só ao log.
  - Aceite sem evento faz `desfechoDe` devolver `null`: **o PDF sai sem a data do aceite**.
  - Pendência: gravar estado e evento na mesma transação (RPC), ou uma reconciliação diária que alerte sobre
    estado sem evento.
  - **Corrigida no PR 172:** a RPC `gestao_vistoria_transicao` grava estado e evento na mesma transação. Toda
    transição passa por ela, e uma falha devolve erro em vez de deixar o estado sem evento.
- **L8 (B): nenhum IP ou user-agent nas respostas do inquilino.**
  - A autoria do aceite repousa no login (senha). Somado ao Marco Civil, art. 15 (6 meses de registros de
    acesso, seção 3.3), há pendência geral de guarda de logs.
  - Decisão D2:
    - gravar IP e user-agent nos eventos `aceita` e `contestada` e guardar 6 meses de registros de acesso, o
      que muda a frase da política «não guardamos o endereço de internet (IP)»;
    - ou aceitar a prova só por login.
- **L9 (B): o laudo impresso não mostra a trilha.**
  - O rodapé tem publicação, desfecho e hashes. Faltam: data do envio do aviso, prazo, primeira abertura, nome
    de quem aceitou, adendos com data e autor, e `recebida_em`.
  - O PDF é gerado no navegador na hora: não há cópia guardada do documento como publicado.
  - Pendência: rodapé com a trilha, que é o que se junta a um processo.
- **L10 (A): não há como registrar contestação recebida fora da plataforma.**
  - Só o inquilino transiciona para `contestada`. A imobiliária não consegue registrar uma contestação entregue
    por escrito nem prorrogar o prazo com motivo, e o cron aprova por decurso mesmo assim.
  - Pendência: ação da gestão «registrar contestação recebida por outro meio» (com anexo e data do
    recebimento) ou «prorrogar prazo» (com motivo e evento).
  - Sem isso, [X+1].4 vira procedimento manual.
  - **Corrigida no PR 172:**
    - a gestão ganhou a ação «Registrar contestação recebida por outro meio», com data do recebimento, meio,
      itens do laudo e documento opcional da mesma locação;
    - a contestação é julgada pela data do recebimento, então vale mesmo lançada depois do decurso;
    - o evento registra quem lançou;
    - «prorrogar prazo» não foi feito.
- **L11 (A para a guarda): o expurgo tem dois buracos.**
  - Depende de `encerrada_em`: locação cancelada ou arquivada sem encerramento **nunca** é expurgada, e a
    política promete 5 anos.
  - Não há suspensão por litígio: um processo aberto no 4º ano perde a prova no 5º.
  - Pendência: um critério de expurgo para locação sem encerramento e uma marca de suspensão por locação, com
    evento e motivo.
  - Fora do sistema, e a política deve dizer: PDFs assinados em serviço externo, e-mails e downloads ficam com
    quem os baixou.
  - **Corrigida no PR 172:**
    - a locação que parou antes do contrato e ficou 5 anos sem movimento é presumida encerrada no dia da
      última movimentação;
    - a Ativa sem movimento fica de fora, porque o contrato pode estar vigendo por prazo indeterminado;
    - a suspensão da guarda por locação exige a permissão jurídica e um motivo, e fica no histórico;
    - o cron e o trigger dos eventos (0070) respeitam a suspensão;
    - a política de privacidade foi atualizada no mesmo PR.
- **L12 (C): a saída sem entrada no módulo não tem comparação.**
  - O laudo antigo entra como PDF anexo. A cláusula [X].2 compara com o laudo de entrada «vigente», que nesse
    caso é o PDF.
  - Basta a imobiliária saber disso.
- **L13 (C): o adendo não aceita foto nova** (fora do escopo desde a spec). A prova da correção é a foto do item
  original mais as da contestação.
- **L14 (C): no vídeo da contestação, o servidor aceita e a tela não oferece.** Sem efeito jurídico.

## 6. Política de privacidade

**Precisa mudar?** Em parte. A política (`app/pages/privacidade.vue`) já descreve laudo, abertura, aceite,
decurso, contestação, relatos, quem vê, o vistoriador terceirizado, a remoção da localização e o expurgo de 5
anos. Ficam quatro ajustes, um deles condicionado a código. Pelo `CLAUDE.md`, cada mudança vai no mesmo PR que
a torna verdadeira e atualiza `docs/runbooks/lgpd-site-publico.md`, `docs/runbooks/0037-lgpd-area-do-cliente.md`
e, se mudar o que se coleta, `test/server/privacidade-guardrail.test.ts`.

**P1. Base legal depois do encerramento**, em «Com base em quê», no item «Área do Cliente». Acrescentar ao fim:

> Depois que a locação termina, guardamos o laudo, as respostas, as fotos e o histórico da vistoria para que
> {{ nome }} possa se defender ou exercer os direitos do contrato num eventual processo (art. 7º, VI), pelo
> prazo indicado em «Por quanto tempo guardamos».

No runbook `lgpd-site-publico.md` (tabela Q1, linha «Vistoria na Área do Cliente»): «art. 7º, V; após o
encerramento, art. 7º, VI».

**P2. Prazo e efeito do silêncio**, em «Que dados usamos», no item «Vistoria do imóvel», depois de «...guardamos
a data em que abriu o laudo pela primeira vez»:

> Também guardamos a data e a hora em que o aviso da vistoria foi enviado ao seu e-mail. É dela que contam os
> {{ PRAZO_CIENCIA_DIAS }} dias corridos para você aceitar ou contestar; sem resposta nesse prazo, o laudo é
> considerado aprovado, como prevê o seu contrato.

(`PRAZO_CIENCIA_DIAS` está em `layers/gestao/domain/vistoria-estados.ts`. Importá-lo na página segue a regra
de a política ler a constante, como já faz com `LEAD_RETENCAO_MESES`.)

**P3. Fotos do vistoriador com o imóvel ocupado e cuidado com terceiros**, no mesmo item, depois de «...o laudo
publicado, com as fotos do vistoriador, aparece aqui»:

> Na vistoria de saída, as fotos do vistoriador podem mostrar o imóvel ainda com os seus móveis. Nas fotos que
> você enviar, mostre só o item do imóvel e evite fotografar pessoas, documentos e objetos pessoais.

**P4. O que fica fora do expurgo**, em «Por quanto tempo guardamos», item «Vistorias», ao fim:

> Se {{ nome }} ou você baixar o laudo em PDF ou assiná-lo num serviço de assinatura eletrônica, essa cópia fica
> com quem a guardou e não é apagada por esta rotina.

**P5 (só depois de L11; o PR 172 já publica uma versão desta frase em `privacidade.vue`):** «Se houver processo sobre a locação, a vistoria fica guardada até o fim dele.» Não
publicar antes de existir a suspensão: a frase seria falsa.

**P6 (só se D2 for «gravar IP»):** substituir «não guardamos o endereço de internet (IP) de quem baixa ou envia
arquivos» por frase que diga que o IP é guardado no aceite e na contestação da vistoria, e por quanto tempo.

## 7. Decisões pendentes

| # | Decisão | Quem | Recomendação deste rascunho |
|---|---|---|---|
| D1 | Guarda de 5 ou 10 anos (núcleo probatório) | Advogado(a) e dono do projeto | 5 anos, com suspensão por litígio (L11); rever se o advogado considerar a tese decenal provável |
| D2 | Gravar IP e user-agent no aceite e na contestação | Dono do projeto | Gravar: é a contraprova mais barata da autoria e atende ao Marco Civil, art. 15 |
| D3 | Prazo de 5 dias ou maior | Imobiliária | 5 dias vale com a redação da seção 2; 7 a 10 dias reduz o R1 |
| D4 | Fiador vê o laudo publicado | Dono do projeto e imobiliária | Cláusula 2.3 agora; produto depois |
| D5 | Quais lacunas A entram antes do primeiro cliente | Dono do projeto | L2, L5, L7 e L10, ou retirar das cláusulas as frases que dependem delas |

### Escolhas de redação

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Silêncio como **presunção relativa**, com ressalva de vícios ocultos | «Aceite irrevogável» ou «renúncia a contestar» | Em contrato de adesão, renúncia antecipada é nula (CC, art. 424), e afastar o art. 22 da Lei 8.245 também (art. 45). A presunção relativa sobrevive ao mesmo ataque |
| Prazo **em horas a partir do envio**, convencionado | Contagem do CC, art. 132 | É o que o sistema faz; mudar o contrato custa menos que mudar o código, e o art. 132 admite convenção |
| Início no **envio**, com suspensão na devolução | Início na abertura pelo inquilino | Decisão da spec (o inquilino poderia nunca abrir). A suspensão na devolução fecha o pior caso, mas depende de L2 |
| Frases condicionadas marcadas no próprio texto | Cláusula «ideal» sem aviso | O contrato não pode prometer o que o sistema não prova; a marca diz o que retirar se a lacuna não for fechada |

## Fontes

Legislação (Planalto):
[Lei 8.245/1991](https://www.planalto.gov.br/ccivil_03/leis/l8245.htm) ·
[Código Civil](https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm) ·
[CPC](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13105.htm) ·
[MP 2.200-2/2001](https://www.planalto.gov.br/ccivil_03/mpv/antigas_2001/2200-2.htm) ·
[Lei 14.063/2020](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l14063.htm) ·
[Marco Civil](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm) ·
[LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) ·
[CDC](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm)

Jurisprudência e comentário (secundárias; conferir o acórdão antes de citar em peça):

- Prescrição decenal na responsabilidade contratual, STJ, EREsp 1.281.594/SP:
  [Migalhas](https://www.migalhas.com.br/quentes/302390/stj-fixa-dez-anos-para-prescricao-de-reparacao-civil-contratual),
  [AASP](https://www.aasp.org.br/?p=40478),
  [Machado Meyer](https://www.machadomeyer.com.br/pt/inteligencia-juridica/publicacoes-ij/inteligencia-juridica-contencioso/stj-prestigia-seguranca-juridica-e-pacifica-prazo-prescricional-de-10-anos-na-responsabilidade-civil-contratual)
- Locação e disputas no STJ:
  [STJ, notícia de 2018](https://www.stj.jus.br/sites/portalp/Paginas/Comunicacao/Noticias-antigas/2018/2018-05-13_06-53_Alugueis-disputas-judiciais-e-a-interpretacao-do-STJ.aspx)
- Vistoria sem o inquilino:
  [Conjur, 26/01/2026](https://www.conjur.com.br/2026-jan-26/vistoria-sem-presenca-do-inquilino-nao-basta-para-comprovar-dano/),
  [Migalhas](https://www.migalhas.com.br/quentes/369366/por-vistoria-sem-locatarios-dona-de-imovel-nao-sera-indenizada),
  [TJPR](https://www.legjur.com/jurisprudencia/eme/474.6168.4419.3587)
- CDC na locação e na administração:
  [Conjur, 2013](https://www.conjur.com.br/2013-mai-22/cdc-aplica-contratos-administracao-imobiliaria-decide-stj//?print=1),
  [Migalhas](https://www.migalhas.com.br/depeso/447457/aplicabilidade-do-cdc-em-contratos-de-locacao)
- Notificação por e-mail e prova de entrega:
  [Migalhas](https://www.migalhas.com.br/depeso/469242/mora-por-e-mail-no-stj-dispensa-se-a-leitura-nao-a-prova-do-envio),
  [Migalhas](https://www.migalhas.com.br/quentes/385372/stj-invalida-notificacao-por-e-mail-para-fins-de-comprovacao-da-mora),
  [Migalhas](https://www.migalhas.com.br/quentes/427699/devedor-pode-ser-notificado-via-e-mail-em-busca-e-apreensao-stj-julga)
- Prova digital, autenticidade e cadeia de custódia:
  [Conjur, 17/07/2026](https://www.conjur.com.br/2026-jul-17/validade-da-prova-digital-autenticidade-integridade-e-cadeia-de-custodia-na-jurisprudencia-do-stj//?print=1)

**Não encontrado na pesquisa** (deixar o advogado confirmar):

- acórdão que julgue cláusula de prazo contratual para impugnar o laudo de vistoria com silêncio valendo como
  aceite;
- acórdão do STJ que aplique o art. 205 especificamente a danos no imóvel locado.
