# Área do Cliente: nova UI, pensada para o celular

Data: 2026-12-10 · Status: **aprovado pelo usuário em 10/12** (decisões D1 a D12, todas como recomendadas)

Continuação de `2026-11-25-area-do-cliente-gestao-design.md` e `2026-12-02-portal-acesso-rapido-design.md`.
O desenho tela a tela, com antes, depois, estados e textos, está no canvas
https://claude.ai/artifact/7eHyXkZYePxNva3Rc7wZX7 (13 quadros; o quadro «Main» traz as regras e as
decisões). Ele passou por duas revisões independentes até 40/40: design e fidelidade ao código, e
acessibilidade, uso com uma mão, sol e leitor de tela.

## Motivo

A Área do Cliente nasceu como versão desktop encolhida. No celular, que é onde o inquilino abre o
e-mail do boleto e da vistoria, o caminho até a ação certa passa pelo burger, por dois `<select>` no
topo e por páginas longas; o laudo de vistoria tem cerca de 12 mil px. A ação que importa (pagar,
responder à vistoria) fica no alto, fora do alcance do polegar, e disputa atenção com outros botões
do mesmo peso.

A nova UI resolve isso sem pedir nada novo ao servidor, exceto o link do e-mail (D12): tudo o que a
proposta mostra cabe no modelo de hoje. O que não cabe ficou marcado no canvas como «exige backend»
(B1 a B12) e está **fora deste escopo**.

## Escopo

### 1. Casca (layout `portal.vue`)
- **Barra inferior com 4 abas no celular (D3)**: Início, Financeiro (no fiador: Situação), Documentos
  e «Mais». «Mais» é um `button` com `aria-haspopup="dialog"` e `aria-expanded` que abre uma folha
  com as outras seções (Imóvel, Vistorias, Solicitações, Ajuda, Atividades) e leva `aria-current`
  quando a página atual mora nela. No desktop, o menu lateral fica.
- O `nav` da barra se chama «Seções». Rótulo da aba com `clamp(13px,1em,20px)`, em até 2 linhas com
  fonte 200% (`&shy;` onde a palavra quebra).
- **Barra de ação fixa no pé** (`.dock`): a ação principal da tela fica acima das abas. É o único
  lugar com o amarelo da marca no celular. A barra é `role="region"` com o título do cartão a que a
  ação se refere (ex.: «Aluguel de dezembro de 2026»).
- **Troca de contrato numa folha própria (D9)**, no lugar dos dois `<select>`. Um seletor só,
  com papel e imóvel juntos. Foco preso, Esc, toque fora e retorno de foco ao botão que abriu.
- Sino com selo `clamp`, anel por `box-shadow`, legível com fonte 200%.
- Some o «Área do Cliente» repetido quando a imobiliária não tem logo.

### 2. Início (`index.vue`)
- Ordem do «o que fazer agora» (D2): vistoria com prazo correndo vem antes do aluguel em atraso; o
  atraso continua visível num segundo cartão.
- Saem os botões de perfil e o rótulo do papel no «Acesso rápido» (D10); o seletor único já diz o
  papel. Reverte os itens 1 e 3 da spec de 02/12.
- Cartão «Primeira vez aqui?» (D6) e abertura animada (D5) **só com `?bemvindo=1`**, que o
  `definir-senha` acrescenta ao redirecionar. Nada é gravado no navegador.
- «Ver Financeiro» com F maiúsculo, como o nome da aba.

### 3. Financeiro
- Linha digitável acima do botão do boleto, com «Copiar» (D8). O PDF continua a ação principal no pé.
- Rótulos «Já paguei: enviar comprovante» e «Boleto vencido? Pedir segunda via».
- Envio do comprovante em passos visíveis. «Tirar foto» passa por `resizeForUpload` (tira o GPS).
- Estados novos de texto: sem boleto anexado; boleto só em PDF, sem linha digitável.
- Corrige «Dezembro De 2026» (`text-transform: capitalize`).
- Proprietário e fiador seguem o mesmo esqueleto; o fiador continua sem boleto e sem cobranças.

### 4. Imóvel e Documentos
- Grupos por categoria como hoje (`documentosDoPortal`), com cartões maiores e o download como ação
  da linha. Sem data no documento (é o B7).

### 5. Vistorias (cliente)
- Barra de prazo com data, hora e fuso sempre visíveis; contagem «Faltam N dias/horas» arredondada
  para baixo.
- Aceitar e contestar com o mesmo peso, sem amarelo (D4). O amarelo só aparece em «Enviar
  contestação», com itens marcados. Confirmação de aceite e de contestação em folha, no lugar do
  `confirm()`.
- Aviso de ciência (D11) e os demais textos jurídicos, palavra por palavra (seção «Textos» abaixo).
- Ambientes recolhidos em seções.
- O fiador continua sem vistoria (PR 176): a tela diz «Vistorias não ficam disponíveis para fiador.»
  e o `vistorias/index.vue` deixa de tratar o fiador como inquilino.
- **Começa depois do merge do PR 178**, que mexe em `app/pages/area-cliente/vistorias/[vistoriaId]/index.vue`.

### 6. Acesso (login, definir-senha, recuperar-senha, sessão expirada)
- Ação principal no pé, um campo por linha, mensagens que não enumeram conta.
- Link usado ou vencido: texto novo, com «Entrar» e «Pedir link novo».
- Sessão expirada: a barra fica só com «Entrar de novo».
- **Conta existente cai no contrato novo (D12)**: o e-mail de acesso para quem já tem conta leva
  `?l=<locacaoId>` no link, e o login devolve para lá (`destinoDepoisDoLogin` já aceita).

