# Proteção da `main`

A `main` é de onde sai toda versão publicada (`docs/runbooks/release.md`). Esta regra faz o GitHub recusar push direto,
push forçado e merge com o check `CI` vermelho ou ausente. Quem liga é o dono.

1. **Settings → Rules → Rulesets → New ruleset → Import a ruleset.**
2. Escolha `.github/ruleset-main.json`, confira e clique em **Create**.

Não ative a regra antiga `imob-ai`, que está desligada: ela vale para todas as
branches e proíbe criar e atualizar qualquer uma.

Não há exigência de aprovação de outra pessoa (`required_approving_review_count: 0`)
porque o GitHub não deixa o autor aprovar o próprio PR, e os PRs dos agents saem
na conta do dono: exigir uma aprovação travaria todos. A aprovação é o merge.

Emergência com o CI fora do ar: na mesma tela, mude para **Disabled**, faça o
merge e ligue de novo.
