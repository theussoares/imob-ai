-- Classificados: tentativas de cadastro e denúncia, para o limite por IP.
--
-- Problema: o cadastro, a recuperação de senha e a denúncia são formulários públicos sem login e precisam
-- de limite de 3 por IP a cada 10 min. `assertSubmitRateLimit` conta LINHAS no
-- banco, e aqui não havia linha para contar: o caminho "e-mail já registrado" do
-- cadastro não grava nada, e a denúncia não guarda IP de propósito (0076).
-- Contador em memória não serve: na Vercel cada requisição pode cair em outra
-- instância, então o limite só valeria para quem repetisse a mesma. Daí uma
-- tabela própria, só de tentativa, que não carrega nome, e-mail, telefone nem
-- texto: apenas o hash do IP (`requestIpHash`, com sal; nunca o IP puro).
--
-- Retenção de 24 horas: a janela do limite é de minutos, o resto é sobra. A
-- limpeza diária é do cron de classificados (tarefa posterior); até lá a tabela
-- só cresce, sem dado que identifique alguém sem o sal.
--
-- Sem policy e com `revoke all` de anon e authenticated (padrão da 0059/0076): a
-- anon key está no HTML de toda página, e quem escreve aqui é só o servidor.
--
-- NÃO aplicada por esta sessão: develop e produção dividem o banco.
-- Idempotente: seguro rodar de novo.

create table if not exists public.classificados_tentativas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  acao text not null,
  ip_hash text not null,
  created_at timestamptz not null default now(),
  constraint classificados_tentativas_acao_check check (acao in ('cadastro', 'denuncia', 'recuperacao'))
);

-- O limite filtra por tenant + ação + IP e olha a janela recente.
create index if not exists classificados_tentativas_limite_idx
  on public.classificados_tentativas (tenant_id, acao, ip_hash, created_at);

alter table public.classificados_tentativas enable row level security;
revoke all on public.classificados_tentativas from anon, authenticated;
