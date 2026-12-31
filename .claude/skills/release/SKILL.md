---
name: release
description: Leva para produção só o que o dono escolheu — branch a partir da main, cherry-pick, testes, PR, tag de versão. Use quando pedirem para subir, publicar, lançar, fazer release ou levar algo para a main.
---

# Release

Produção só muda quando sobe uma **tag de versão**. A `main` guarda o que está
aprovado e não publica nada. Isto roda numa conversa com o dono, nunca numa rodada
agendada: são dois oks dele, um para a `main` e outro para a tag.

## 1. Escolha o que sobe

O que está na `develop` e ainda não na `main`:

```bash
git fetch origin main develop
git log --cherry-pick --right-only --no-merges --reverse --format='%h %s' origin/main...origin/develop
```

A lista compara o conteúdo: commit que entrou com conflito resolvido aparece de
novo. Na dúvida, procure o número do PR no `git log origin/main`.

Diga ao dono, antes de montar, o que cada item pedido traz junto: dependência de
outro commit, migration que ainda não está em produção, cliente que vê a mudança
na hora por já ter a flag ligada.

## 2. Monte a branch

```bash
git switch -c release/1.2.0 origin/main
git cherry-pick -x <commit> [commit...]   # na ordem em que entraram na develop
```

`-x` anota de onde o commit veio. Conflito: resolva mantendo só o que foi pedido, e
conte no PR o que decidiu. Se a solução exigir trazer outro commit, pergunte.

Suba a versão no `package.json`, num commit próprio, pelo SemVer: o último número para
correção, o do meio para recurso novo, o primeiro para mudança que quebra algo de quem
já usa. Sem isso a tag é recusada. Sessão que só pode empurrar
para uma branch usa essa branch, recriada a partir da `main`.

## 3. Teste e abra o PR para a `main`

Skill `verify` inteira **nesta branch**: a combinação que sobe nunca rodou junta na
`develop`. PR pelo modelo, com a lista do que entra, prints e vídeo do que muda tela,
e o `verificador`. Se o conflito mexeu em código, também o `revisor-codigo`.

Migration pendente é aplicada **antes** da tag, com ok próprio.

Com o ok do dono, **merge comum, sem squash**: o squash juntaria os commits num só, e
a lista do passo 1 deixaria de reconhecer o que já subiu.

## 4. Publique pela tag

O segundo ok é o dono criar a tag. Sessão na nuvem não consegue: o GitHub recusa tag
vinda dela, e não procure outro caminho. Mande o link pronto, ele clica em **Publish
release**:

`https://github.com/theussoares/imob-ai/releases/new?tag=v1.2.0&target=main&title=v1.2.0`

Até ele publicar, nada mais entra na `main`: o link usa o último commit dela.

O `release.yml` confere a tag, roda o CI de novo e leva o conteúdo dela para a
branch `producao`; a Vercel publica. Acompanhe até o deploy ficar pronto e abra o site de um
cliente e o `/gestao`: o rodapé mostra a versão. Só então diga que está no ar.

Nunca empurre para a `producao` à mão, nem mova ou apague tag publicada.

Urgência e volta atrás: `docs/runbooks/release.md`.
