# Vistorias: app do vistoriador, revisão no gestão e ciência do inquilino

Data: 2026-12-02 · Status: **design, aguardando aprovação final**

Continuação de `2026-11-16-gestao-locacao-design.md` e `2026-11-25-area-do-cliente-gestao-design.md`.
Referência visual: print de um laudo de outro sistema, enviado pelo usuário em 02/12 (fora do repositório),
e a lista de ambientes desse mesmo sistema.

## Motivo

A imobiliária piloto não tem ferramenta de vistoria. A alternativa dela é **contratar um sistema só para isso**; pediu
que o imob-ai fizesse. O sucesso é medido assim: **a imobiliária piloto faz uma vistoria de entrada real de ponta a
ponta sem papel e sem WhatsApp** — vistoriador no imóvel, laudo publicado, ciência do inquilino, PDF pronto
para assinar fora — e, no fim da locação, uma vistoria de saída comparada com a de entrada.

Hoje a vistoria é a etapa 6 da locação (`locacao-requisitos.ts`) e vive no jsonb de `gestao_locacoes` como
`{ data, responsavel, fotos, observacao }`. `fotos` guarda **só nomes de arquivo**, inclusive no backend:
nenhuma foto de vistoria é gravada. Não há laudo por cômodo, não há vistoriador, não há ciência do inquilino.

Fluxo combinado com a imobiliária piloto (decisão dela, não nossa):

1. A vistoria é publicada direto pelo vistoriador **ou** passa pela revisão da imobiliária antes de chegar ao
   inquilino.
2. Publicada, fica bloqueada para edição.
3. O inquilino tem **5 dias** para aceitar ou contestar, com observações e fotos. Sem resposta, fica
   registrada como aprovada.
4. Contestação se resolve com um **adendo** ou com uma **nova vistoria vinculada** à original.
5. Acessos: recepção, jurídico/financeiro, dono, vistoriador e inquilino.
6. Assinatura digital fica fora do sistema (gov.br ou ZapSign).

## Escopo

### App do vistoriador (dentro do `/gestao`, instalável)

1. **Perfil novo "vistoriador"** no `/gestao`, com convite e o mesmo login (senha + código por e-mail).
   Vê **só as vistorias atribuídas a ele**: endereço, tipo e código da locação. Nada de valores, documentos ou
   dados pessoais das partes.
2. **`/gestao` instalável como PWA**, com tela cheia. Para o perfil vistoriador o app abre direto em
   "Minhas vistorias", sem o resto do menu.
3. **Laudo por ambiente e item**, como no print: "1 - SALA", "1.1 Porta" com material, pintura, cor, estado e
   observações; fotos e vídeos por item, com data e hora da captura.
4. **Lista padrão de ambientes**, igual à de referência, com itens típicos por ambiente (abaixo). O
   vistoriador pode repetir ambiente (Dormitório 3), criar ambiente com nome livre, e apagar ou acrescentar
   itens.
5. **Medidores** como ambiente especial: água, energia e gás, cada um com leitura numérica e foto do relógio.
6. **Fila no aparelho**: abre a vistoria com sinal; no imóvel preenche tudo sem sinal; textos, fotos e vídeos
   ficam no celular e sobem sozinhos quando o sinal volta, com contador visível do que falta subir.
7. No fim: **"Enviar para revisão"** ou **"Publicar"** (este só para quem tem a permissão de publicar sem
   revisão).

### Lado da imobiliária (`/gestao`)

8. Item de menu **"Vistorias"**: fila por estado (rascunho, em revisão, aguardando inquilino, contestada,
   aprovada) e registros de problema não vistos.
9. **Criar** vistoria de entrada ou de saída a partir da locação e **atribuir** a um vistoriador (ou a si
   mesmo).
10. **Revisar**: corrigir o laudo, **devolver** ao vistoriador com motivo, ou **publicar**.
11. Ver se o inquilino **abriu** o laudo e quando o prazo vence.
12. **Responder contestação** com adendo ou com nova vistoria vinculada.
13. **Vistoria de saída comparada**: nasce como cópia dos ambientes e itens da entrada; a tela mostra entrada e
    saída lado a lado por item, com as fotos das duas.
14. **Laudo em PDF** no formato do print, para assinar fora.
15. A etapa 6 da locação passa a mostrar a vistoria do módulo e linkar para ela.

