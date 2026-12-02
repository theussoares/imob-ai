# Cadastro de imóvel pelo corretor, com revisão, captador e negociação

## Motivo

A Olmi Imóveis (cliente) mantém uma planilha do Google ("Cadastro e controle de captação") e um grupo de
WhatsApp em paralelo ao painel. Em 02/12/2026 ela explicou, e confirmou, o porquê:

- **Ela é a única responsável por cadastrar no site.** Os corretores captam e mandam no grupo um texto pronto
  de captação; ela copia, sobe as fotos e preenche.
- Ela não tem o endereço, então criou a planilha para o corretor preencher. **Eles não preenchem 100%.**
- Ela usa a planilha para todos verem o que já está no site, quais têm captador e quais estão em negociação,
  porque os corretores deixam de passar as informações.
- O código (`VD-235`) é como os corretores buscam o imóvel no site. A busca por código já existe
  (`getPropertyByCode`, sem diferenciar caixa).

O problema não é o cadastro em si: é o **gargalo numa pessoa** e a **informação incompleta**. Planilha e grupo
são dois remendos para isso. O painel `/gestao` já tem corretor com login por convite e escopo "próprio", mas
os corretores da Olmi não têm acesso, e o captador foi deixado de fora (`2026-11-17-gestao-imoveis-espelho-design.md`).

## Escopo

1. **Corretor cadastra o imóvel** pelo celular no `/gestao`. Nasce como **rascunho pendente de revisão**, nunca
   publicado. A Olmi revisa, completa o que faltar e aprova; só então vai ao site.
2. **Campos obrigatórios para enviar**: tipo, finalidade, preço, bairro, **endereço completo**, proprietário e
   telefone, **captador** e ao menos uma foto. O formulário recusa o envio incompleto: é o que a planilha não fazia.
3. **Colar o texto de captação**: campo que recebe o texto do WhatsApp e preenche o que conseguir (tipo, bairro,
   preço, quartos, vagas), reaproveitando a descrição por IA existente. O corretor confere e completa.
4. **Fotos pelo celular** no mesmo formulário (mesma redução de imagem do `/admin`).
5. **Captador** (`captadorId`, FK composta com `tenant_id`) e **data da captação**. Padrão: quem cadastra.
   Dono, recepção e jurídico trocam.
6. **Negociação informada pelo corretor**: marca "em negociação" com um toque, com quem negocia e desde quando.
7. **Visão única**: filtros "Meus captados", "Em negociação" e "Pendentes de revisão"; negociação parada há
   N dias aparece para o dono.
8. **Importação da planilha atual** (CSV), uma vez, como rascunho.

## Fora do escopo por decisão

- Comissão do captador: a regra de divisão não foi dita.
- Aviso por e-mail/WhatsApp quando o corretor envia ou marca negociação: depois da primeira versão.
- Sincronização em duas vias com a planilha: ela é só entrada, uma vez.
- Captador ou negociação no site público: dado interno.
- Publicar sem revisão: o corretor nunca publica sozinho.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Corretor cadastra, a dona revisa e publica | Manter ela como única a cadastrar | É o gargalo que gerou o grupo e a planilha |
| Campos obrigatórios no formulário | Campo opcional com cobrança manual | A planilha já provou que opcional não é preenchido |
| Colar o texto do WhatsApp preenche o formulário | Pedir para redigitar | Eles já escrevem esse texto; dar o passo mais curto |
| Negociação é campo próprio e a situação final soma com `situacaoPorContratos` | Exigir abrir uma venda | O corretor deixa de informar por burocracia; um toque resolve |
| Captador separado do corretor vendedor | Reusar `brokerId` | Quem capta nem sempre vende; misturar quebra o escopo "próprio" |
| Captador, proprietário e endereço completo fora do payload público (guardrail, invariante 3) | Expor no site | Dado interno; entra nas constantes de `public-payload-guardrail.test.ts` |
| Importação cria rascunho | Importar já publicado | Planilha tem dado sujo |
| Telefone do proprietário mascarado na lista e inteiro só na ficha | Mostrar na lista como a planilha | LGPD e escopo do corretor |

## Perguntas em aberto (para a Olmi)

- O captador é sempre um corretor cadastrado, ou há captador externo (indicação)?
- Quem pode marcar negociação: qualquer corretor ou só o captador/vendedor?
- A negociação some sozinha depois de N dias sem atualização, ou alguém desmarca?
- O código `VD-nnn` é sequencial por imobiliária? Quem o gera: o sistema ou o corretor?
- Quantos corretores têm hoje? Todos têm celular com internet para usar o painel?

## Impacto técnico (resumo)

- Migration nova: `captador_id`, `captado_em`, `negociacao_*` e estado de revisão em `properties`, FK composta,
  `revoke select` antes do `grant select (...)` para o anon, idempotente.
- `shared/models/property.ts` + mapper + guardrail público; `layers/gestao/domain/imoveis.ts`
  (`situacaoPorContratos` ganha a marca manual) e validação de envio completo, testes em Node puro.
- Endpoints gestão escopados por `tenant.id` da sessão; fora do escopo do corretor responde 404. Aprovar
  e publicar exigem perfil de dono/recepção.
- Importação: endpoint de CSV com validação e teto de linhas.