### 7. Estados
- «Sem conexão» com `navigator.onLine`: faixa no topo, ações que precisam de rede ficam com
  `aria-disabled` e o motivo; a barra do pé sai. Nada é guardado offline (isso é o B12).
- Falha ao carregar, vazio, indisponível e locação encerrada com os textos do canvas.

### 8. Ajuda, Solicitações e sino
- Perguntas em `<details>` maiores; canais de contato como hoje (WhatsApp e e-mail).
- A mensagem de segunda via no WhatsApp **não muda** (a política descreve o conteúdo).

## Fora do escopo, por decisão

| Item | Por quê |
|---|---|
| B1 papel comprador (D1) | Venda está fora do escopo da spec de 25/11; o quadro «Comprador» só mostra onde caberia |
| B2 a B12 (situação na troca de contrato, «disponível até», atividade com destino, sino entre aparelhos, informe de rendimentos, data do documento, andamento de problema, reajuste e garantia, e-mail ao proprietário e ao fiador, PIX, push/PWA) | Cada um pede modelo ou rota nova; ganham spec própria. B3 vem recomendado pelo jurídico e é o primeiro da fila |
| Vídeo enviado pelo cliente (D7) | O vídeo não passa pela redução e pode levar a localização; a política diz o contrário |
| Flag nova para a UI | Decisão do usuário em 10/12: a nova UI substitui a atual para quem tem a flag `portal` |
| Mudar o texto da segunda via no WhatsApp | A política descreve esse conteúdo |

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Barra inferior com 4 abas (D3) | Manter o burger | O burger esconde o Financeiro, que é o motivo da visita na maioria das vezes |
| Ação principal fixa no pé, único amarelo da tela | Botão no corpo do cartão | Alcance do polegar e uma ação dominante por tela |
| Folha própria para trocar de contrato (D9) | `<select>` nativo (`PortalSeletores.vue:12-14`) | Papel e imóvel num lugar só; o custo é foco preso, Esc e testes, que ficam no componente da folha |
| Vistoria antes do atraso (D2) | Atraso primeiro | O prazo da vistoria vence sozinho e vira aceite; o atraso não some |
| Aceitar e contestar com o mesmo peso (D4) | Aceite em destaque | Neutralidade: a tela não empurra o aceite |
| Abertura e boas-vindas só com `?bemvindo=1` (D5, D6) | Marcador no `localStorage` | Nada novo no navegador, e a política continua verdadeira (`privacidade.vue:129-133`) |
| Tirar os botões de perfil (D10) | Manter os dois | Repetiam o seletor |
| Aviso de ciência na tela (D11) | Só a política | Pedido do jurídico |
| `?l=` no e-mail de quem já tem conta (D12) | Cair na primeira locação ativa | O cliente chegou por causa daquele contrato |
| Substituir a UI atual na flag `portal` | Flag nova e as duas UIs juntas | Decisão do usuário: uma UI só |

## Textos jurídicos (aprovados pela sessão jurídica em 10/12, palavra por palavra)

| Onde | Texto |
|---|---|
| Vistoria sem prazo correndo (`prazoAte` nulo) | «Publicada. O prazo de 5 dias não está correndo. Você já pode conferir e responder.» |
| Ciência ao abrir (D11) | «Registramos a data e a hora em que você abriu este laudo pela primeira vez. O prazo de 5 dias conta do envio do aviso por e-mail, não da abertura.» |
| Folha da contestação | «Depois de enviada, a contestação não pode ser editada nem retirada. A imobiliária analisa e pode corrigir o laudo por adendo ou por nova vistoria; se corrigir, você recebe um e-mail e um novo prazo para responder.» |
| Depois de contestar | «Contestada: a imobiliária está analisando. Se ela corrigir o laudo, você recebe um e-mail.» |
| Folha do aceite | Título «Aceitar o laudo como está?» e «Depois do aceite, este laudo não pode mais ser contestado pela Área do Cliente. Defeito que não dava para ver na vistoria pode ser informado à imobiliária a qualquer momento.» |
| Proprietário | Só o estado (aguardando, aceita, contestada, decurso); nada do texto nem das fotos da contestação |
| Prazo | Contagem sempre arredondada para baixo; data, hora e fuso (horário de Mato Grosso do Sul) sempre ao lado |

## Privacidade

Nenhuma frase de `app/pages/privacidade.vue` fica falsa com este escopo: nada novo é gravado no
navegador (D5 e D6 usam a URL), não entra cookie, script nem serviço de terceiro, e o vídeo continua
fora (D7). `test/server/privacidade-guardrail.test.ts` continua valendo como rede.

## Testes

- Lógica pura nova em `shared/utils/` (ordem do «o que fazer agora», contagem do prazo arredondada
  para baixo, rótulo da região da barra) com Vitest em Node puro.
- `?l=` no e-mail de conta existente: teste do template.
- `pnpm typecheck && pnpm test` em cada fatia. O e2e grava no banco de produção e só roda com pedido
  explícito do usuário.

## Ordem das fatias

1. Casca (pré-requisito das outras: abas, folha «Mais», barra do pé, folha de contrato).
2. Em paralelo depois da casca: Início · Financeiro · Imóvel e Documentos · Acesso · Estados, Ajuda e sino.
3. Vistorias, depois do merge do PR 178.
