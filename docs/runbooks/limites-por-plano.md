# Limites por plano: aplicar, conferir e ligar

Spec: `docs/superpowers/specs/2026-12-22-limites-por-plano-design.md` · Migration: `0084_limites_por_plano.sql`.

**Em produção desde 2026-12-29**, ligada só na `demo`, no plano `imobiliaria`. As outras imobiliárias não têm linha em
`tenant_planos` nem a flag, então seguem sem limite.

Desenvolvimento e produção dividem o banco. A 0084 não registra plano nem liga a flag: aplicá-la não bloqueia
ninguém. A trava só vale com as **duas** coisas, linha em `tenant_planos` e flag `limites`.

## 1. Testar num banco que não seja o de produção

Feito em 2026-12-22 num Postgres 17 local, em Docker, montado a partir das migrations e com as mesmas tabelas e
colunas de produção. A 0084 rodou duas vezes seguidas, e o rollback e a reaplicação também passaram. Com 20 conexões
disputando 3 vagas entraram 3, em imóveis, usuários e contratos; sem a fila entraram as 20. Não foram comparados com
produção as policies, os grants, os índices nem os triggers.

Desde 2026-12-29 a homologação (`docs/runbooks/homologacao-docker.md`) compara tudo isso, e `pnpm hmg subir` já
deixa a `hmg-corretor` pronta para o roteiro. Nela, a 0084 aplicou duas vezes, e com duas publicações simultâneas na
última vaga entrou uma só. Se a 0084 mudar, repita o roteiro abaixo.

Prepare uma imobiliária de teste no Corretor com 29 imóveis ativos e dois rascunhos, com a flag ligada. Depois,
em duas sessões:

| Sessão 1 | Sessão 2 |
|---|---|
| `begin;` | |
| `update properties set status = 'active' where id = '<rascunho 1>';` | |
| | `update properties set status = 'active' where id = '<rascunho 2>';` (fica esperando) |
| `commit;` | recebe o erro `LP001`, com `uso` 30 e `limite` 30 |

Se a sessão 2 não esperar, ou publicar o 31º imóvel, a trava está furada: não ligue a flag. Repita com uma segunda
imobiliária na sessão 2: ela não pode esperar.

Confira também, com a flag ligada e a imobiliária no limite:

- Usuário logado que não é membro dela tenta inserir imóvel com o `tenant_id` dela pela API: recebe o erro da RLS, sem plano nem uso.
- Contrato isento (o imóvel tem locação `Ativa` no gestão) trocado para outro imóvel: recusado.
- Proposta de locação criada ou avançada sem virar `Ativa`: aceita, e o uso não muda. Ao virar `Ativa`: recusada.
- Contrato `ativo` do `/admin` num imóvel cuja proposta vira `Ativa` no gestão: aceito, o uso não muda.
- Contrato que já conta trocado de imóvel: aceito.
- Membro de duas imobiliárias que troca o `tenant_id` de um imóvel ativo, ou de um contrato ativo, para a que está no limite: recusado.
- Excluir um imóvel com contrato e locação: aceito.

## 2. Registrar um plano

```sql
insert into tenant_planos (tenant_id, plano, pacotes_imoveis, usuarios_extras)
select id, 'essencial', 0, 0 from tenants where slug = '<slug>'
on conflict (tenant_id) do update
  set plano = excluded.plano, pacotes_imoveis = excluded.pacotes_imoveis, usuarios_extras = excluded.usuarios_extras;
```

`imoveis_max`, `usuarios_max` e `contratos_max` guardam o limite combinado e substituem o do plano com os adicionais.

**Há cliente sem limite, por decisão do dono.** A lista não fica aqui porque o repositório é público: confirme com o
dono antes de registrar o plano de quem já era cliente em 2026-12-22. Quem não tem limite fica sem linha nesta tabela,
ou com `sob_medida` e os três máximos vazios, nunca com número.

## 3. Conferir o uso antes de ligar (só leitura)

```sql
select t.slug, u.recurso, u.plano, u.uso, u.limite, u.uso >= u.limite as recusaria_o_proximo
  from tenants t
  join tenant_planos p on p.tenant_id = t.id
  cross join lateral uso_do_plano(t.id) u
 order by t.slug, u.recurso;
```

Se `recusaria_o_proximo` vier verdadeiro, avise o cliente antes. Nada dele é despublicado, mas o próximo item será recusado.

## 4. Ligar e desligar

```sql
insert into tenant_features (tenant_id, feature, enabled)
select id, 'limites', true from tenants where slug = '<slug>'
on conflict (tenant_id, feature) do update set enabled = excluded.enabled;
```

Para desligar, `enabled = false` e `grace_until = null`: vale na gravação seguinte. Comece pela demo.

## Cuidado com outras branches

A 0084 acrescenta `limites` à lista de flags que estiver no banco. A `0081_classificados.sql`, de outra branch,
reescreve a lista por extenso, sem `limites`. Se for aplicada **depois** da 0084, falha se já houver linha com a
flag, ou a remove da lista. Acrescente `limites` a ela antes de aplicar.
