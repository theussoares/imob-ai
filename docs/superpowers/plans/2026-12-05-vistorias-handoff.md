# Vistorias: passagem de bastão (05/12/2026)

Documento para quem continua o módulo de vistorias a partir daqui, em outra conta ou sessão. Tudo o que
importa está no repositório; esta nota só diz onde está cada coisa e o que falta.

## Onde estamos

- **Código na `main`.** O módulo inteiro entrou no PR 161 (squash `0a463d6`, 03/12): laudo no `/gestao`,
  app de campo (PWA com fila offline), ciência do inquilino na Área do Cliente, aceite por decurso de 5 dias
  no cron diário, relato de problema no imóvel e expurgo de 5 anos.
- **Banco de produção.** Migrations `0067_gestao_vistorias.sql` e `0068_gestao_vistoria_eventos_expurgo.sql`
  aplicadas e conferidas: bucket `gestao-vistorias` privado, 50 MB, JPEG/WebP/MP4/MOV, sem policies (só a
  service_role acessa, com link assinado de 60 s); check `gestao_members_perfil_check` já aceita
  `vistoriador`; `tenant_features_feature_check` aceita `vistorias`.
- **Flag.** `vistorias` ligada **só no tenant de demonstração**. Develop e produção dividem o banco, então
  nenhum cliente vê o módulo até alguém ligar a flag dele.
- **Landing.** PR 163 (seção de gestão com prints) também já está na `main`. A vistoria segue como
  «em breve» na página de preços.

## Decisões tomadas depois da spec

Já refletidas em `docs/superpowers/specs/2026-12-02-vistorias-design.md`:

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| A partir de `em_revisao`, ninguém edita o laudo nem envia foto: a imobiliária só publica, devolve com motivo ou reatribui. Depois de publicado, só adendo ou nova vistoria vinculada (03/12) | Imobiliária editando o laudo na revisão (primeira versão da spec) | O laudo publicado tem de ser o que foi constatado no imóvel; mudança só com rastro (devolução, adendo, nova vistoria) |
| Fotos repetidas num item da contestação são deduplicadas, não recusadas | Recusar o pedido | A tela reenvia a fila e pode mandar o mesmo id duas vezes sem culpa do inquilino |

A trava de revisão vale em quatro lugares, que precisam andar juntos se a regra mudar:
`layers/gestao/domain/vistoria-estados.ts` (`podeGravarLaudo`), `server/utils/gestao-vistoria-midias.ts`
(`EDITAVEIS` e `direitoDeEnvio`), o trigger `gestao_vistoria_midias_trava_item` da 0067 e o
`MockGestaoRepository` (demo).

## O que falta

Em ordem:

1. **Login no `/gestao` da demo.** Não há tela para o primeiro Dono: o convite é inserido à mão, conforme
   `docs/runbooks/gestao-backend-go-live.md`, seção 5 («Primeiro Dono»). O hash do convite usa o
   `NUXT_GESTAO_OTP_PEPPER` de produção (está na Vercel); o login também exige o código por e-mail. Confira
   que a flag `gestao` está ligada na demo (seção 6 do mesmo runbook). Com o Dono logado, os demais usuários
   (um vistoriador de teste, por exemplo) entram pela tela **Usuários**.
2. **Limite global do Storage.** Em Supabase › Storage › Settings, o limite global de arquivo não pode ser
   menor que 50 MB; se for, vídeos perto de 60 s são recusados mesmo com o bucket em 50 MB.
3. **Fluxo completo na demo, com login de verdade.** Criar e atribuir a vistoria → vistoriador preenche e
   fotografa → enviar para revisão (conferir que trava) → publicar (e-mail ao inquilino) → no portal: aceite,
   contestação, «O laudo foi corrigido» (adendo), comparação da saída com a entrada e «Problemas no imóvel».
4. **Teste em aparelho de verdade** (Android e iPhone): instalar o app pelo ícone, fotografar em modo avião e
   ver as fotos subirem quando a rede volta. Nunca foi feito; o e2e também nunca rodou, porque escreve no
   banco compartilhado de produção (rodar só com autorização).
5. **Jurídico antes da primeira vistoria publicada de um cliente.** Cláusula de contrato com a ciência pela
   plataforma, os 5 dias corridos com o silêncio valendo como aceite e a guarda de 5 anos.
6. **Ligar a flag para o primeiro cliente**, só depois dos itens 3 a 5.

## Pontos conhecidos, deixados de propósito

Registrados na revisão do PR 161; nenhum bloqueia o uso:

- `server/utils/portal-vistorias.ts` (`registrarOcorrencia`): o limite diário de relatos é lido e depois
  inserido; duas requisições no mesmo instante passam uma a mais. Fechar exige constraint ou RPC (migration).
- `server/utils/gestao-vistoria-midias.ts` (`conferirObjeto`): o arquivo inteiro (até 50 MB) fica em memória
  para o hash. O cliente do storage já devolve o arquivo inteiro; streaming só ajuda trocando o download.
- Fora do escopo desde a spec: foto nova no adendo, fotos da entrada e da saída lado a lado na comparação, e
  duas gravações em sequência que ficam inconsistentes se a segunda falhar (evento depois do estado).

## Onde ler

- Spec: `docs/superpowers/specs/2026-12-02-vistorias-design.md`
- Plano (24 tasks, 6 fases): `docs/superpowers/plans/2026-12-02-vistorias.md`
- Go-live do `/gestao` e primeiro Dono: `docs/runbooks/gestao-backend-go-live.md`
- Rollbacks das migrations: `supabase/migrations/rollback/`

## Regras da casa que valem aqui

- `pnpm typecheck && pnpm test` antes de dar qualquer coisa por pronta.
- Migration só aplicada pelo dono do projeto (aqui não há CLI nem acesso ao banco).
- Tudo novo vai à produção atrás de `tenant_features`; só a demo vê.
- PR direto para a `main` (squash).
- Nada de dado pessoal, nome de cliente ou preço em spec, commit ou PR.