### Lado do cliente (`/area-cliente`)

16. Página **Vistorias**: laudo publicado, adendos, situação e prazo; **Baixar PDF**.
17. **Aceitar** a vistoria, ou **contestar item a item** com texto e fotos, e enviar a contestação.
18. **Registrar problema** depois (goteira, vazamento): texto e fotos, ligados à locação.
19. E-mail "vistoria publicada, prazo até dd/mm" ao inquilino.

## Fora do escopo, por decisão

| Item | Por quê |
|---|---|
| Assinatura digital | Decisão da imobiliária piloto: gov.br ou ZapSign, fora do sistema. O imob-ai entrega o PDF |
| Chamado de manutenção (estados, responsável, aviso ao proprietário) | Decisão do usuário: por ora o problema relatado é **registro**. O chamado completo é o fluxo de Solicitações, que a spec de 25/11 já deixou para o projeto do chat |
| Cálculo do valor de reparos e abatimento da caução | A comparação mostra a diferença; quanto custa é negociação da imobiliária |
| Lista de ambientes e itens editável por imobiliária | Uma lista padrão serve à imobiliária piloto; a edição vira tela de configuração depois, sem mudar o modelo (o laudo guarda o que foi usado) |
| App nativo (loja) | Decisão do usuário: PWA do `/gestao`. Um app nativo seria um segundo sistema para manter |
| Criar vistoria nova sem sinal | Só a fila do que já foi aberto com sinal. Criar offline exige resolver conflito entre aparelhos |
| Vistoria de imóvel sem locação (captação, imóvel vago) | Não foi pedido. O modelo admite depois (`locacao_id` é a âncora hoje) |
| Transcodificar vídeo no servidor | Custo de infraestrutura. O vídeo sobe como o aparelho gravou, com limite de duração e tamanho |
| GPS nas fotos | Não foi pedido, a `Permissions-Policy` bloqueia geolocalização, e localização é dado pessoal do vistoriador |
| Avisos por WhatsApp | Projeto do chat, como na spec de 25/11. Aqui só e-mail |
| Proprietário e fiador contestarem | Contestação é do inquilino, que recebe as chaves |

## Abordagens consideradas

| Abordagem | Custo | Situação |
|---|---|---|
| 1. Estender `Vistoria` no jsonb de `gestao_locacoes` | Nenhuma tabela nova | **Descartada.** A `versao` da locação faria cada sincronização do vistoriador colidir com quem edita a locação no escritório (409 em série). E o vistoriador teria de tocar a linha que guarda valores e dados pessoais das partes |
| **2. Tabela própria com o laudo em jsonb, mídias, eventos e ocorrências em tabelas à parte** | Quatro tabelas novas e um bucket | **Escolhida pelo usuário.** O vistoriador só toca o que é dele; a mídia sobe uma a uma, idempotente pelo id gerado no aparelho; os eventos são a prova; a saída é cópia do jsonb da entrada |
| 3. Tudo normalizado (linha por ambiente e por item) | O dobro de tabelas; sincronização item a item | Descartada. Ninguém consulta "todas as portas de metal"; o laudo é lido e gravado inteiro |

