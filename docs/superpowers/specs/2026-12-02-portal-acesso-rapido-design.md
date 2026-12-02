# Acesso rápido na Visão geral da Área do Cliente

Data: 2026-12-02 · Status: **design curto, decidido na conversa de 02/12**

Continuação de `2026-11-25-area-do-cliente-gestao-design.md`.

## Motivo

O usuário trouxe, como referência, o portal de outra imobiliária (prints de 02/12, fora do repositório,
com dados pessoais borrados). O que ela faz bem: logo abaixo da saudação, um bloco **"Acesso rápido ·
PERFIL"** com um cartão por assunto (imóveis, contratos, boletos, extrato, solicitar serviço, vistoria) e
a escolha de perfil na própria tela inicial. O cliente chega e já vê para onde ir.

A nossa Visão geral tinha dois atalhos ("Meus documentos", "Falar com a imobiliária"), e a troca de perfil
ficava num `<select>` no cabeçalho. Quem entra pela primeira vez não descobre o resto sem abrir o menu.

## Escopo

1. Bloco **"Acesso rápido"** com o rótulo do papel, um cartão por assunto, **por papel**.
2. Cada cartão diz **o estado do assunto**, e não só "Acessar": "1 em atraso", "Próximo vence 10/12",
   "3 arquivos". É o que a referência não faz.
3. **Escolha de perfil** na Visão geral, em botões, quando o cliente tem mais de um papel.
4. Âncoras para "Histórico de pagamentos" (Financeiro) e "Vistoria" (Documentos), para o atalho cair no
   lugar certo da página.

## Fora do escopo, por decisão

| Item | Por quê |
|---|---|
| Página nova de "Extrato" ou "Vistoria" | São trechos de Financeiro e Documentos; o atalho leva à âncora. Página nova duplicaria a regra de recorte |
| Chamado de manutenção dentro do portal | Já está fora do escopo da spec de 25/11 (Solicitações = WhatsApp e e-mail) |
| Contador de atalhos no botão de perfil ("Locatário 6") | Não diz nada ao cliente |
| Tirar o seletor do cabeçalho | Ele também serve para trocar de imóvel e aparece em todas as páginas |

## Abordagens

| Abordagem | Situação |
|---|---|
| **Função pura `acessosRapidos(detalhe, hoje)` em `shared/utils/portal-visao.ts`** monta os cartões a partir do detalhe já recortado pelo servidor; a página só desenha | **Escolhida.** Testável em Node puro, como o resto do portal, e não pede nada novo ao servidor: o detalhe já tem cobranças, repasses, situação e documentos do papel |
| Cartões fixos no template com `v-if` por papel | Descartada. Três ramos de marcação, e o texto de estado ("1 em atraso") ficaria sem teste |
| Endpoint novo de "resumo" para a tela inicial | Descartada. O layout já carrega o detalhe; outra ida ao servidor só para contar |

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| O cartão de destaque do papel (próximo aluguel, repasse ou situação) continua no topo; o cartão "Meu imóvel" do topo sai, porque virou atalho | Manter os dois | O mesmo assunto em dois cartões vizinhos |
| Vistoria só aparece se houver documento `vistoria` visível | Mostrar sempre | Atalho para uma lista vazia é pior que nenhum atalho |
| Estado em alerta (cor de perigo) só para atraso | Alerta também para "vence hoje" | O destaque do topo já mostra o vencimento; alerta demais vira ruído |
| Perfis em botões só com mais de um papel | Sempre, como na referência | Um botão só não é escolha |
| Grade `auto-fill` com mínimo de 200px, cartão baixo | 4 colunas fixas e cartões altos, como na referência | No notebook da referência a segunda linha some abaixo da dobra |
| Ícones novos `receipt` e `tool` na coleção local do Tabler | Reaproveitar `notes` para tudo | Seis cartões com o mesmo ícone deixam de servir para bater o olho |

## Fica para o construtor

Texto exato de cada linha de estado, ordem dos cartões por papel, nomes das âncoras.

## Abertura animada (pedido de 02/12, mesma conversa)

O usuário pediu uma **animação de abertura bem elaborada** na Área do Cliente. O "como" ficou comigo; o que
segue são escolhas minhas, para ele corrigir.

**Roteiro (~1,8 s, pulável a qualquer momento):** palco escuro; o traço de uma casa se desenha (telhado,
paredes, batente); a porta abre e sai luz amarela de dentro; o logo da imobiliária (ou o nome) e "Sua área do
cliente" sobem logo abaixo; a luz da porta cresce em círculo e **revela a tela** por um buraco que se
abre a partir da porta. Enquanto o buraco cresce, a Visão geral entra em cadeia: o cartão de destaque sobe e
o valor **conta de zero até o número**, os atalhos entram um a um com o ícone saltando, a coluna lateral
desliza.

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Toca uma vez por carga da página (estado em memória), e de novo depois de "Sair" e entrar | Uma vez por sessão, gravada no `sessionStorage` | A política de privacidade lista o que o site guarda no navegador; uma marca a mais pede revisão da página por um efeito visual |
| A abertura vive no layout, a entrada encadeada na Visão geral | Tudo na Visão geral | Quem abre um link direto do Financeiro também está "entrando"; a cadeia de cartões só faz sentido na tela que tem cartões |
| Palco sempre escuro, com o amarelo do /gestao | Seguir o tema claro/escuro | No escuro, um palco que acompanha o tema viraria um clarão branco; o momento é de marca, não de leitura |
| Logo sobre uma placa clara | Logo direto no palco escuro | Logo escuro com fundo transparente sumiria no preto, e o logo é de cada imobiliária |
| A tela carrega por baixo enquanto a abertura toca | Esperar a abertura terminar para buscar a locação | A animação não pode custar tempo de carregamento; ela esconde a espera em vez de somar a ela |
| `prefers-reduced-motion` não toca nada (nem a contagem) | Versão só com esmaecimento | Quem pede menos movimento quer a tela, não uma abertura mais curta |
| Botão "Pular abertura", clique e qualquer tecla encerram | Sem como pular | 1,8 s é pouco na primeira vez e muito na décima |
| O valor contado vai em `aria-hidden`, com o valor final para leitor de tela | Contar no texto lido | O leitor de tela anunciaria números intermediários |
| Rede de segurança só em CSS: se o JavaScript não subir, o palco some sozinho em 5 s | Depender do JavaScript para tirar o palco | Um erro de hidratação não pode deixar o cliente olhando um palco preto |

## Visibilidade de documento por papel (decidido em 02/12)

A revisão de segurança da branch apontou que «visível ao cliente» vale por **documento**, não por papel:
um documento liberado chega ao inquilino, ao proprietário e ao fiador da locação ao mesmo tempo. Um
contrato com o CPF de todas as partes, liberado, mostra ao fiador os dados de todos.

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| **Fica como está**: a imobiliária decide o que libera, e não libera documento com dado de terceiro que um dos papéis não deva ver | Escolher, na chave do /gestao, quais papéis veem cada documento (coluna nova e tela nova no painel) | Decisão do usuário. A regra simples é a que a equipe entende de primeira; a por papel fica para quando um caso real pedir |

Consequência: o texto de ajuda da chave «visível ao cliente» no /gestao precisa continuar dizendo que **todos
os clientes vinculados à locação** veem o documento.
