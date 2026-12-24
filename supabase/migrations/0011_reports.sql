-- Relatorio semanal por cliente: uma foto por semana completa (segunda a domingo, no fuso do cliente).
-- O relatorio ao vivo (ultimos 7 ou 30 dias) e calculado na hora; aqui fica o historico. Migracao so aditiva.
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  period_start timestamptz not null,
  period_days integer not null default 7 check (period_days between 1 and 92),
  data jsonb not null,
  created_at timestamptz not null default now(),
  unique (client_id, period_start, period_days)
);
create index if not exists reports_client_recent on public.reports (client_id, period_start desc);

alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
