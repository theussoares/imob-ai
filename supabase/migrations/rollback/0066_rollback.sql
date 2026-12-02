-- Desfaz 0066_gestao_vistorias, na ordem inversa.
--
-- ⚠️ DESTRUTIVO: apaga laudos, a lista de mídias, os problemas relatados e a
-- AUDITORIA das vistorias (`gestao_vistoria_eventos`), que é a prova em disputa
-- de caução. Só rode se o módulo nunca foi usado de verdade, ou depois de
-- exportar as quatro tabelas.
--
-- ⚠️ Falha em dois pontos, de propósito, se houver dado:
--   - o bucket: o Storage não deixa apagar `storage.objects` à mão sem deixar o
--     arquivo órfão, e o delete do bucket com objetos é recusado. Esvazie o
--     bucket `gestao-vistorias` pelo painel do Supabase ou pela API antes.
--   - o check de perfil: voltar aos quatro perfis falha enquanto houver membro
--     `vistoriador`. Remova esses membros pelo /gestao (ou troque o perfil)
--     antes; apagá-los aqui em silêncio tiraria o acesso de alguém sem aviso.
-- `begin`/`commit` explícitos: sem eles, um `psql -f` sem --single-transaction
-- seguiria depois da falha no bucket e apagaria as tabelas da prova, deixando os
-- arquivos órfãos. Com eles, qualquer falha desfaz tudo.
-- Se o projeto recusar `delete from storage.buckets` direto (versões novas do
-- Storage protegem as tabelas dele), apague o bucket pela API e tire a linha.
--
-- As linhas `vistorias` de tenant_features saem ANTES de reapertar o check, pelo
-- mesmo motivo do rollback da 0056.

begin;

delete from storage.buckets where id = 'gestao-vistorias';

-- O trigger recusa delete fora da cascata de tenant; `drop table` não passa por
-- ele, mas o trigger sai primeiro para o drop da função não depender da ordem.
drop trigger if exists gestao_vistoria_eventos_append_only on public.gestao_vistoria_eventos;
drop table if exists public.gestao_vistoria_ocorrencias;
drop table if exists public.gestao_vistoria_eventos;
drop table if exists public.gestao_vistoria_midias;
drop table if exists public.gestao_vistorias;
drop function if exists public.gestao_vistoria_eventos_append_only();
drop function if exists public.gestao_vistoria_midias_trava_item();

-- `gestao_members_id_tenant_idx` só existia para a FK do vistoriador.
drop index if exists public.gestao_members_id_tenant_idx;

delete from public.tenant_features where feature = 'vistorias';

alter table public.tenant_features drop constraint if exists tenant_features_feature_check;
alter table public.tenant_features
  add constraint tenant_features_feature_check check (feature in ('portal', 'about', 'ai', 'crm', 'cobranca', 'gestao'));

alter table public.gestao_members drop constraint if exists gestao_members_perfil_check;
alter table public.gestao_members
  add constraint gestao_members_perfil_check check (perfil in ('corretor', 'recepcao', 'juridico', 'dono'));

commit;
