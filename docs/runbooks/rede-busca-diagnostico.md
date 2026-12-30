# Rede Busca: diagnosticar um erro do uso real

**Testes contra a API real não são feitos.** Cada consulta com código 0 é cobrada da
imobiliária, mesmo quando o documento se repete. Por isso testes de fluxo e no navegador
usam só mock: no Vitest, `consultarRedeBusca` mockado; no navegador, o modo demo
(`MockGestaoRepository`) ou um tenant sem login da Rede Busca. O primeiro contato real é o
uso da imobiliária, e um erro ali precisa ser entendido **sem reproduzir**. Esta página diz
onde está cada pedaço.

Enquanto a documentação do WS v1.00 não chega, o endereço, os campos do POST, o formato do
XML e o código de credencial inválida são **provisórios** (procure `PENDENTE` em
`server/services/consulta/rede-busca.ts`). O erro mais provável no primeiro uso é a resposta
vir num formato que o parser não reconhece: código `-1`, «formato inesperado». Essa linha
fica com `faturavel = 'indefinido'`, não `'nao'`: com o esquema provisório, o mais provável é
uma consulta concluída (e cobrada) num formato diferente.

## 1. O que a imobiliária viu

A tela mostra o código da consulta (`C-NNNN`) e a mensagem. Peça o código e a hora.

## 2. Log da Vercel

Filtre pelo evento. Nenhum deles leva senha, documento, XML ou corpo do POST.

| Evento | Quando | Campos |
|---|---|---|
| `rede_busca.retorno` | a Rede Busca respondeu, mas não com código 0 nem 811/855/899 | `tenantId`, `consultaId`, `produto`, `codigo`, `http`, `contentType`, `bytes`, `duracaoMs`, `mensagem` (sem CPF/CNPJ), `formato: 'inesperado'` quando o parser não reconheceu |
| `rede_busca.nao_concluida` | timeout (30 s) ou falha de rede, **sem resposta** | `tenantId`, `consultaId`, `produto`, `motivo` (`timeout`/`rede`), `erro` (tipo), `causa` (ECONNRESET, UND_ERR_CONNECT_TIMEOUT…), `duracaoMs` |
| `gestao.consulta_finalizar_falhou` | a Rede Busca respondeu e o banco recusou o resultado. A linha vira `status = 'erro'` com a cobrança, o código e o XML cifrado | `tenantId`, `consultaId`, `produto`, `status`, `codigo`, `faturavel`, `xmlGuardado` (se essa segunda gravação deu certo), `reason` (mensagem do Postgres) |
| `cofre.chave_ausente` | falta `NUXT_CONSULTA_ENCRYPTION_KEY` | `cofre` |
| `gestao.consulta_retencao_falhou` | o expurgo de 6 meses do cron falhou | `reason` |

## 3. A linha da consulta

```sql
select id, quando, produto, status, codigo_retorno, mensagem_retorno, faturavel, xml_cifrado
from gestao_consultas
where tenant_id = '<tenant>' and id = 'C-NNNN';
```

`faturavel = 'indefinido'` quer dizer «pode ter sido cobrada»: confira na fatura da Rede Busca
antes de orientar uma nova consulta.

## 4. A resposta bruta

`xml_cifrado` guarda **tudo** o que a Rede Busca devolveu, inclusive HTML de erro ou resposta
fora do formato. Abra na sua máquina:

```bash
NUXT_CONSULTA_ENCRYPTION_KEY=<chave de produção> node scripts/consulta-resposta.mjs 'v1:...'
```

A saída tem o documento inteiro e o resultado de crédito. **Não cole em ticket, chat ou PR**:
copie só a estrutura (nomes das tags, código, mensagem) e troque os dados por `***`. Não há
resposta bruta quando o evento é `nao_concluida`, porque nada voltou.

## 5. Corrigir

Se o formato divergir do provisório, ajuste o parser e as fixtures de
`test/fixtures/rede-busca/` com a estrutura anonimizada. Teste com mock, nunca chamando a
API real.