**Backend real, não mock.** A imobiliária piloto vai usar de verdade, e um mock não guarda foto nenhuma. Mesmo motivo da
spec de 25/11. Tudo atrás de flag.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Vistoriador é **perfil do `/gestao`** (`gestao_members.perfil = 'vistoriador'`), com convite e login do painel | Link por vistoria, sem conta | Decisão do usuário. O laudo é prova em disputa de caução: a auditoria precisa dizer **quem** fez cada foto, e um link vazado deixaria outra pessoa mexer no laudo |
| App do vistoriador é o **`/gestao` como PWA**, abrindo em "Minhas vistorias" para esse perfil | App separado; app nativo | Decisão do usuário. Um sistema só |
| **Fila no aparelho**: vistoria aberta com sinal fica utilizável sem sinal; textos e mídias sobem quando a rede volta | Só online; totalmente offline | Decisão do usuário. Imóvel fechado e subsolo não têm sinal; totalmente offline exige resolver conflito |
| Laudo em `gestao_vistorias.laudo jsonb`, validado por Zod no mapper, com `versao` (concorrência otimista) | Linha por item | Ver abordagens. Mesmo padrão de `gestao_vendas`/`gestao_locacoes` |
| Mídia em tabela própria, **uma linha por arquivo**, com `id` uuid gerado **no aparelho** | Lista de mídias dentro do jsonb | Reenvio da fila não duplica (upsert pelo id) e a foto não depende de regravar o laudo inteiro |
| Bucket privado novo **`gestao-vistorias`**, fotos JPEG/WEBP e vídeo MP4/QuickTime; download só por URL assinada curta emitida pelo servidor | Reusar `gestao-docs` (0061) | `gestao-docs` recusa vídeo e tem 15 MB; abrir vídeo nele afrouxaria o bucket dos documentos pessoais |
| Foto **reduzida no aparelho** (lado maior ~1920 px, JPEG) antes de entrar na fila, o que também **remove o EXIF** | Subir o original | Original de celular tem 3 a 8 MB: cem fotos travam a fila em 4G. O EXIF leva localização e modelo do aparelho, que ninguém pediu |
| Data e hora da foto: **`capturada_em`** (aparelho, lida antes de reduzir) e **`recebida_em`** (servidor). O laudo mostra `capturada_em`, como o print | Só a hora do upload | Com a fila, a foto pode subir horas depois; o laudo precisa da hora da vistoria. A do servidor fica como contraprova, porque o relógio do aparelho é ajustável |
| **SHA-256** de cada arquivo gravado na linha da mídia e listado no PDF | Sem hash | Prova de que a foto no PDF assinado é a mesma guardada, sem custo relevante |
| Vídeo de **até 60 s** por arquivo, limite de tamanho do bucket conforme o plano do Supabase (ver riscos) | Sem limite | Vídeo longo de celular passa de 100 MB e trava a fila |
| **Laudo publicado é imutável**: o servidor recusa escrita em vistoria publicada e nas mídias dela | Edição com histórico | Decisão da imobiliária piloto. Correção vira adendo ou nova vistoria |
| Eventos (`publicada`, `aberta_pelo_inquilino`, `aceita`, `contestada`, `adendo_publicado`, `aprovada_por_decurso`, `devolvida`...) em tabela **append-only** | Estado só na linha da vistoria | É a prova de quem fez o quê e quando. A linha guarda o estado atual para filtrar; o evento guarda a história |
| Prazo: **5 dias corridos a partir do envio do e-mail de publicação** | A partir do primeiro acesso do inquilino; dias úteis | Decisão do usuário. O `/gestao` mostra se o inquilino abriu, para a imobiliária agir se não abriu |
| "Aprovada por decurso de prazo" é **derivada na leitura** (prazo vencido sem resposta) e **materializada** como evento pelo cron diário já existente | Depender só do cron | O cron da Vercel no plano atual é diário; a leitura nunca mostra "aguardando" com prazo vencido, e o evento fica registrado para o PDF e a auditoria |
| Publicar exige o inquilino com **conta da Área do Cliente ativada** (vínculo existe **e** o convite foi aceito, senha definida). Sem isso a tela avisa e oferece liberar ou reenviar o convite | Bastar o vínculo; publicar e mandar o PDF por e-mail | Decisão do usuário. Laudo feito sem a participação do inquilino tem força de prova fraca (ver Base legal); o prazo não pode vencer para quem não consegue entrar |
| O prazo **só começa quando o e-mail de publicação é aceito pelo provedor de envio**. Falha no envio: a vistoria fica publicada e travada, mas "sem prazo" e com erro visível no `/gestao`, que reenvia; `prazo_ate` é gravado no envio bem-sucedido | Prazo a partir do clique em publicar | Minha decisão, decorrente da anterior: "5 dias do e-mail" pressupõe que o e-mail saiu |
| Contestação **por item**, com texto e fotos; um envio só reúne todos os itens contestados | Texto livre único | A imobiliária sabe exatamente o que rever no adendo |
| **Adendo corrige o laudo**: é uma correção estruturada por item (estado, material, pintura, cor, observação, fotos) gravada **à parte**, nunca sobre o laudo original, que continua travado e intacto. O "laudo vigente" = original + adendos publicados, aplicados em ordem; o PDF e a comparação da saída usam o vigente e marcam cada campo que veio de adendo ("2.3 Parede: estado regular — adendo 1, 04/12"). **Nova vistoria vinculada** = vistoria completa com `origem_id`. Ambos passam pelo **mesmo ciclo** de publicação e 5 dias | Adendo como nota ao lado do laudo; adendo regravando o original | Decisão do usuário. O laudo é documento das duas partes: o que vale na saída é o estado reconhecido pelos dois, e o original preservado mostra o que foi corrigido e por quê. Por isso o adendo também exige ciência |
| Problema relatado pelo inquilino (goteira) é **registro**: texto e fotos, a imobiliária marca "visto"; aparece como referência na vistoria de saída | Chamado de manutenção | Decisão do usuário |
| Vistoria de saída **entra nesta entrega**, nascendo como cópia do **laudo vigente** da entrada (original + adendos publicados), com comparação lado a lado | Saída como vistoria solta | Decisão do usuário. É na saída que a vistoria vale dinheiro; caro de encaixar depois |
| Etapa 6 da locação conclui com a vistoria de entrada **publicada** (não aceita) | Exigir o aceite | Esperar 5 dias travaria o contrato; a ciência corre em paralelo |
| **Encerrar** a locação exige a vistoria de saída **publicada** (hoje `encerrar` exige `vistoriaSaida`) | Exigir aceita ou aprovada por decurso | Minha decisão. O portal continua aberto 90 dias após o encerramento (`PORTAL_ACESSO_DIAS_APOS_FIM`), folga de sobra para os 5 dias e para uma contestação; travar o encerramento prenderia cobrança e repasse finais |
| **Um escritor só**: em `rascunho`/`devolvida` só o vistoriador atribuído grava o laudo e as fotos; de `em_revisao` em diante ninguém grava (a imobiliária publica ou devolve). Reatribuir é permitido e o aparelho antigo perde o direito de gravar o laudo | Mesclar por item no servidor; imobiliária editando na revisão (a primeira versão desta spec) | Enviado, o laudo é o que foi constatado no imóvel: mudar depois só deixando rastro, por devolução, adendo ou nova vistoria (decisão de 03/12) |
| **Mídia nunca se perde por conflito**: o upload é por id e aceito enquanto a vistoria não estiver publicada, de qualquer aparelho do vistoriador atribuído no momento do envio. Se o laudo voltar com 409 (mesmo vistoriador em dois aparelhos, ou a vistoria mudou de estado), o app guarda a cópia local, mostra a diferença e o vistoriador escolhe "manter a minha" (sobrescreve, se ele ainda for o escritor) ou "usar a do servidor". Recusa por perda de direito (reatribuída, publicada) deixa a cópia local para exportar, nunca apaga | Descartar o trabalho do aparelho | Minha decisão. Perder as fotos de uma vistoria inteira é o pior erro possível |
| Saída de locação **sem entrada no módulo** (anterior a ele, ou entrada em papel): nasce da lista padrão, sem comparação, com campo para anexar o laudo antigo em PDF como referência (`gestao_documentos`, categoria `vistoria`) | Bloquear a saída | Minha decisão. As locações já vigentes vão encerrar antes de ter entrada no módulo |
| PDF por **página de impressão** do laudo (`window.print`, CSS de impressão), no gestão e no portal | Gerar PDF no servidor | Cem fotos estouram o tempo da função da Vercel. A página de impressão não tem dependência nova |
| Permissões novas na matriz: **`vistorias`** (criar, atribuir, revisar, publicar, responder contestação, marcar problema visto) e **`publicarVistoria`** (vistoriador publica sem revisão). Padrão: `vistorias` sim para Recepção, Jurídico/financeiro e Dono, não para Corretor e Vistoriador; `publicarVistoria` **não** para Vistoriador (a imobiliária liga para quem confia) | Uma permissão só | Os dois caminhos do fluxo 1 da imobiliária piloto viram configuração, não código |
| Vistoriador preenche **só as vistorias atribuídas a ele**, em rascunho ou devolvidas. Esse recorte é do perfil, não de uma `PermChave` | Chave `proprio` na matriz | O vistoriador não tem outra coisa no painel; uma chave a mais na matriz só criaria combinações sem sentido (corretor vistoriando) |
| Proprietário vê laudo publicado, adendos e situação; **não** vê contestação nem problemas relatados. Fiador não vê vistoria | Proprietário vê tudo | Contestação e problema relatado trazem foto de dentro de casa habitada; a imobiliária repassa o necessário |
| Flag nova **`vistorias`** em `tenant_features` (migration da constraint, padrão da 0056) | Reusar `gestao` | A imobiliária piloto já tem `gestao` ligada: reusar mostraria o módulo pela metade em produção. Develop e produção dividem o banco |
| Guarda de mídias, eventos e problemas relatados: **`PORTAL_RETENCAO_ANOS` (5) após o fim do contrato**, pelo expurgo da Área do Cliente | Prazo próprio | Mesmo fundamento (prova contratual) e a política já lê essa constante |

