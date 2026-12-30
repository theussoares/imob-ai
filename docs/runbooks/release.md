# Release

A `main` não publica. Publica a tag `vX.Y.Z`, que aponta a branch `producao` para o
commit dela (`.github/workflows/release.yml`), e a Vercel publica a `producao`. O passo
a passo está na skill `release`.

## Ligar (uma vez)

Nesta ordem. Trocada, a Vercel fica sem branch de produção para acompanhar:

1. O `release.yml` já está na `main`: a tag roda a versão do arquivo que está no commit dela.
2. Criar a branch `producao` no commit que está no ar.
3. Vercel → projeto → **Settings → Environments → Production → Branch Tracking**:
   trocar `main` por `producao`.
4. Conferir: um commit novo na `main` aparece na Vercel como *Preview*, e o site dos
   clientes continua no deploy anterior.

Antes do passo 3, chegar na `main` ainda publica. `dev.usemoradi.com.br` não muda:
segue a `develop`.

## Urgência

Defeito em cliente no ar que não pode esperar o caminho normal, com ok do dono:

1. Branch a partir da **última tag**, só com a correção e o último número da versão a mais.
2. Tag `vX.Y.Z-urgente` nela. Publica sem estar na `main` e **sem o CI**: rode
   `pnpm verify typecheck test` antes.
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
| CI de novo na tag | Confiar no CI do PR | A `main` pode ter andado entre o CI e o merge |
| Merge comum na `main` | Squash, como na `develop` | Com squash, não dá para listar o que ainda falta subir |
| `-urgente` no nome da tag | Desligar a regra na hora | A exceção fica visível no histórico e no nome da versão |
