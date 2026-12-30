---
name: verify
description: Valida uma mudança do imob-ai antes de virar PR ou de ser dada por pronta — roda o pnpm verify na homologação em Docker, confere a mudança em uso e monta a evidência. Use ao terminar qualquer alteração de código, antes de abrir PR e quando pedirem para testar ou verificar.
---

# Verify

Verde quer dizer que rodou agora, nesta árvore. Etapa que não rodou se declara
como não rodada, com o motivo.

## 1. Rode

| Mudança | Comando |
|---|---|
| Só documentação | nenhum; diga isso no PR |
| Durante o trabalho | `pnpm verify typecheck test` |
| Antes do PR | `pnpm verify` |

As etapas `e2e` e `build` precisam de Docker e **remontam a homologação**: o que
estiver gravado nela some. Feche o `pnpm hmg:dev` antes; a porta 3100 ocupada
faz o E2E falhar.

Falhou: leia `.verify/<etapa>.log` e corrija a causa. Não pule, não desligue e
não afrouxe o teste. Falha que já existia na `develop` vai no PR como tal, com a
prova de que ela acontece lá.

## 2. Use o que mudou

Teste verde não prova que a tela funciona. Com `pnpm hmg:dev`, faça no navegador
o caminho que a mudança afeta, em `http://localhost:3100/?tenant=<slug>`:

- o caminho normal e pelo menos um que deve ser recusado;
- mudança que depende de plano: em `hmg-corretor` (na borda do limite) e em `demo`;
- tela pública: também na largura de celular.

Contas e imobiliárias estão em `docs/runbooks/homologacao-docker.md`.

**Nunca** use o `.env` comum, o preview da Vercel nem `dev.usemoradi.com.br`
para isso: os três falam com o banco dos clientes. Consulta cadastral (Rede
Busca) é sempre com mock.

## 3. Monte a evidência

No PR, pelo modelo de `.github/pull_request_template.md`: a tabela que o
`pnpm verify` imprime, prints e vídeo quando há tela, e o que não foi
verificado.

**Tela nova ou alterada leva prints e vídeo**, no celular e no computador. O dono
aprova pelo celular, sem abrir o código: é ali que ele vê o que vai entrar.
Escreva o roteiro do caminho principal numa pasta temporária (o formato está no
topo de `hmg/gravar.mjs`), com o `hmg:dev` no ar:

```bash
pnpm hmg:gravar <slug> <roteiro.mjs>   # .verify/evidencia/
pnpm hmg:gravar --publicar             # guarda na branch e imprime o texto do PR
```

Olhe os prints e o vídeo antes de publicar: o repositório é público, e dado que
não devia aparecer fica no histórico do PR. Resposta simulada (IA, consulta) é
dita no PR ao lado do vídeo. A tela mudou depois: grave e publique de novo.
Publicar cria commits, então vem **antes** dos revisores. PR sem tela escreve
"Não muda tela" na evidência.

Depois, passe o PR ao agent `verificador`. Se o diff toca `server/repositories`,
`server/api`, `server/mappers` ou `supabase/migrations`, também ao
`tenant-security-reviewer`.