## Modelo

### Estados da vistoria

```
rascunho ──enviar──▶ em_revisao ──publicar──▶ publicada ──aceitar──────────▶ aceita
   ▲   │                │                        │      ──decurso (5 dias)──▶ aprovada_por_decurso
   │   └──publicar*─────┼───────────────────────▶│      ──contestar────────▶ contestada
   └──devolver──────────┘                                                     │
                                                    adendo ou nova vistoria ◀─┘
* só com `publicarVistoria`
```

`contestada` sai dela quando o adendo ou a nova vistoria vinculada é publicado: a original vai para
`substituida` (nova vistoria) ou continua `contestada` com o adendo pendurado, e a ciência passa a valer sobre
o adendo. A forma exata desses dois finais fica para o construtor, desde que a tela diga sempre "o que vale
hoje" e o histórico mostre o caminho.

### Tabelas (nomes e colunas finais ficam com o construtor)

- `gestao_vistorias`: `tenant_id`, `id`, `locacao_id`, `tipo` (`entrada` | `saida`), `estado`,
  `vistoriador_member_id`, `origem_id` (nova vistoria vinculada), `entrada_id` (saída → entrada),
  `publicada_em`, `prazo_ate`, `laudo jsonb`, `versao`, `created_by`, timestamps.
- `gestao_vistoria_midias`: `id` (uuid do aparelho), `tenant_id`, `vistoria_id`, `alvo` (item do laudo,
  adendo, item contestado ou problema relatado), `tipo` (`foto` | `video`), `storage_path`, `mime`, `tamanho`,
  `sha256`, `capturada_em`, `recebida_em`, `enviado_por` (membro ou portal_user).
