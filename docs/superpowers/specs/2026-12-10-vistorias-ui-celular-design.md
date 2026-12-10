# Vistorias no celular: a próxima ação à vista, cada foto junto do seu item

**Data:** 2026-12-10
**Proposta aprovada:** canvas «Vistorias no celular: proposta v3.2» (mockups antes/depois de lista, revisão,
campo e contestada, celular e desktop). Os textos de publicação, e-mail, adendo e substituição foram revisados
pelo jurídico em três rodadas e entram como estão aqui.

## Motivo

Três queixas de quem usa o `/gestao` no celular, como app instalado:

1. **«Difícil de identificar os botões de iniciar».** No tema escuro `--brand` é `#f4f4f5`: o link «Abrir no
   campo» tem a mesma cor do texto e mora dentro de uma célula de tabela. Recepção, jurídico e dono também vão a
   campo quando a vistoria é deles (`podeEditar`, PR 169), e para eles o caminho era ainda menos visível.
2. **«A revisão fica confusa, as fotos ficam em outro lugar».** A revisão de uma saída mede ~19.500 px no
   celular. As mídias ficam numa lista no fim, sem miniatura, e abrir uma faz `window.open` (sai do app). O
   `.mov` do iPhone é baixado no Chrome do Mac em vez de tocar.
3. **No campo, a câmera fica longe do item.** «Tirar foto» fica no topo, com um select de 67 itens; a foto
   tirada não aparece no item, só a contagem.

## Escopo

Só apresentação, em cinco frentes, cada uma utilizável sozinha:

1. **Visualizador de mídia** compartilhado: foto e vídeo dentro do app, setas, Esc, «Clarear», e a mesma peça
   na Área do Cliente (`app/pages/area-cliente/vistorias/[vistoriaId]/index.vue`, que hoje usa
   `<a target=_blank>`).
2. **Lista** (`vistorias/index.vue`): blocos por próxima ação, um amarelo por tela, filtro recolhido.
3. **Revisão** (`vistorias/[id]/index.vue` nos estados `em_revisao` e `publicada`): miniaturas em cada item,
   «Ver fotos do ambiente», filtros de exceção, barra fixa com Publicar/Devolver em folha, desfechos do e-mail.
4. **Campo** (`vistorias/[id]/campo.vue` + `GestaoLaudoEditor` + `GestaoCapturaMidia`): foto e vídeo dentro do
   item, navegação na zona do polegar, folha de envio com os motivos reais, avisos reais.
5. **Contestada** (`vistorias/[id]/index.vue` no estado `contestada` + `GestaoAdendoEditor`): itens contestados
   primeiro, laudo × inquilino, «Responder com adendo» e «Substituir por nova vistoria».

Mais: o mock da demo ganha mídias fictícias (desenho neutro gerado, nenhuma foto real) para a revisão ter o que
mostrar.

**Fora do escopo, por decisão:**

- **Regras e estados.** Nada em `vistoria-estados.ts`, `acaoLiberada`, `permissoesNaVistoria` ou nos endpoints
  muda. Toda ação que a tela mostra já existe; a tela só a põe à vista.
- **Miniatura reduzida.** Hoje a miniatura é a própria foto, por URL assinada. Gerar versão menor mudaria o
  upload e o bucket. Fica `loading="lazy"` + `decoding="async"` + tamanho pequeno na tela; gerar miniatura é
  outra decisão.
- **Converter vídeo HEVC.** Fazer o `.mov` do iPhone tocar em qualquer navegador pede serviço de conversão. A
  tela testa `canPlayType` e, quando não toca, diz por quê (abrir no celular ou no Safari) e só então oferece
  baixar.
- **Vínculo da contestada na lista.** `ResumoVistoria` não sabe se a contestada já tem nova vistoria vinculada; o
  cartão continua pedindo resposta. Resolver pede dado novo.
- **Notificação de devolução.** Não existe; quem foi a campo vê «Devolvida» na lista.
- **Laudo de impressão** e a comparação entrada × saída (`GestaoComparacaoVistoria`): ficam como estão, só
  mudam de lugar (recolhível acima do laudo).
- **Modo «Sol forte», «Como funciona» no menu, deslizar entre itens:** extras que a revisão de UX citou para
  chegar a 40/40; ficam para depois do teste no aparelho.
