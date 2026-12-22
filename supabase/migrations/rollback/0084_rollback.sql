-- Desfaz a 0084. Apaga os planos registrados: exporte `tenant_planos` antes.
-- A constraint de flags fica com `limites` na lista: um valor aceito a mais não
-- liga nada, e reescrevê-la arriscaria a flag de outra migration.
drop trigger if exists trg_limite_imovel on public.properties;
drop trigger if exists trg_limite_membro_admin on public.tenant_members;
drop trigger if exists trg_limite_membro_gestao on public.gestao_members;
drop trigger if exists trg_limite_contrato on public.contracts;
drop trigger if exists trg_limite_locacao on public.gestao_locacoes;

drop function if exists public.trava_limite_imovel();
drop function if exists public.trava_limite_membro_admin();
drop function if exists public.trava_limite_membro_gestao();
drop function if exists public.trava_limite_contrato();
drop function if exists public.trava_limite_locacao();
drop function if exists public.locacao_soma(uuid, text, text, boolean, uuid);
drop function if exists public.contrato_soma(uuid, text, uuid);
drop function if exists public.recusar_se_cheio(uuid, text);
drop function if exists public.entrar_na_trava(uuid);
drop function if exists public.uso_do_plano(uuid);
drop function if exists public.pessoas_do_tenant(uuid);
drop function if exists public.chave_de_pessoa(uuid, text);
drop function if exists public.limites_do_plano(text);

delete from public.tenant_features where feature = 'limites';
drop table if exists public.tenant_planos;