- `gestao_vistoria_eventos`: append-only, `tipo`, quem (membro ou portal_user), quando, `dados jsonb`
  (itens contestados, motivo da devolução, texto do adendo).
- `gestao_vistoria_ocorrencias`: problema relatado pelo inquilino: `locacao_id`, texto, `visto_por`,
  `visto_em`, quem e quando.

Todas com RLS ligada **sem policy** e `revoke all ... from anon, authenticated` (padrão 0059 e guardrail
`gestao-migration-guardrail.test.ts`); acesso só por `serviceSupabase()` com `tenant_id` no where.

### Laudo (jsonb)

```
ambientes: [{ id, nome, ordem, itens: [{ id, nome, ordem,
  material?, pintura?, cor?, estado?, leitura? (medidores), observacao }] }]
```

Numeração "1 - SALA" / "1.1 Porta" derivada da ordem, nunca guardada. `id` de ambiente e item é estável
(gerado no aparelho), porque mídia, contestação e comparação de saída apontam para ele.

### Lista padrão (minha proposta; a imobiliária piloto ajusta)

| Ambiente | Itens |
|---|---|
| Sala | Porta, Piso, Parede, Teto, Luminária(s), Interruptores / Tomadas, Janela(s) |
| Cozinha | Porta, Piso, Parede, Teto, Luminária(s), Interruptores / Tomadas, Janela(s), Pia / Bancada, Torneira, Armários |
| Banheiro | Porta, Piso, Parede / Revestimento, Teto, Luminária(s), Interruptores / Tomadas, Janela / Basculante, Vaso sanitário, Lavatório, Box, Chuveiro, Torneiras / Registros |
| Corredor | Piso, Parede, Teto, Luminária(s), Interruptores / Tomadas |
| Dormitório 1, Dormitório 2 | Porta, Piso, Parede, Teto, Luminária(s), Interruptores / Tomadas, Janela(s), Armário embutido |
| Área de serviço / Quintal | Piso, Muro / Parede, Tanque, Torneira, Luminária(s), Interruptores / Tomadas, Portão |
| Frente do imóvel | Portão, Muro, Fachada, Calçada, Campainha / Interfone, Caixa de correio, Chaves entregues (quantidade) |
| Medidores | Água, Energia, Gás (leitura numérica + foto) |