- **Defeito do botão «Registrar contestação recebida por outro meio»** que some quando é a única ação
  (`ACOES_DA_CAIXA` não a inclui): conserto próprio, já relatado. Esta proposta tira a ação da caixa de ações de
  qualquer jeito (ela vai para o painel de quem gere), mas o conserto mínimo deve ir antes, separado.

## Abordagens consideradas

| Abordagem | Troca | Escolha |
|---|---|---|
| Reescrever as três telas de uma vez, num PR | Uma revisão só, mas um diff de milhares de linhas e nenhuma entrega no meio | Descartada |
| **Cinco frentes em ordem, cada uma num commit testável, começando pelo visualizador** | O visualizador é a peça que a revisão e a Área do Cliente usam; lista e campo não dependem da revisão | **Escolhida** |
| Só retoque de CSS (cor do link, botão maior) | Resolve a queixa 1, não a 2 nem a 3 | Descartada |

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Amarelo (`#facc15`, texto `#17171a`) só como fundo do botão da próxima ação, **um por tela** | Cor da marca do tenant no botão | No escuro `--brand` é quase branco: era a causa da queixa 1. O amarelo dá 11,7:1 com texto preto nos dois temas |
| Rótulo de seção em texto normal com marcador amarelo de 8 px | Texto amarelo | Amarelo sobre branco dá 1,5:1 |
| Ir a campo por `podeEditar` (já no resumo), com verbos Iniciar / Continuar / Corrigir no campo | Por perfil «vistoriador» | Recepção, jurídico e dono também vão a campo (PR 169) |
| `progresso` (`{ avaliados, total }`) novo no `ResumoVistoria`, somando `progressoDoAmbiente` | Calcular na tela | A lista não carrega o laudo; o servidor já tem. Dá «34 de 67 itens» e decide Iniciar × Continuar |
| Enviar para revisão espera **só** a fila do aparelho; itens sem estado viram aviso | Travar por itens sem estado | É a regra atual (`fila.podeFinalizar`); travar seria regra nova |
| Botão travado sólido (fundo `surface`, texto `ink`) com cadeado e o motivo dentro | Botão contornado cinza ou tracejado | Contornado parecia ativo; tracejado some no sol |
| Revisão: miniaturas de 44 px em **toda** linha, inclusive «Bom», e «Ver fotos do ambiente» | Só nas exceções | Quem revisa precisa conferir também o que o vistoriador marcou como bom |
| Sem marca «visto» na revisão | Marca local por ambiente | Seria estado só do aparelho, que some; o progresso é por itens |
| Publicar e Devolver em folha (celular) / diálogo (desktop) com resumo e consequência | `confirm()` do navegador | O resumo («N itens sem estado vão como "não vistoriado"») evita publicar às cegas |
| Desfecho de Publicar em dois estados: e-mail enviado (prazo) / e-mail não chegou (motivo + Reenviar) | Um «Publicado!» só | O prazo só abre quando o e-mail sai (`registrarEmail`); dizer «publicado» sem isso é falso |
| «Reenviar e-mail» em **todos** os motivos de falha | Só nos motivos que reenviar resolve | O servidor refaz a checagem a cada envio; sem o botão, a gestão corrige o cadastro e fica sem como enviar (jurídico) |
| Recusa definitiva da fila só com Baixar e Descartar; falha de rede com «Tentar agora» | «Tentar de novo» em tudo | O servidor recusa igual; e a fila já tenta sozinha |
| Motivo da devolução literal no topo do campo | Ligar o motivo a um ambiente | A devolução grava só `motivo: string` |
| Foto escura medida **na captura, antes de `guardar`**, só no aparelho (canvas, luminância média) | Medir depois, na fila | Mídia na fila só se apaga se for recusada (`descartarRetido`); «Refazer» precisa descartar antes |
| «Clarear» no visualizador = `filter: brightness()` só na tela | Editar o arquivo | Prova: o arquivo do laudo não pode mudar |
| URL assinada (60 s, `URL_LEITURA_SEGUNDOS`) renovada ao dar erro na `<img>`/`<video>` | Aumentar a validade | A validade curta é decisão de segurança da spec de vistorias |
| Seleção única com `input type=radio` nativo em `fieldset`; múltipla com checkbox | `role=radio` em links | Setas e leitor de tela de graça |
| Folhas com `inert` no fundo, `aria-modal`, foco no título, foco volta ao botão que abriu, «Voltar» antes da ação | Foco solto | Padrão único; o foco nunca começa numa ação irreversível |
| Toast «Desfazer» até a próxima ação ou o ✕, `role=status` | Toast de 6 s | WCAG 2.2.1 |
| Sem flag nova | Flag por tenant para a UI nova | O módulo já está atrás da flag `vistorias` (0067); é a mesma funcionalidade com outra apresentação |

