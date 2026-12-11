# Site premium da OLMI (fase 2 do SEO local)

Spec: `docs/superpowers/specs/2026-12-11-seo-local-olmi-fase2-design.md`.

Develop e produção dividem o banco: tudo aqui vale para o site no ar.

## 0. Ordem de deploy (obrigatória)

1. Aplicar `supabase/migrations/0072_bairros_canonicos.sql` e `0073_site_premium.sql`.
2. Só depois subir o código desta branch.

A 0073 é pré-requisito duro: o código lê `tenants.premium_site` na resolução de
tenant. Sem a coluna e o grant, **todo site de todo cliente cai** com
`permission denied`. A 0072 falha aberta (só loga), mas vai junto.

## 1. Ligar as seções contratadas

Uma linha por seção, vendidas avulsas:

| Seção | Recurso |
| --- | --- |
| Página Minha Casa Minha Vida | `mcmv` |
| Avaliações de clientes | `avaliacoes` |
| Chamada do corretor na home | `corretor_home` |
| Guia de bairro e categoria | `guia_bairros` |

```sql
insert into public.tenant_features (tenant_id, feature, enabled, notes)
select t.id, f.feature, true, 'Fase 2 SEO local (11/12)'
from public.tenants t
cross join (values ('mcmv'), ('avaliacoes'), ('corretor_home'), ('guia_bairros')) as f(feature)
where t.slug = 'olmi'
on conflict (tenant_id, feature) do update set enabled = true;
```

Tire da lista o que não foi contratado. Depois disso a tela **Painel → Site
premium** aparece para a equipe da OLMI, só com as seções contratadas. O guia de
bairro e categoria pode ser ligado já (não depende de material).

## 2. Nome da marca (A CONFIRMAR com o Olmiton)

O nome no cadastro é "OLMI Imóveis | Imobiliária em Três Lagoas", e ia inteiro
no fim de todo `<title>`. O código já corta no " | " (`marcaCurta`), mas o
cabeçalho e o rodapé mostram o nome cru. Proposta:

```sql
update public.tenants
set name = 'OLMI Imóveis',
    alternate_names = array_append(coalesce(alternate_names, '{}'), 'OLMI Imóveis | Imobiliária em Três Lagoas')
where slug = 'olmi' and name = 'OLMI Imóveis | Imobiliária em Três Lagoas';
```

## 3. Padrão de título proposto (por tipo de página)

| Página | Padrão |
| --- | --- |
| Home | `Imobiliária em Três Lagoas - MS · OLMI Imóveis` (ou o texto próprio em `seo_pages.home`) |
| Categoria | `Casas à venda em Três Lagoas/MS · OLMI Imóveis` |
| Bairro | `Imóveis no Jardim dos Ipês, Três Lagoas · OLMI Imóveis` |
| Imóvel | `Casa 3 quartos no Jardim dos Ipês · OLMI Imóveis` |
| MCMV | `Minha Casa Minha Vida em Três Lagoas · OLMI Imóveis` |
| Quem somos | `Quem somos · OLMI Imóveis` |

Marca uma vez, sempre no fim. O título longo atual da home da OLMI vem de
`seo_pages.home.title` (runbook `seo-olmi.md`): rever junto com o item 2.

## 4. Material a receber (entra pelo painel, não por SQL)

- **MCMV**: faixas conferidas (com a data), texto de abertura, perguntas reais,
  e marcar "Aceita Minha Casa Minha Vida" nos imóveis certos.
- **Corretor**: foto (link https), nome, CRECI, texto curto.
- **Quem somos**: links de reels para o bloco "Vídeos do Instagram".
- **Avaliações**: nome, nota, texto e data de avaliações reais (do Google), e o
  link "Pedir avaliações" do Perfil da Empresa.

Nenhuma seção vai ao ar vazia: MCMV sem faixa/data dá 404, avaliações sem
nenhuma publicada não aparecem, chamada do corretor sem nome/texto não aparece.

## 5. Fase 3: seções do site (0074)

Spec: `docs/superpowers/specs/2026-12-11-seo-local-olmi-fase3-design.md`.

1. Aplicar `supabase/migrations/0074_site_tema.sql` **antes** do código: a resolução de tenant lê
   `tenants.site_sections`, e o formulário de atendimento grava `source = 'atendimento'`.
2. Liberar as seções da OLMI (tire da lista o que não for liberado):

```sql
insert into public.tenant_features (tenant_id, feature, enabled, notes)
select t.id, f.feature, true, 'Fase 3 seções do site (11/12)'
from public.tenants t
cross join (values
  ('header_flutuante'), ('hero_tela_cheia'), ('faixa_numeros'), ('destaques_editoriais'),
  ('busca_bairro'), ('tour_fotos'), ('atendimento_form'), ('rodape_completo')
) as f(feature)
where t.slug = 'olmi'
on conflict (tenant_id, feature) do update set enabled = true;
```

3. A equipe da OLMI liga as seções em **/gestao → Configurações → Seções do site** (perfil
   admin). O site atualiza em até um minuto.

A demo (`demo`) fica sem nenhuma linha dessas: é o critério de aceite "desligadas na demo sem
quebrar nada".
