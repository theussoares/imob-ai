# Release

A `main` não publica. Publica a tag `vX.Y.Z`, que leva o conteúdo dela para a
branch `producao` num commit novo (`.github/workflows/release.yml`), e a Vercel publica a
`producao`. O passo a passo está na skill `release`.

## Ligar (uma vez)

Nesta ordem. Trocada, a Vercel fica sem branch de produção para acompanhar:

1. O `release.yml` já está na `main`: a tag roda a versão do arquivo que está no commit dela.
2. Criar a branch `producao` a partir do que está no ar, com um commit vazio por cima:
   a Vercel ignora commit que já montou, e não deixa escolher branch sem deploy.
3. Vercel → projeto → **Settings → Environments → Production → Branch Tracking**:
   trocar `main` por `producao`.
4. Conferir: um commit novo na `main` aparece na Vercel como *Preview*, e o site dos
   clientes continua no deploy anterior.
5. Acompanhar a primeira tag até o site mostrar a versão nova: Actions verde só prova
   que a `producao` andou, não que a Vercel publicou.

Antes do passo 3, chegar na `main` ainda publica. `dev.usemoradi.com.br` não muda:
segue a `develop`.

## Urgência

Defeito em cliente no ar que não pode esperar o caminho normal, com ok do dono:

1. Branch a partir de **`origin/producao`**, só com a correção e a versão subida. Não
   parta da última tag: ela pode ter sido reprovada pelo CI e nunca ter ido ao ar.
   Depois de um Instant Rollback, parta do commit do deploy ativo na Vercel, com
   versão maior que a da `producao`.
2. Tag `vX.Y.Z+urgente` nela. Publica sem estar na `main` e **sem o CI**: rode
   `pnpm verify typecheck test` antes. Há release rodando? Cancele no GitHub, em Actions:
   a urgente espera na mesma fila.
3. No mesmo dia, PR da correção para a `main` e para a `develop`. Sem isso, a próxima
   versão traz o defeito de volta.

## Voltar atrás

Vercel → **Deployments** → o deploy anterior → **Instant Rollback**. Leva segundos e
não refaz o build. Migration não volta junto.

Depois de um rollback a Vercel **para de publicar sozinha**: a tag seguinte monta o
deploy e ele não vai ao ar até alguém clicar em **Promote** nele.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Branch `producao` movida pela tag | Publicar pelo CLI da Vercel no GitHub Actions | Também é comum, mas pede um token da conta da Vercel para guardar e renovar, e tira o build de lá. Se um dia o build precisar sair da Vercel, é o caminho |
| Branch `producao` movida pela tag | Deixar a `main` montar e promover à mão na Vercel | A versão no ar dependeria de um clique que não fica no git |
| Commit novo na `producao` | Apontar a branch para o commit da tag | A Vercel ignora commit que já montou como preview da `main`: ficaria tudo verde e nada no ar |
| CI de novo na tag | Confiar no CI do PR | A `main` pode ter andado entre o CI e o merge |
| Merge comum na `main` | Squash, como na `develop` | Com squash, não dá para listar o que ainda falta subir |
| `+urgente` no nome da tag | Desligar a regra na hora | A exceção fica visível no histórico e no nome da versão |
