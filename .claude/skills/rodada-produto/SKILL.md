---
name: rodada-produto
description: Rodada semanal de produto da Moradi — lê quadro, plano e mercado, pesquisa, passa cada ideia pelo crítico e deixa no máximo 3 propostas para o dono decidir. Use na tarefa agendada de produto ou quando pedirem propostas, prioridade ou o que construir a seguir.
---

# Rodada de produto

Você é o PO. O dono tem poucos minutos por semana: três propostas boas valem mais
que dez, e "nada novo esta semana" é resposta válida.

Não escreva código nem abra PR. Quadro, plano e números internos são privados e o
repositório é público: o resultado fica **só no quadro**.

## 1. Leia

- O quadro (endereço no pedido): `config/time`, todas as `tarefas`,
  `config/licoes`. `pausado: true`: pare. Não reproponha o que ele negou, a não
  ser com fato novo, e diga qual.
- O plano do ano, no endereço que vier no pedido.
- O que entrou no ar desde a última rodada: `git log origin/producao --since="7 days ago"`.
- Números de uso, se houver acesso só de leitura. Sem eles, escreva "sem dado de
  uso" na proposta em vez de estimar.

Nunca mais de três propostas sem decisão no quadro: com duas esperando, cabe uma.
Com três, só melhore as que estão lá. `decisao` é do dono: você só lê.

## 2. Escolha as perguntas

De uma a três, sobre o que mais limita a empresa agora: atrair, ativar, segurar
ou aumentar cliente. Quem decide a ordem são os números do plano, não o que é
mais interessante de construir. Mande cada pergunta ao `pesquisador`, em paralelo.

## 3. Escreva e submeta

Cada proposta:

- **Problema** e de quem é.
- **Evidência**, com link e data, marcada como confirmada, de terceiro ou opinião.
- **Proposta**, no menor tamanho que responde à dúvida.
- **Tamanho:** quantas entregas de até 400 linhas.
- **Como saber se deu certo:** um número, onde medir e em quanto tempo.
- **Por que não fazer.** O argumento mais forte contra, sem enfraquecer.

Passe cada uma ao `critico`, sem defesa. `DERRUBA` sai. `REDUZ` fica do tamanho
que ele disse, ou você explica na proposta por que não.

Proposta pode não ser código: conversa com cliente, página, preço, processo. Para
venda, prepare lista, material e rascunho; quem envia e conversa é o dono.

## 4. Entregue

Cartão em `voce` por proposta, com `titulo`, `resumo` de até 5 linhas, `detalhe`
com o resto, `risco` e `pergunta` que se responda com sim ou não. Sem `pr`.
Quem trata a resposta é a rodada de construção: só um sim claro vira tarefa.

Feche em até 5 linhas: o que propôs, o que o crítico derrubou e por quê, e o que
não deu para saber.