Campos de escolha: **material** (alvenaria, madeira, metal, alumínio, vidro, cerâmica, porcelanato, laminado,
cimento, gesso, laje, PVC, plástico, granito, mármore, outro), **pintura** (nova, conservada, desgastada, sem
pintura), **estado** (novo, bom, regular, ruim, não funciona). **Cor** e **observação** livres. Cada item da
lista diz quais campos usa (luminária não tem material nem pintura). Fonte única em
`layers/gestao/domain/`, rótulos com acento, valores sem acento.

## Fluxos

### Criar e atribuir

Na locação (etapa 6 ou acompanhamento) ou em Vistorias: "Nova vistoria" → tipo (entrada; saída só com
contrato, como `salvarVistoria` já exige) → vistoriador. A de entrada nasce com a lista padrão; a de saída,
com cópia do laudo de entrada (estado e observação em branco, referência da entrada visível ao lado).

### Em campo (vistoriador)

1. Com sinal, abre "Minhas vistorias": a vistoria baixa para o aparelho (laudo e miniaturas da entrada,
   no caso de saída).
2. Monta ambientes e itens, preenche campos, tira fotos e vídeos pela câmera do item
   (`<input type="file" capture>`: a `Permissions-Policy` atual bloqueia `getUserMedia`, e o input não
   depende dela).
3. Tudo grava primeiro no aparelho. A fila sobe mídias uma a uma e o laudo por inteiro com `versao`; o
   contador mostra o que falta. Sem sinal, nada se perde enquanto o app não for desinstalado nem os dados
   do navegador apagados — o app avisa isso ao lado do contador.
4. "Enviar para revisão" ou "Publicar" só habilitam com a fila **vazia**: o servidor nunca publica laudo com
   foto ainda no celular.

### Revisão e publicação (imobiliária)

Revisar é ler: enviado, o laudo não é mais editado por ninguém, nem pelo vistoriador nem pela imobiliária,
e não recebe foto nova. O que precisa mudar volta pelo "Devolver", que entrega ao vistoriador com motivo
(evento); depois de publicado, só por adendo ou nova vistoria vinculada (decisão de 03/12, que substitui a
revisão editável). "Publicar" confere a
conta do inquilino ativada, trava o laudo, grava `publicada_em` e envia o e-mail; `prazo_ate` só é gravado
quando o envio dá certo.

### Ciência do inquilino

Portal → Vistorias → laudo. Primeira abertura grava evento `aberta_pelo_inquilino` (o `/gestao` mostra).
"Aceitar" grava evento e estado. "Contestar este item" acumula itens com texto e fotos; "Enviar contestação"
grava tudo num evento e avisa a imobiliária por e-mail. Prazo vencido sem resposta: `aprovada_por_decurso`.
Contestação e aceite só antes do prazo.

### Contestação

No `/gestao`, a vistoria contestada mostra os itens apontados com as fotos do inquilino ao lado das do
laudo. "Adendo" (corrige os campos dos itens contestados, com fotos e justificativa) ou "Nova vistoria
vinculada" (volta ao fluxo de campo). Publicados, reabrem o ciclo de 5 dias. O portal mostra o laudo vigente
com cada correção marcada e o original acessível.

### Saída

Comparação por item: estado e observação da entrada × da saída, fotos das duas, itens novos ou removidos
destacados, problemas relatados durante a locação listados como referência. Mesmo ciclo de publicação e
ciência.

### Problema relatado

Portal → Vistorias → "Registrar problema": texto e até N fotos. No `/gestao`, fila "Problemas não vistos" e
selo na locação; "Marcar como visto". E-mail à imobiliária.

## PWA e offline

O PWA de 09/09 (`2026-09-09-pwa-painel-design.md`) cobre **só o host do painel** (`painel.<domínio>`), que
serve o `/admin`; o `/gestao` mora no domínio público e hoje **não registra service worker**
(`app/plugins/pwa.client.ts` sai se o host não é de painel). E aquela spec descobriu, medindo, que **o app
não abre sem rede**: `ssr: false` faz o shell ser renderizado a cada requisição e não há HTML para o
service worker servir.

