# Homologação em Docker

Um Supabase descartável na sua máquina (ou na nuvem, ou no CI), com a mesma
estrutura da produção e nenhum dado dela. É onde teste automático e agent podem
gravar. O `.env` comum e o preview da Vercel continuam no banco dos clientes.

Precisa só de Docker ligado e Node 22. O `hmg:gravar` pede também o `ffmpeg`.

## Uso

| Comando | O que faz |
|---|---|
| `pnpm hmg subir` | Sobe, confere contra o retrato da produção, aplica as migrations pendentes, semeia e grava `.env.hmg` |
| `pnpm hmg:dev` | App em `http://localhost:3100`, ligado nesse banco |
| `pnpm hmg:ver demo / /admin` | Com o app no ar: print no celular e no computador em `.verify/telas/`, e o que está fora do lugar |
| `pnpm hmg:gravar demo roteiro.mjs` | Com o app no ar: prints e vídeo de um caminho, em `.verify/evidencia/`. `--publicar` os leva para o PR |
| `pnpm test:e2e` | E2E nesse banco. Recusa qualquer endereço que não seja local |
| `pnpm hmg zerar` | Remonta do início. Use depois de criar ou mudar uma migration |
| `pnpm hmg derrubar` | Desliga e apaga tudo |

Imobiliárias, em `http://localhost:3100/?tenant=<slug>`: `demo` (sem plano),
`hmg-corretor` (29 de 30 imóveis, dois rascunhos), `hmg-essencial` e
`hmg-imobiliaria`. No `/admin` e no `/gestao`: `admin@<slug>.invalid`, senha `homologacao-local`.

E-mail, IA, captcha e pagamento ficam desligados. Como o código do `/gestao` vai
por e-mail, aqui o login entra direto com a senha. Isso só vale no servidor de
desenvolvimento ligado a um banco local (`server/utils/gestao-homologacao.ts`);
o build de produção não contém o atalho.

O E2E abre o `/gestao` em modo demonstração, com servidor próprio: feche o
`pnpm hmg:dev` antes de rodá-lo.

## De onde vem a estrutura

A pasta de migrations não reproduz a produção (`supabase/migrations/README.md`).
Então o banco nasce de `hmg/estrutura.sql`, um retrato, e a cada montagem é
comparado objeto por objeto com `hmg/producao.json`: colunas, constraints,
índices, triggers, RLS, grants, funções, enums, buckets e policies do Storage.
Diferença interrompe a montagem.

Em 2026-12-29, as migrations da pasta deixavam de fora, em relação à produção:

- `tenants.instagram`, `website` e `alternate_names`, o índice
  `idx_brokers_tenant` e o trigger `trg_brokers_updated`, criados direto no banco;
- `0072_bairros_canonicos`, `0073_site_premium` e `0074_site_tema`, aplicadas a
  partir da branch `claude/olmi-imoveis-seo-ui-4xohfo`, que não foi mesclada. O SQL
  delas agora está em `supabase/migrations/aplicadas-em-producao/`.

O cron de imagens órfãs não entra no retrato: ele chama a produção por URL fixa.

## Migration nova

1. Crie em `supabase/migrations/` e rode `pnpm hmg zerar`. Ela é aplicada duas
   vezes por cima do retrato; se não for idempotente, falha aqui.
2. Teste. Aplicar em produção é decisão do dono, à parte do merge.
3. **Depois de aplicada em produção**, rode `hmg/impressao.sql` lá (só leitura:
   SQL Editor ou MCP), salve o JSON num arquivo e:

   ```bash
   pnpm hmg retrato impressao-producao.json
   ```

   Ele só grava se retrato + pendentes derem exatamente a produção. Commite
   `estrutura.sql`, `producao.json` e `aplicadas.txt` juntos.

   Com mais de uma pendente e só parte aplicada, o comando recusa: mova antes as
   não aplicadas para fora da pasta e devolva depois.

Para saber se alguém mudou a produção por fora, com o mesmo JSON:

```bash
pnpm hmg conferir impressao-producao.json
```

## Problemas

- **"O Docker não está rodando"**: abra o Docker Desktop.
- **Porta ocupada**: 54321, 54322 e 54324 são do Supabase; 3100 é do app.
- **"Recusado: SUPABASE_URL aponta para..."**: o terminal exporta a URL de
  produção. Abra outro terminal, ou `unset SUPABASE_URL`.
