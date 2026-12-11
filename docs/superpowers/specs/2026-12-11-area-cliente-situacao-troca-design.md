# Área do Cliente: situação de cada contrato na troca de contrato

Data: 2026-12-11 · Status: **aprovada pelo usuário em 11/12/2026**

Item B2 da tabela «Fora do escopo» de `2026-12-10-area-cliente-ui-design.md`. Decisões do usuário em 11/12,
dadas na sessão mãe: a marca serve para «se tem algo atrasado ou pendente, pra abrir esse primeiro»; aparece
na folha e no botão; para o proprietário e o fiador, o aluguel atrasado do inquilino conta.

## Motivo

Quem tem mais de um contrato na Área do Cliente troca de um para outro pela folha «Trocar contrato»
(`PortalTrocaContrato.vue`). Hoje cada linha diz só o imóvel, o papel e, desde o B3, «Encerrada · até
dd/mm». Para saber onde há um aluguel atrasado ou uma vistoria esperando resposta, a pessoa precisa abrir
os contratos um a um. O caso mais comum é o proprietário com vários imóveis; depois vem quem é inquilino
num contrato e fiador em outro.

O objetivo, nas palavras do usuário: «se tem algo atrasado ou pendente, pra abrir esse primeiro». Sucesso é
a pessoa com dois ou mais contratos saber, sem abrir nenhum, qual deles precisa dela.

**Anti-objetivo:** uma marca que acende todo mês sem motivo, por exemplo boleto em aberto e ainda no prazo.
Se o ponto estiver sempre aceso, a pessoa aprende a ignorá-lo, e ele deixa de cumprir o objetivo.

## Escopo

### 1. O que é pendência, por papel

Uma pendência por linha, a mais urgente. A regra de cada papel copia o que a tela daquele contrato já
mostra a esse papel. Nada novo é revelado.

| Papel | Pendência | Rótulo | Regra |
|---|---|---|---|
| Inquilino | Vistoria para conferir | «Vistoria para conferir» | Existe vistoria visível com `estadoEfetivo` = `publicada`, que é o mesmo critério do «O que fazer agora» (`resumoDoInicio`). Só quando o tenant tem a flag `vistorias` |
| Inquilino | Comprovante recusado | «Comprovante recusado» | Cobrança não paga cujo comprovante mais recente (`comprovanteAtual`) está `recusado`, vencida ou não, porque diz o que fazer. Em locação encerrada não conta: o Financeiro não deixa reenviar (`acoesDaCobranca`), e a linha cai no atraso, se houver |
| Inquilino | Aluguel em atraso | «Aluguel em atraso» | Cobrança vencida e não paga (`devidoDaCobranca(...).vencida` e situação ≠ `paga`, o que inclui a parcial vencida, que o domínio mantém como `parcial`), fora as que estão em conferência (`situacaoParaCliente` = `em-conferencia`), porque quem já mandou o comprovante não tem o que fazer. **Não** é a regra do Início: o Início mostra também o boleto no prazo |
| Proprietário | Aluguel em atraso | «Aluguel em atraso» | Cobrança vencida e não paga, como na tela do proprietário (`paraProprietario`: `atrasada` = `vencida` e não paga). A conferência não conta, porque o proprietário não a vê |
| Fiador | Aluguel em atraso | «Aluguel em atraso» | `situacao.emDia === false` de `paraFiador` |

Quando o inquilino tem mais de uma pendência, vale esta ordem: vistoria, depois comprovante recusado,
depois atraso. A vistoria tem prazo que corre sozinho; a mesma ordem está no Início. O comprovante recusado
vem antes do atraso porque diz o que fazer.

Não contam:
- boleto em aberto e ainda no prazo (é o anti-objetivo acima);
- repasse ainda não feito ao proprietário, porque quem age é a imobiliária;
- vistoria para o proprietário, que só a lê, e para o fiador, que não a vê.

Contrato encerrado com aluguel ainda devido continua marcado. Vistoria no prazo em locação encerrada também,
como no Início.

### 2. O modelo

`ResumoLocacaoPortal` (`shared/models/portal-gestao.ts`) ganha:

```ts
/** A mais urgente, pela ordem da spec B2; nula quando não há nada. */
pendencia: PendenciaContrato | null
```

`PendenciaContrato = 'vistoria' | 'comprovante-recusado' | 'atraso'`, com os rótulos num mapa ao lado
(`ROTULO_PENDENCIA`), como `ROTULO_PAPEL`.

O valor sai de uma função pura no domínio, `pendenciaDoContrato(l: Locacao, papel: PapelPortal, hoje: string,
temVistoriaParaConferir: boolean): PendenciaContrato | null`, em `layers/gestao/domain/portal-pendencia.ts`;
`resumoParaPortal` ganha um terceiro parâmetro `{ hoje, temVistoriaParaConferir }`. O mapper (`resumoParaPortal`) só chama essa função. A regra fica testável sem
banco e sem Nuxt, e o mock da demonstração (`listaDemo`) usa a mesma função.

### 3. O servidor (`minhasLocacoes`)