Para a fila funcionar, este projeto precisa:

- registrar o service worker no domínio público **com escopo `/gestao/`**, para que o site do cliente
  continue sem service worker (o risco que a spec de 09/09 quis evitar);
- servir o manifest com `start_url` e `scope` em `/gestao/` nas páginas do `/gestao`;
- ter um **shell do `/gestao` que abra sem rede** (pré-renderizado e no precache), ao menos para as rotas do
  vistoriador;
- guardar a vistoria aberta e a fila no navegador (IndexedDB), nunca no cache do service worker, e manter
  respostas de `/api/` fora do cache (denylist atual).

Como fazer o shell abrir offline sem perder o `<link rel="manifest">` por host é o principal risco técnico.
O construtor deve provar isso primeiro (spike), antes do resto da fase de campo.

## Base legal (pesquisa de 02/12, não é parecer jurídico)

O que a lei diz e o que isso pede do sistema. **O jurídico da imobiliária piloto confere antes de publicar.**

- **A lei não obriga a vistoria.** A Lei 8.245/91 obriga o locador a entregar "descrição minuciosa do estado
  do imóvel" **se o locatário pedir** (art. 22, V) e obriga o locatário a devolver o imóvel no estado em que
  recebeu, salvo o desgaste normal (art. 23, III). O laudo é a prova dessas duas coisas.
- **A lei não fixa prazo para contestar, nem diz que o silêncio vale como aceite.** Nos casos julgados, o
  prazo que conta é o **do contrato**. Portanto, os 5 dias e a "aprovação por decurso" só valem se o
  **contrato de locação da imobiliária piloto** os prever. O sistema aplica a regra; quem a cria é o contrato.
- **Laudo sem participação do inquilino é prova fraca.** Há decisões recentes negando indenização com base
  em vistoria feita sem o locatário. Isso sustenta duas decisões desta spec: publicar só com a conta ativada
  e registrar abertura, aceite e contestação como eventos.
- **Aceite pela plataforma é assinatura eletrônica simples.** Fora da ICP-Brasil, ela vale entre
  particulares quando as partes concordam com o meio e é possível comprovar a autoria e a integridade
  (MP 2.200-2/2001, art. 10, § 2º). O desenho já dá a prova técnica: login do inquilino, eventos append-only
  com data e hora e o SHA-256 de cada mídia. A concordância com o meio vem de uma **cláusula no contrato**.

**Pendente com a imobiliária piloto, fora do código:** o contrato de locação precisa de cláusula que (a) aceite a
Área do Cliente como meio de ciência e aceite do laudo, (b) fixe os 5 dias corridos a partir do e-mail e
(c) diga que o silêncio no prazo vale como aceite. Sem essa cláusula, a tela continua funcionando, mas
"aprovada por decurso" perde força numa disputa. O PDF continua indo para gov.br ou ZapSign, que dão a
assinatura mais forte.