## Textos (jurídico — usar exatamente)

1. **Antes de publicar:** «Publicar envia o laudo ao inquilino por e-mail e trava o texto: depois disso,
   correções só por adendo. Quando o e-mail sair, ele tem 5 dias (120 horas) para aceitar ou contestar; sem
   resposta, o laudo vale como aceito por decurso.»
2. **E-mail enviado:** «Laudo publicado e e-mail enviado. Prazo de ciência até DD/MM às HH:MM (horário de Mato
   Grosso do Sul).»
3. **E-mail não chegou:** «Laudo publicado, mas o e-mail não chegou ao inquilino. O prazo de 5 dias ainda não
   começou e não corre decurso enquanto isso.» + motivo (`MOTIVO_EMAIL`, com `erro` → «falha no nosso sistema»)
   + orientação + **Reenviar e-mail** sempre:
   - provedor: «Confira o endereço e reenvie.»
   - falha no nosso sistema: «Reenvie.»
   - sem destinatário: «Nenhum inquilino com acesso à Área do Cliente e e-mail cadastrado. Resolva o acesso e
     reenvie.» + «Abrir a locação»
   - Área do Cliente desligada: «Ative a Área do Cliente e reenvie.»
4. **Contestada (lista):** «O inquilino contestou o laudo. Responda com um adendo ou substitua por uma nova
   vistoria.»
5. **Adendo:** «O adendo acrescenta ao laudo a resposta aos itens contestados, sem apagar o texto original nem a
   contestação, e reabre a ciência: o inquilino recebe novo e-mail e tem novo prazo de 5 dias.» Nunca «corrige».
6. **Substituir:** «Substituir cria uma nova vistoria vinculada, que vai a campo agora. Até ela ser publicada,
   este laudo continua sendo o registro, com a contestação anexada. Depois ele passa a substituído e fica no
   histórico; nada é apagado. O inquilino recebe um novo aviso, com novo prazo de 5 dias, quando a nova for
   publicada.» A ação tem um nome só: «Substituir por nova vistoria».
7. **Prazo suspenso (e-mails voltaram):** o texto do domínio, «Prazo suspenso: todos os e-mails do aviso
   voltaram. Corrija o e-mail na Área do Cliente e reenvie», + Reenviar. Nunca «não chegou» aqui.
8. **Contestação por outro meio:** «A contestação vale pela data em que foi recebida, não pela data deste
   registro.»
9. **Decurso** é presunção: «vale como aceito por decurso», nunca «aprovado» em explicação (o rótulo do estado
   continua «Aprovada por decurso»).

Mudar o sentido de qualquer um destes pede o jurídico de novo.

## Telas

### Lista

- Blocos, nesta ordem, cada vistoria em **um** só: **Com você no campo** (`podeEditar`) → **Responder ao
  inquilino** (contestada, quem gere) → **Para revisar** (`em_revisao`, quem gere) → **Outras**.
- O cartão do topo tem o amarelo (Iniciar / Continuar / Corrigir no campo); se não houver campo, «Ver
  contestação» é o amarelo. Os outros botões são contornados.
- Devolvida: «! Devolvida» + «Corrigir no campo» e «o motivo aparece ao abrir» (o resumo não traz o motivo).
- Publicada sem prazo (`prazoAte` nulo): selo «! E-mail não chegou» + «Ver o motivo» (abre o detalhe; o resumo
  não traz a causa).
- Ocorrências do inquilino: linha discreta com «Marcar visto» (44 px).
- Filtro recolhido em folha: radio nativo, grupos «Em andamento» (Rascunho, Devolvida, Em revisão, Publicada,
  Contestada) e «Encerradas» (Aceita, Aprovada por decurso, Substituída), «Mostrando N de M» com `role=status`.
