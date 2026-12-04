-- Rally Timing - schema iniziale sicuro
-- Eseguire una sola volta su un progetto Supabase nuovo/vuoto.
-- Non inserire mai qui chiavi segrete o service_role.

create extension if not exists pgcrypto;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  status text not null default 'draft' check (status in ('draft','active','closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  car_number text not null,
  crew_name text,
  created_at timestamptz not null default now(),
  unique (event_id, car_number)
);

-- Ogni linea è definita da due punti GPS (A e B).
create table if not exists public.stages (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  name text not null,
  start_lat double precision,
  start_lng double precision,
  start_lat2 double precision,
  start_lng2 double precision,
  finish_lat double precision,
  finish_lng double precision,
  finish_lat2 double precision,
  finish_lng2 double precision,
  line_half_width_m double precision not null default 15,
  active boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.timing_results (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  stage_id uuid not null references public.stages(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  start_at timestamptz,
  finish_at timestamptz,
  elapsed_ms bigint,
  status text not null default 'waiting' check (status in ('waiting','started','finished','review')),
  created_at timestamptz not null default now(),
  unique (stage_id, participant_id),
  constraint timing_elapsed_nonnegative check (elapsed_ms is null or elapsed_ms >= 0)
);

alter table public.events enable row level security;
alter table public.participants enable row level security;
alter table public.stages enable row level security;
alter table public.timing_results enable row level security;

-- Il browser può leggere solo i dati pubblici della prova attiva.
-- Nessuna tabella consente scritture dirette dal browser.
revoke all on table public.events, public.participants, public.stages, public.timing_results from anon, authenticated;
grant select on table public.events, public.participants, public.stages, public.timing_results to anon, authenticated;

drop policy if exists "read active events" on public.events;
create policy "read active events"
on public.events for select to anon, authenticated
using (status = 'active');

drop policy if exists "read participants for active events" on public.participants;
create policy "read participants for active events"
on public.participants for select to anon, authenticated
using (exists (
  select 1 from public.events e
  where e.id = participants.event_id and e.status = 'active'
));

drop policy if exists "read stages for active events" on public.stages;
create policy "read stages for active events"
on public.stages for select to anon, authenticated
using (exists (
  select 1 from public.events e
  where e.id = stages.event_id and e.status = 'active'
));

drop policy if exists "read results for active events" on public.timing_results;
create policy "read results for active events"
on public.timing_results for select to anon, authenticated
using (exists (
  select 1 from public.events e
  where e.id = timing_results.event_id and e.status = 'active'
));

-- La vista eredita i controlli RLS delle tabelle sottostanti.
create or replace view public.leaderboard
with (security_invoker = true)
as
select
  tr.event_id,
  tr.stage_id,
  p.car_number,
  p.crew_name,
  tr.elapsed_ms,
  tr.status
from public.timing_results tr
join public.participants p on p.id = tr.participant_id;

revoke all on public.leaderboard from anon, authenticated;
grant select on public.leaderboard to anon, authenticated;

-- Registrazione equipaggio tramite funzione controllata.
-- Il client non riceve permessi INSERT/UPDATE sulle tabelle.
create or replace function public.join_rally_event(
  p_event_id uuid,
  p_car_number text,
  p_crew_name text default null
)
returns public.participants
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.participants;
begin
  if p_car_number is null
     or length(trim(p_car_number)) = 0
     or length(trim(p_car_number)) > 12 then
    raise exception 'Numero vettura non valido';
  end if;

  if p_crew_name is not null and length(trim(p_crew_name)) > 80 then
    raise exception 'Nome equipaggio troppo lungo';
  end if;

  if not exists (
    select 1 from public.events e
    where e.id = p_event_id and e.status = 'active'
  ) then
    raise exception 'Evento non attivo';
  end if;

  insert into public.participants (event_id, car_number, crew_name)
  values (p_event_id, trim(p_car_number), nullif(trim(p_crew_name), ''))
  on conflict (event_id, car_number)
  do update set crew_name = excluded.crew_name
  returning * into v;

  return v;
end;
$$;

revoke all on function public.join_rally_event(uuid, text, text) from public, anon, authenticated;
grant execute on function public.join_rally_event(uuid, text, text) to anon, authenticated;

-- Abilita gli aggiornamenti realtime dei risultati (se la pubblicazione esiste).
do $$
begin
  alter publication supabase_realtime add table public.timing_results;
exception
  when duplicate_object then null;
  when undefined_object then null;
end
$$;