Fontes: [Lei 8.245/91 (Planalto)](https://planalto.gov.br/ccivil_03/LEIS/L8245.htm),
[Lei 14.063/2020 (Planalto)](https://planalto.gov.br/ccivil_03/_ato2019-2022/2020/Lei/L14063.htm),
[Conjur, 26/01/2026: vistoria sem a presença do inquilino não basta para comprovar dano](https://www.conjur.com.br/2026-jan-26/vistoria-sem-presenca-do-inquilino-nao-basta-para-comprovar-dano/),
[Migalhas: vistoria feita sem os locatários](https://www.migalhas.com.br/quentes/369366/por-vistoria-sem-locatarios-dona-de-imovel-nao-sera-indenizada),
[TJPR, laudo assinado pela locatária é válido](https://www.legjur.com/jurisprudencia/eme/474.6168.4419.3587).

## Permissões e o que cada papel vê

| Quem | Vê | Faz |
|---|---|---|
| Recepção, Jurídico/financeiro, Dono (padrão) | Todas as vistorias, contestações e problemas | Tudo de `vistorias`; publicar |
| Corretor (padrão) | Nada do módulo | — |
| Vistoriador | Só as atribuídas a ele: endereço, tipo, código; o laudo e, na saída, o laudo de entrada | Preencher rascunho ou devolvida; enviar para revisão; publicar se tiver `publicarVistoria` |
| Inquilino | Laudos publicados, adendos, situação, prazo, PDF, os próprios problemas relatados | Aceitar, contestar, relatar problema |
| Proprietário | Laudos publicados, adendos, situação, PDF | — |
| Fiador | Nada do módulo | — |

O recorte do portal é no mapper do servidor, com teste de guardrail (invariante nº 3).

## Privacidade (LGPD)

Muda **no mesmo PR** em que o inquilino passa a enviar foto, conforme o CLAUDE.md:

- `app/pages/privacidade.vue`: o inquilino envia **fotos e textos** (contestação e problema relatado) de
  dentro do imóvel; registro de **abertura e aceite** do laudo; quem vê (imobiliária; proprietário só o laudo);
  prazo de guarda (`PORTAL_RETENCAO_ANOS` após o fim do contrato); vistoriador pode ser terceiro contratado
  pela imobiliária.
- `docs/runbooks/lgpd-site-publico.md` e `docs/runbooks/0037-lgpd-area-do-cliente.md`: base legal (execução
  de contrato) e a tabela.
- `test/server/privacidade-guardrail.test.ts` atualizado junto com a política, nunca sozinho.
- Fila no aparelho guarda fotos no navegador do vistoriador até subirem; a política do painel não promete
  nada sobre isso, mas o app avisa e limpa a fila depois do envio.

## Segurança

- `tenant_id` de `useTenantContext`/sessão do gestão; vistoriador de `requireGestaoMember`, recortado a
  `vistoriador_member_id = ele`; inquilino e proprietário pelo vínculo do portal (`gestao_portal_vinculos`).
  Nunca do corpo.
- Caminho do objeto no bucket sempre definido pelo servidor (`createSignedUploadUrl`), com tenant e
  vistoria; o servidor confere tipo e primeiros bytes na confirmação, como na 0061.
- Escrita em vistoria publicada recusada no servidor; considerar também trigger no banco.
- Guardrail: vistoriador nunca recebe valores, documentos nem dados pessoais das partes; proprietário nunca
  recebe contestação nem problema relatado; fiador nada.
- Rodar o agente `tenant-security-reviewer` antes de cada commit em `server/` ou `supabase/migrations`.

## Riscos

- **Abrir offline** (ver PWA). Se o spike mostrar que não dá sem perder o manifest por host, a alternativa é
  o vistoriador usar o PWA no host do painel (`painel.<domínio>/gestao`), o que exige liberar `/gestao`
  em `adminHostAction`. Decisão do construtor com o usuário, depois do spike.
- **Limite de arquivo do Supabase**: conferir o limite global do plano antes de fixar o do bucket; o upload
  padrão por URL assinada não retoma, então vídeo grande em 4G pode precisar de upload retomável (TUS).
- **Vídeo HEVC do iPhone** pode não tocar em todo navegador desktop. Sem transcodificação nesta entrega;
  medir com aparelho real.
- **Vistoria antiga** no jsonb da locação (`vistoriaEntrada`/`vistoriaSaida`, só nomes de foto): conferir no
  banco quantas existem; mostrar como "registro anterior ao módulo", só leitura, e aceitar como etapa 6
  concluída para não travar locação em andamento.

## O que fica para o construtor

- Nomes finais de tabelas, colunas, índices e a migration (padrão da casa; flag `vistorias` na constraint).
- Forma exata dos estados finais depois de adendo e de nova vistoria vinculada.
- Como o perfil `vistoriador` entra em `PERFIS`, `ORDEM_PERFIS`, convite, `menuVisivel` e no check de
  `gestao_members`.
- Limite de fotos por item e por problema relatado.
- Textos de e-mails e telas, no tom do gestão e da Área do Cliente.
- Divisão em fases do plano. Sugestão: (1) modelo, migration, domínio puro e testes; (2) gestão: perfil,
  permissões, lista, criar, revisar, publicar, impressão; (3) spike do offline e app de campo com fila;
  (4) portal: laudo, aceite, contestação, prazo, e-mail, decurso, política de privacidade; (5) adendo,
  nova vistoria vinculada e saída comparada; (6) problema relatado.

## Dependência

A tela do portal parte da branch `feat/area-do-cliente-gestao` (vínculos 0065, layout novo, retenção), ainda
sem merge na `main`. O plano começa depois desse merge, ou em branch criada a partir dela.