- Sem sinal: só as vistorias guardadas no aparelho (`VistoriaNoAparelho` = id + rótulo), cada uma com «Abrir».
  Faixa: «Sem conexão — mostrando só as vistorias guardadas neste aparelho. Quando o sinal voltar, a lista
  completa volta sozinha.»
- Primeiro uso, no cartão com «Iniciar no campo»: «Abra a vistoria uma vez com sinal, pelo app instalado; depois
  dá para preencher sem sinal. Tudo sobe quando o sinal voltar.»
- Desktop: os blocos lado a lado em cima e a tabela embaixo; a coluna de próxima ação usa o botão da ação
  (contornado) ou «—».

### Revisão (`em_revisao`, `publicada`)

- Topo no celular: vistoriador com «Trocar» (se `reatribuir`), «⋯» com Histórico e Laudo para impressão;
  «Comparar com a entrada · N mudaram ▾» recolhido (saída).
- Cada ambiente: título, «N de M itens», «Ver fotos do ambiente» (grade com o item embaixo de cada foto). Cada
  item: estado, detalhes, observação, «Na entrada: …», miniaturas de 44 px que abrem o visualizador.
  Exceções (Ruim, Não funciona, com observação) em caixa de borda inteira com «!».
- Barra fixa embaixo: «Filtrar» (Ruim, Não funciona, Com observação, Sem estado, Mudou desde a entrada;
  checkbox; «Mostrando N de M itens») e «Ir para ambiente»; Devolver (contornado) e Publicar (amarelo).
