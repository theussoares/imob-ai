# Captador e acompanhamento de negociação no painel de gestão

## Motivo

A Olmi Imóveis (cliente) mantém uma planilha do Google ("Cadastro e controle de captação") em paralelo ao
painel. Em 02/12/2026 ela explicou o uso: **todos os corretores acompanharem o que já está no site**, saber
**quais imóveis têm nome de captador** e **quais estão em negociação**, "porque muitas vezes eles deixam de
me passar as informações".

O problema não é cadastro: é visibilidade e a informação que o corretor não repassa. O painel já cobre
cadastro, corretor com login (`gestao_membros`, escopo "próprio") e situação do imóvel, mas:

1. **Captador não existe** (`2026-11-17-gestao-imoveis-espelho-design.md` deixou de fora «até a regra existir»).
   A Olmi já tem a regra: o captador é quem trouxe o imóvel, com código `VD-nnn` e data de captação.
2. **«Em negociação» só nasce de contrato.** `situacaoPorContratos` deriva a situação de locações ativas e
   vendas não arquivadas. Quem negocia mas ainda não abriu o processo continua «Disponível» no painel, e é
   exatamente o que a planilha cobre.

## Escopo

1. **Captador** (`captadorId`, FK composta com `tenant_id` para `brokers`, como o corretor vendedor) e
   **data da captação** no imóvel. Quem cadastra o imóvel é o padrão, e dono, recepção e jurídico podem trocar.
2. **Negociação informada pelo corretor**: marca «em negociação» no imóvel, com quem negocia (texto livre curto)
   e desde quando. Uma ação de um toque, no celular (PWA), sem abrir contrato.
3. **Visão única**: filtros «Meus captados» e «Em negociação» na lista de imóveis; coluna do captador e selo
   da negociação. O dono vê quem tem negociação parada (sem atualização há N dias).
4. **Importação da planilha atual** (CSV: código, data, proprietário, telefone, endereço), para ela abandonar a planilha
   sem redigitar. Cria como rascunho, nunca publica no site.

## Fora do escopo por decisão

- Comissão do captador (`capturedBy` com percentual): a regra de divisão não foi dita.
- Notificar o dono quando o corretor marca negociação (aviso por e-mail/WhatsApp): depois da primeira versão.
- Sincronizar com a planilha em duas vias: a planilha é só entrada, uma vez.
- Mostrar captador ou negociação no site público: dado interno.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Negociação informada é um campo próprio do imóvel, e a situação final mostra o maior entre ela e o contrato | Obrigar abrir uma venda para marcar negociação | O corretor deixa de informar justamente por burocracia; um toque resolve |
| Situação derivada continua em `situacaoPorContratos`; a marca manual entra como parâmetro dela | Gravar a situação | Estado gravado diverge do contrato (mesma razão da cobrança) |
| Captador separado do corretor vendedor | Reusar `brokerId` | Quem capta nem sempre vende; misturar quebra o escopo «próprio» |
| Captador some do payload público (guardrail, invariante 3) | Expor no site | Dado interno; entra nas constantes de `public-payload-guardrail.test.ts` |
| Importação cria rascunho | Importar já publicado | Planilha tem dado sujo; publicar errado vai ao ar |
| Telefone do proprietário vem mascarado na lista e inteiro só na ficha | Mostrar na lista como a planilha | LGPD e escopo do corretor |

## Perguntas em aberto (para a Olmi)

- O captador é sempre um corretor cadastrado, ou há captador externo (indicação)?
- Quem pode marcar negociação: qualquer corretor ou só o captador/vendedor do imóvel?
- A negociação some sozinha depois de N dias sem atualização, ou só alguém desmarca?
- O código `VD-nnn` é sequencial por imobiliária? Já existe o campo `code` no imóvel.

## Impacto técnico (resumo)

- Migration nova: colunas `captador_id`, `captado_em`, `negociacao_*` em `properties`, FK composta,
  `revoke select` antes do `grant select (...)` para o anon, idempotente.
- `shared/models/property.ts` + mapper + guardrail público; `layers/gestao/domain/imoveis.ts`
  (`situacaoPorContratos` ganha o parâmetro) com testes em Node puro.
- Endpoint gestão para marcar/limpar negociação, escopado por `tenant.id` da sessão; fora do escopo
  do corretor responde 404.
- Importação: endpoint de CSV com validação e teto de linhas; sem coluna de proprietário no retorno.
