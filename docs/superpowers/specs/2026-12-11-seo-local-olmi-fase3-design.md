# SEO local, fase 3 — seções opcionais do site

Continuação de `2026-12-11-seo-local-olmi-fase2-design.md`. Cliente de referência: OLMI
Imóveis. A meta do handoff é igualar a vitrine da demo concorrente (Hostinger) dentro do
template, sem copiar texto nem desenho, e mantendo o que ela não tem: página indexável por
imóvel, bairro e categoria, funil, gestão e área do cliente.

## Motivo

A home do template é uma faixa branca, um hero de texto, a busca e a grade. A demo
concorrente tem cabeçalho flutuante com menu completo, capa em tela cheia com números,
destaques grandes, busca por bairro, tour de fotos no card e um formulário de atendimento
estruturado. O cliente compara as duas e vê a dela mais forte. As seções entram como
**opcionais por imobiliária**: ligadas na OLMI, desligadas na demo, sem quebrar nada.

## Escopo

Oito seções, cada uma com o **seu** recurso em `tenant_features` (0074) — a plataforma libera
por cliente, por SQL — e um interruptor em `tenants.site_sections`, que o cliente liga e desliga
em **/gestao → Configurações → Seções do site**. Vale no site o que tiver os dois; o payload
público já chega com o valor efetivo (`secoesDoSiteEfetivas`).

| Seção (`SiteSection`) | Recurso | O que muda |
| --- | --- | --- |
| `floatingHeader` | `header_flutuante` | Pílula flutuante; menu Início, Comprar, Alugar, Sobre, Contato, Área do Cliente, WhatsApp. |
| `fullHero` | `hero_tela_cheia` | Foto vira fundo da primeira tela; botões "Ver imóveis à venda"/"Quero alugar"; selos com números e CRECI; a busca sobe sobre a borda. |
| `statsBand` | `faixa_numeros` | À venda, para alugar, bairros atendidos, alto padrão — contados da carteira pública. |
| `editorialFeatured` | `destaques_editoriais` | Destaques em grade (1 grande + 4), no lugar do carrossel. Link real para cada imóvel. |
| `neighborhoodSearch` | `busca_bairro` | Seletor de bairro na busca da home (`?bairro=`) e "Limpar filtros". Filtro de preço mantido. |
| `hoverTour` | `tour_fotos` | Com mouse, as fotos do card passam sozinhas; selo "Tour" no contador. Celular sem mudança. |
| `contactForm` | `atendimento_form` | Pretensão (comprar/alugar/vender/colocar para alugar), tipo, bairro e mensagem; grava o lead (`source = 'atendimento'`, pretensão em `lead_type`) e oferece continuar no WhatsApp com a mesma mensagem. Painel ao lado com WhatsApp, endereço, horário, Instagram e CRECI. |
| `richFooter` | `rodape_completo` | "Avalie no Google" e "Área do corretor" no rodapé. |

Para todos, sem flag (correção do template): o endereço deixa de aparecer duas vezes no rodapé
quando há mapa (a capa do mapa já o mostra).

## Fora do escopo, por decisão

- **Animação de rolagem na capa e contagem animada nos números.** A capa é o candidato a LCP e o
  PageSpeed já não mede o LCP do template (fase 4). Número que conta a partir de zero aparece
  como "0" para o rastreador e para quem tem JavaScript lento.
- **E-mail do domínio no rodapé.** É dado do cadastro (`tenants.email`), não código: a OLMI
  precisa trocar o Gmail pessoal pelo do domínio no painel.
- **Modal de imóvel sem URL** (como na demo concorrente). Todo cartão leva à página do imóvel.
- **Mover a tela "Site premium" (fase 2) do /admin para o /gestao.** Não foi pedido; as duas
  telas gravam colunas diferentes de propósito (ver decisões).

## Decisões

| Decisão | Alternativa descartada | Motivo |
| --- | --- | --- |
| Uma linha de `tenant_features` por seção (liberação) + interruptor no /gestao | Só interruptor, sem liberação; ou um pacote único | Pedido do Matheus (11/12): ele libera o que cada cliente pode ligar, seção a seção. |
| Coluna própria `tenants.site_sections` | Dentro de `premium_site`; ou reaproveitar `site_theme` | `premium_site` é gravado pelo /admin: no mesmo jsonb, salvar uma tela desfaria a outra. `site_theme` já existe (texto, 0049) e o `add column if not exists` passaria calado sobre ele. |
| Premium e seções do site numa consulta só (`recursosDoSite`) | Duas leituras de `tenant_features` por resolução de tenant | É o caminho mais quente do site; a fonte única de entitlement continua uma só. |
| `gravarSecoesDoSite` só mexe nas liberadas | Gravar o pedido inteiro | Um PUT à mão "armaria" seção não liberada, que entraria no ar sozinha no dia da liberação. |
| Tela dentro de Configurações do /gestao, fora do `GestaoRepository` | Item de menu novo e método no contrato mock/http | O mock não tem site público; um item de menu novo mexeria na matriz de permissões de todo tenant. Mesmo perfil (`admin`) das Configurações. |
| Comprar/Alugar do cabeçalho apontam para `/imoveis/a-venda` e `/para-alugar` | Filtro da home (`?finalidade=`) | São as URLs indexáveis; link no cabeçalho de toda página é o link interno mais forte. |
| "Contato" aponta para o formulário quando ligado, senão para o rodapé (`#contato`) | Âncora fixa | Item de menu nunca leva a âncora inexistente. |
| Pretensão, tipo e região entram na mensagem e no `lead_type` | Colunas novas em `leads` | Sem dado novo sobre o visitante: a política de privacidade continua verdadeira sem mudança. |
| Selos e números contados da lista pública de cards | Números digitados no painel | A demo concorrente anunciava 103 à venda contra 109 no oficial. |
| Tour só com `hover: hover` e `pointer: fine`, parado com movimento reduzido | Tour em qualquer aparelho | No celular o "hover" emulado começaria o tour no toque que abre o imóvel. |
| A busca sobe sobre a capa (margem negativa) | Busca dentro da capa | Um formulário só, ligado à mesma lista; dois dariam dois estados de filtro. |

## Material do cliente (pendente)

- Foto de capa em boa resolução (a capa em tela cheia sem foto cai num degradê da cor da marca).
- Marcar no cadastro os imóveis de **destaque** (até 5 aparecem no editorial) e os de **alto padrão**.
- Horário de atendimento conferido (o painel lateral do formulário e o JSON-LD leem o mesmo dado).
- E-mail do domínio no lugar do Gmail.
- Link de avaliação do Google (fase 2) para o "Avalie no Google" do rodapé.

## Testes

- `test/shared/site-secoes-fase3.test.ts`: saneador, valor efetivo, gravação só das liberadas,
  números da carteira, menu completo e âncora do Contato, mensagem e `lead_type` do atendimento,
  horário legível, bairro na URL e no lead.
- `test/server/site-secoes-fase3.test.ts`: 0074 (recursos, coluna jsonb e grant, não `site_theme`,
  toda origem de lead na constraint) e `recursosDoSite` (uma consulta, escopo por tenant, falha
  fechada).
