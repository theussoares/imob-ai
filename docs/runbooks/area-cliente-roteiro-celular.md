# Área do Cliente: roteiro de teste no celular

O que a demo no navegador do computador não prova: teclado, câmera, download, modo avião, texto grande
e o e-mail de verdade. Leva uns 30 minutos. Faça num iPhone (Safari) e num Android (Chrome), se tiver os
dois.

**Antes de começar**

- Use só a **imobiliária de demonstração** e uma locação de teste dela, com pessoas fictícias. Nada de
  contrato ou cliente real: os passos 4, 5 e 6 gravam no banco, que é o mesmo da produção.
- Tenha um e-mail de teste que você consiga abrir no celular, cadastrado como inquilino dessa locação.
  Ele precisa já ter conta (já ter definido senha uma vez).
- Anote cada problema com: aparelho, navegador, tela, o que fez e o que viu. Um print ajuda.

## 1. Botões que pulam ao recarregar

Em cada tela abaixo, puxe para recarregar 3 vezes e olhe a **barra do pé** e os botões
**WhatsApp / E-mail**:

| Tela | O que olhar |
| --- | --- |
| Início (inquilino, com aluguel em aberto) | A ação principal na barra do pé |
| Financeiro (inquilino, com aluguel em aberto) | A ação de pagar na barra do pé |
| Ajuda | WhatsApp e E-mail na barra do pé |
| Solicitações | WhatsApp e E-mail na barra do pé |
| Vistoria no prazo de contestação | A barra do pé, antes e depois de marcar um item para contestar |

- [ ] Nada muda de lugar depois que a tela aparece. Botões que surgem um instante depois, sem empurrar
      o resto, estão ok.
- [ ] Nenhum botão fica cortado ou tampado pela barra de abas.
- [ ] Gire o celular para o lado e volte: a barra continua inteira.

## 2. Sem conexão e sessão vencida

**Sem conexão**

1. Abra Financeiro e ligue o **modo avião**.
2. [ ] Aparece no topo «Sem conexão. Os dados podem estar desatualizados.».
3. [ ] A barra do pé some. Os botões que precisam de rede ficam apagados, com o motivo escrito perto
       deles, e um toque não faz nada pela metade.
4. Desligue o modo avião.
5. [ ] A faixa some sozinha, sem recarregar, e os botões voltam.
6. Repita em Documentos e numa Vistoria.

**Sessão vencida**

1. Entre na Área do Cliente e deixe uma tela aberta (por exemplo, Documentos).
2. Em **outra aba do mesmo navegador**, abra a Área do Cliente e toque em «Sair».
3. Volte à primeira aba e toque em outra aba da barra de baixo (por exemplo, Financeiro).
4. [ ] Cai na tela de login, sem tela quebrada nem erro solto no caminho.
5. Entre de novo.
6. [ ] Você chega à tela que tocou no passo 3, não à Início.

Sair em outra aba apaga a sessão das duas abas de uma vez, então a navegação já vai direto para o
login. A faixa «Sua sessão expirou… Entrar de novo» é outro caminho: aparece quando o servidor recusa
um token vencido no meio do uso, e esse caso não dá para provocar com segurança no celular (o teste
de unidade cobre só o reconhecimento do 401, em `test/shared/session-error.test.ts`). Se ela aparecer aqui, anote também.

## 3. Texto a 200%

- **iPhone:** no Safari, toque em «aA» na barra de endereço e aumente até **200%**.
- **Android:** no Chrome, vá em Configurações > Acessibilidade > Dimensionamento de texto e escolha
  **200%**.

Passe por Início, Financeiro, Meu imóvel, Documentos, Vistorias, Solicitações e Ajuda. Abra também o
sino e a troca de contrato.

- [ ] Nenhuma tela rola para o lado.
- [ ] Nenhum texto fica cortado ou escondido atrás da barra do pé.
- [ ] Os botões continuam tocáveis, e o texto deles não vaza.
- [ ] As folhas (sino, troca de contrato, comprovante) rolam até o fim e fecham.
- [ ] **Só no Android:** no topo, o papel («· Inquilino») fica dentro do botão de trocar contrato e
      não aparece entre o sino e o avatar. O ajuste de tela estreita depende da largura da tela, e o
      Dimensionamento de texto do Chrome aumenta a letra sem estreitar a tela; se vazar, anote com print.

Volte o texto para 100% ao terminar.

## 4. Link do e-mail de acesso (D12)

O e-mail de acesso liberado, para quem já tem conta, traz um link que já abre no contrato e no papel
certos.

1. Saia da Área do Cliente no celular.
2. No `/gestao` da imobiliária de demonstração, libere o acesso do inquilino de teste a uma **segunda**
   locação de teste.
3. No celular, abra o e-mail e toque no link.
4. [ ] Cai no login. Depois de entrar, abre a **Início dessa segunda locação**, como inquilino. Não deve
       abrir a primeira locação nem a lista de contratos.
5. Toque no link de novo, já com a sessão aberta.
6. [ ] Abre direto na mesma locação, sem pedir login.

## 5. Baixar documento

1. Entre em Documentos e toque em «Baixar» num PDF.
2. [ ] O botão mostra que está carregando e não aceita um segundo toque.
3. [ ] O PDF abre (iPhone: na visualização do Safari; Android: na pasta Downloads ou no leitor de
       PDF) e é o documento certo.
4. [ ] Ao voltar, a Área do Cliente continua na mesma tela, com a sessão aberta.
5. Com o modo avião ligado, toque em «Baixar».
6. [ ] O botão fica apagado, com o motivo escrito perto dele, em vez de girar sem fim.

## 6. Enviar foto na vistoria

Use uma vistoria de teste que ainda esteja no prazo de contestação.

1. Abra a vistoria como inquilino e toque em «Contestar» num item.
2. Toque para anexar uma foto e escolha a **câmera**. Tire uma foto.
3. [ ] A miniatura aparece no item e o envio termina sem erro.
4. Anexe mais uma, agora da **galeria**.
5. [ ] As duas aparecem, na ordem em que foram anexadas.
6. Faça a mesma coisa em Problemas no imóvel (relatar um problema com foto).
7. [ ] Uma foto grande (tirada na câmera traseira, sem recorte) também sobe.
8. No modo avião, tente anexar.
9. [ ] Aparece o motivo, e a foto não some sem aviso.

Ao terminar, anote a locação e a vistoria usadas, para limpar os dados de teste depois.