- O atraso e o comprovante saem da locação que a lista já lê (`buscarLocacoesPorIds`), sem consulta nova.
  `hoje` é `hojeISO(agoraBrasil())`, como em `recortarLocacao`.
- A vistoria pede uma consulta a mais. Ela só roda quando o cliente tem algum vínculo `inquilino` e o tenant
  tem a flag `vistorias` (`vistoriasAtiva`, consultada depois de `listarVinculosDoCliente`, só nesse caso).
  É uma consulta só para todas as locações de inquilino da pessoa, e não uma por locação: `FiltroVistorias`
  ganha `locacaoIds?: string[]` (`.in('locacao_id', ids)`, lista vazia devolve `[]` sem consultar), com
  `tenant_id` e `estado = 'publicada'` no `where`. Sobre o resultado valem `publicadaEm` preenchido e
  `estadoEfetivo` = `publicada`, como em `listarVistoriasPortal`.
- Falha nessa consulta não derruba a lista: as linhas saem sem a marca de vistoria e o erro vai para o log
  (`logError('portal.locacoes.vistoria_falhou', { tenantId, motivo })`).
  A lista é o que permite trocar de contrato, e perder a troca por causa de uma marca seria pior que perder
  a marca.

Tenant e vínculo continuam como hoje: a lista só tem locações com vínculo do cliente da sessão, e cada
pendência é calculada no papel do vínculo daquela linha.

### 4. A folha «Trocar contrato»

- Cada linha com pendência ganha uma terceira linha de texto, com o rótulo, em `--danger`, abaixo de
  «Papel · Encerrada · até dd/mm». A linha do papel continua como está, porque a 188 px ela já ocupa a
  largura toda.
- **Ordem:** primeiro as linhas com pendência, depois as em curso, depois as encerradas. Uma encerrada com
  atraso entra no primeiro grupo. Dentro de cada grupo vale a ordem do servidor (`sort` estável, como hoje
  em `opcoesDeContrato`).
- O leitor de tela lê o rótulo junto com a linha, porque ele está dentro do `<label>` do rádio.

### 5. O botão do topo

- Quando algum contrato **que não o aberto** tem pendência, o botão «Trocar contrato» mostra um ponto, e o
  texto escondido passa de «, trocar contrato» para «, trocar contrato, outro contrato tem pendência».
- A pendência do contrato aberto não acende o ponto, porque a própria tela já a mostra.
- O botão só existe com mais de um contrato (`podeTrocar`), então o ponto também.

### 6. Atualização

A lista é buscada ao entrar e em `recarregar()`. Depois de uma ação que resolve a pendência (aceitar ou
contestar vistoria, enviar comprovante), a lista precisa ser buscada de novo, para a marca da linha não
ficar velha. Hoje nenhum dos dois caminhos busca a lista: o comprovante troca só o detalhe
(`substituirDetalhe`) e a vistoria recarrega só a lista de vistorias (`usePortalVistorias().carregar`).
Os dois passam a chamar uma função nova, `recarregarLista()`, em `usePortalLocacao`. Ela só troca
`lista.value`: não liga `pendente`, não mexe em `erro` nem em `falhaLista` e não busca o detalhe, para a
tela não piscar. Se falhar, a lista antiga fica. `recarregar()` não serve aqui, porque faz tudo isso.

### 7. Privacidade e LGPD

A política não muda. A marca de cada linha é um resumo do que aquele papel já vê na tela daquele contrato.
Nada é coletado, gravado ou enviado a terceiro, e não há cookie. O teste de recorte
(`portal-locacao-recorte.test.ts`) ganha o caso do resumo: a lista do proprietário e a do fiador não
carregam valor, quantidade de meses nem dado de comprovante, só o código da pendência.

### 8. Testes

- **Função de pendência:** cada linha da tabela da seção 1 e a ordem entre as três pendências do inquilino.
  Também: boleto no prazo não conta; parcial vencida conta; em conferência não conta para o inquilino e
  conta para o proprietário e o fiador; encerrada com atraso conta; repasse não feito não conta.
- **`minhasLocacoes` com `fakeSupabase`:**
  - sem vínculo de inquilino, nenhuma consulta de vistoria;
  - sem a flag `vistorias`, nenhuma consulta de vistoria;
  - falha na consulta de vistoria devolve a lista sem a marca;
  - a consulta de vistoria filtra por `tenant_id`.
- **`opcoesDeContrato`:** a ordem dos três grupos e o rótulo na opção.
- **Ponto:** acende só por outro contrato; contrato aberto pendente sozinho não acende.
- **Recorte:** o caso da seção 7.
- Os fixtures que montam `ResumoLocacaoPortal` (`test/shared/portal-selecao.test.ts`,
  `test/shared/portal-navegacao.test.ts`) ganham `pendencia: null`; o `vue-tsc` aponta o que faltar.

### 9. A demonstração