- Folha de Publicar: texto 1 + resumo (itens · fotos · vídeos · Ruim · Não funciona · **sem estado → "não
  vistoriado"**, cada um com «Ver»). Folha de Devolver: só o motivo (texto), acima do teclado.
- Depois de publicar: desfecho e-mail enviado (texto 2) ou não chegou (texto 3), na própria tela.
- Publicada com prazo correndo: «Agora é com o inquilino, até DD/MM às HH:MM.» sem botão; «Registrar contestação
  recebida por outro meio» como link no painel.
- Desktop: laudo à esquerda, painel «Sua decisão» à direita (sticky) com as mesmas ações.

### Visualizador

- Tela cheia sobre o app; foto com zoom por pinça (nativo, `touch-action: pinch-zoom`), vídeo
  `<video controls playsinline preload="metadata">`.
- Setas ‹ › (fundo `rgba(0,0,0,.75)`, borda branca 2 px), contador «3 de 8», legenda com o item, «Clarear»,
  fundo cinza opcional, Fechar em cima e embaixo, Esc, deslizar para baixo fecha.
- Antes de tocar vídeo: `canPlayType(mime)`; se vazio, a mensagem honesta e «Baixar vídeo» por último.
- Erro de carga → pede URL nova uma vez, com «carregando de novo» discreto.
- Mesmo componente na Área do Cliente, com os endpoints de mídia de lá.

### Campo

- Topo: voltar, selo de envio (3 estados; um `span.sr role=status aria-atomic` separado que só fala mudança de
  situação) e «34 de 67 itens».
- Devolvida: seção no topo com o motivo literal; o amarelo é «Ir ao 1º item por avaliar», na barra de baixo.
- Item: estado (radio nativo), detalhes do tipo (Material, Pintura, Cor; medidor com «Leitura» visível;
  «Quantidade» onde o catálogo tem), observação, **Foto** (amarelo) e Vídeo, última foto em ~120 px, miniaturas,
  «⋯» com Renomear e Remover item. «+ Item» e «+ Ambiente» no fim.
- Captura: prévia da foto antes de `guardar`; se escura, «Foto escura. Refazer com a lanterna?» com «Refazer»
  (descarta e reabre a câmera) e «Usar assim».
- Barra de baixo: ‹ ambiente › e «Próximo item não avaliado».
- Remover item → toast «Item removido: … · Desfazer · ✕» até a próxima ação.
- Enviar para revisão (e «Publicar sem revisão», contornado, se `publicar` estiver nas ações): travado só pela fila
  ou pela cópia do aparelho, com cadeado e o motivo dentro; «33 itens sem estado. Não impede o envio.» como aviso.
- Folha de envio: por arquivo, o motivo real de `MOTIVO` (campo.vue); recusa definitiva → Baixar / Descartar
  (com confirmação, resto da folha `inert`); falha de rede → «Tentando de novo sozinho quando houver sinal» +
  «Tentar agora».
- Avisos ao abrir (seção com h2): fora do app, armazenamento negado (captura travada com o motivo), cópia do
  aparelho («precisa de sinal para enviar»). Avisos durante o uso (`role=alert`, um por vez): conflito, sessão
  vencida.
- Confirmação de envio: «Enviado para revisão. Se voltar para correção, ela aparece como Devolvida na sua lista.»

### Contestada

- Cabeçalho com o texto 4 e o prazo original.
- Itens contestados primeiro: o que o laudo diz × o que o inquilino diz (texto, fotos do inquilino), miniaturas do
  laudo; o laudo inteiro recolhido abaixo.
- Barra embaixo: «Responder com adendo» (amarelo) e «Substituir por nova vistoria» (contornado, texto danger).
- Adendo: editor por item contestado (`GestaoAdendoEditor`), texto 5, «Publicar adendo» abre folha com resumo;
  depois, os mesmos desfechos de e-mail.
- Substituir: folha com o texto 6, «Quem vai a campo» (radio), «Voltar» com o foco; dois passos («Agora» /
  «Quando a nova for publicada»).
- Locação: encerrada → sem Substituir; fim do acesso → só registrar contestação, com `MSG_FIM_DO_ACESSO`;
  arquivada → nenhuma ação. É o que `permissoesNaVistoria` já devolve: a tela só obedece às `acoes`.
- Registrar contestação por outro meio (publicada e aprovada por decurso): folha com data de recebimento, meio
  (radio), itens (checkbox por ambiente, com busca), documento opcional, texto 8; «Registrar contestação»
  contornado.

## Acessibilidade e uso no sol

- Alvos ≥44 px no celular, ≥24 px (36 nos botões) no desktop. Texto ≥13 px.
- Bordas de controle ≥3:1: claro `#71717a`; escuro `#a1a1aa`. Texto secundário: claro `#3f3f46`, escuro
  `#d4d4d8`. Erro: claro `#991b1b`, escuro `#fecaca`. Divisória de linha clicável no escuro `#71717a`.
  Os tokens ficam em `gestao-tema.css`; a troca vale para todo o `/gestao`, e isso é deliberado.
- Ícones de estado (↑ ! i ✓) 14 px dentro de 24 px; seleção sempre com ✓ além da cor.
- Títulos sem pular nível; `aria-*` sempre para id existente; `role=alert` só para o que surge depois.

## Dado novo do servidor

- `ResumoVistoria.progresso?: { avaliados: number; total: number }`, calculado no servidor a partir do laudo
  (soma de `progressoDoAmbiente`). Só para quem pode ver o laudo; não é dado pessoal nem coluna nova.

## Privacidade

Nada novo é coletado, gravado ou enviado a terceiro. A medição de foto escura roda no aparelho, sobre a foto que
já ia ser enviada, e não grava resultado. `app/pages/privacidade.vue` não muda.

## Riscos

- **Peso das miniaturas** (foto inteira por miniatura) no 4G: `lazy` e só o que está na tela; medir na demo.
- **URL de 60 s** em grade com muitas fotos: pedir URLs em lote por ambiente, não todas de uma vez.
- **`inert`** precisa de Safari 15.5+; abaixo disso o foco escapa da folha, sem quebrar.
- **Medida de luminância** em foto grande: reduzir para ~64 px num canvas antes de medir.

## O que fica para o construtor

- Onde mora o visualizador (componente no app raiz usado pelo layer, ou no layer e importado pela Área do
  Cliente) e como ele recebe a função que renova a URL.
- Quebra de `index.vue` (524 linhas) em componentes por estado.
- O limiar da foto escura (sugestão: luminância média < 0,12) — calibrar com fotos de teste.
- Testes: lógica pura nova em `layers/gestao/domain` (blocos da lista, resumo de publicar, foto escura,
  texto do desfecho do e-mail) com Vitest; telas verificadas na demo.