A demo (`layers/gestao/mocks/portal-demo.ts`) não guarda estado e sempre recalcula a vistoria como
`publicada`. `listaDemo` passa a calcular a pendência com a mesma função, com `temVistoriaParaConferir`
verdadeiro para o vínculo de inquilino que tem a vistoria demo. Não precisa de locação nova: o seed já
deixa a locação ativa com aluguel vencido há 3 dias, o que mostra a marca de atraso ao proprietário e ao
fiador e acende o ponto para o inquilino. Na demo a marca não some depois de agir,
porque nada é gravado; o comentário do arquivo diz isso. `test/app/portal-demo.test.ts` acompanha.

## Fora do escopo, por decisão

| Item | Motivo |
|---|---|
| Abrir direto o contrato com pendência na entrada | Decisão do usuário: fica fora. Quem entra sempre pelo mesmo imóvel cairia em outro sem entender por quê |
| Mais de uma marca por linha | Não cabe a 188 px; a mais urgente basta para decidir qual abrir |
| Marca de vistoria para o proprietário | Ele só lê a vistoria, não tem o que fazer |
| Repasse não feito como pendência | Quem age é a imobiliária |
| Flag nova | Mesmo critério da spec da UI e do B3: entra com a flag `portal` |
| Notificação fora da Área do Cliente (e-mail, push) | É o B10 e o B12 |

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| A marca leva a pessoa ao contrato que precisa dela | Situação completa de cada contrato | Decisão do usuário: «se tem algo atrasado ou pendente, pra abrir esse primeiro» |
| Marca na folha, pendentes no topo e ponto no botão quando outro contrato tem pendência | Só na folha; ou também abrir direto o pendente | Decisão do usuário («Folha e botão»). Só na folha, quem não abre a folha nunca sabe |
| Aluguel atrasado conta para o proprietário e o fiador | Só o inquilino; só o fiador | Decisão do usuário («Conta para os dois»). O fiador responde pela dívida e o proprietário fica sem receber |
| Encerrada com aluguel devido continua marcada | Encerrada nunca marcada | Proposta aceita pelo usuário. A dívida não acaba com o contrato, e é o que o fiador mais precisa ver |
| Repasse não feito não conta | Contar para o proprietário | Proposta aceita pelo usuário |
| A política de privacidade não muda | Revisar a política | Proposta aceita pelo usuário. Nada novo é exposto, coletado ou enviado |
| «Outro contrato» é outra chave `id:papel`, mesmo que seja a mesma locação | Comparar só o `id` da locação | Decisão do usuário («Deixa como está»). Quem é inquilino e fiador do mesmo contrato vê o ponto pelo próprio atraso visto no outro papel |
| Pendência calculada no servidor, na lista que já existe | Buscar o detalhe de cada contrato no navegador; endpoint novo só de pendências | *Escolha de quem escreveu a spec.* O detalhe por contrato multiplica as chamadas pelo número de contratos, e um endpoint novo repete a autorização que `minhasLocacoes` já faz. A lista já tem as cobranças |
| Uma pendência por linha, ordem vistoria > comprovante > atraso | Todas as marcas | *Escolha de quem escreveu a spec.* Cabe a 188 px; mesma ordem do Início |
| Boleto no prazo não conta | Contar qualquer cobrança em aberto | *Escolha de quem escreveu a spec.* O ponto acenderia todo mês (anti-objetivo) |
| Em conferência não conta para o inquilino, mas conta para proprietário e fiador | Mesma regra para os três | *Escolha de quem escreveu a spec.* Copia o que cada tela já mostra: o inquilino já agiu; para os outros o aluguel segue atrasado até a imobiliária confirmar |
| Falha na consulta de vistoria não derruba a lista | Devolver erro | *Escolha de quem escreveu a spec.* Sem a lista não há troca de contrato |
| Comprovante recusado não conta em locação encerrada; vistoria no prazo conta | Marcar os dois sempre | *Escolha de quem escreveu a spec.* Na encerrada não há como reenviar comprovante; a vistoria segue valendo, como no Início |
| `recarregarLista()` silenciosa depois de comprovante e vistoria | Chamar `recarregar()` | *Escolha de quem escreveu a spec.* `recarregar()` pisca a tela e, se falhar, esconde uma lista que estava boa |
| Rótulo em `--danger`, numa linha própria | Junto da linha do papel | *Escolha de quem escreveu a spec.* A linha do papel já enche a largura a 188 px |
| Entra com a flag `portal`, sem flag nova | Flag nova só na demo | *Escolha de quem escreveu a spec*, seguindo a decisão do usuário na spec da UI e no B3 |

## O que fica para quem constrói

- O desenho do ponto (tamanho, posição, contraste nos dois temas) e a checagem a 188 px e a 375 px no
  navegador, com a demo. A demo mostra «vistoria» e «atraso» com a locação que já existe (§9, sem locação
  nova); «comprovante-recusado» fica coberto só pelos testes de unidade.
- Onde exatamente chamar `recarregarLista()` nas telas do Financeiro e da vistoria.
- A função pura do ponto (`outroTemPendencia(lista, chaveAtual)` ou parecida) e a ordenação em três
  grupos em `opcoesDeContrato`, que ganha `pendencia` em `OpcaoContrato`.
