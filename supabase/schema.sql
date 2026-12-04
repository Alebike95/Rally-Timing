-- Rally Timing - schema iniziale. Non eseguire finché non ti guido nel passaggio.
create extension if not exists pgcrypto;
create table if not exists public.events(id uuid primary key default gen_random_uuid(),name text not null,code text not null unique,status text not null default 'draft' check(status in('draft','active','closed')),created_at timestamptz not null default now());
create table if not exists public.participants(id uuid primary key default gen_random_uuid(),event_id uuid not null references public.events(id) on delete cascade,car_number text not null,crew_name text,created_at timestamptz not null default now(),unique(event_id,car_number));
create table if not exists public.stages(id uuid primary key default gen_random_uuid(),event_id uuid not null references public.events(id) on delete cascade,name text not null,start_lat double precision,start_lng double precision,finish_lat double precision,finish_lng double precision,line_half_width_m double precision not null default 15,active boolean not null default false,created_at timestamptz not null default now());
create table if not exists public.timing_results(id uuid primary key default gen_random_uuid(),event_id uuid not null references public.events(id) on delete cascade,stage_id uuid not null references public.stages(id) on delete cascade,participant_id uuid not null references public.participants(id) on delete cascade,start_at timestamptz,finish_at timestamptz,elapsed_ms bigint,status text not null default 'waiting' check(status in('waiting','started','finished','review')),created_at timestamptz not null default now(),unique(stage_id,participant_id));
create or replace view public.leaderboard as select tr.event_id,tr.stage_id,p.car_number,p.crew_name,tr.elapsed_ms,tr.status from public.timing_results tr join public.participants p on p.id=tr.participant_id;
alter table public.events enable row level security;alter table public.participants enable row level security;alter table public.stages enable row level security;alter table public.timing_results enable row level security;
create policy "read active events" on public.events for select to anon,authenticated using(status='active');
create policy "read stages for active events" on public.stages for select to anon,authenticated using(exists(select 1 from public.events e where e.id=event_id and e.status='active'));
create policy "read participants for active events" on public.participants for select to anon,authenticated using(exists(select 1 from public.events e where e.id=event_id and e.status='active'));
create policy "read results for active events" on public.timing_results for select to anon,authenticated using(exists(select 1 from public.events e where e.id=event_id and e.status='active'));
grant select on public.events,public.stages,public.participants,public.timing_results to anon,authenticated;grant select on public.leaderboard to anon,authenticated;
create or replace function public.join_rally_event(p_event_id uuid,p_car_number text,p_crew_name text default null) returns public.participants language plpgsql security definer set search_path=public as $$
declare v public.participants;
begin
 if p_car_number is null or length(trim(p_car_number))=0 or length(p_car_number)>12 then raise exception 'Numero vettura non valido';end if;
 if not exists(select 1 from public.events where id=p_event_id and status='active') then raise exception 'Evento non attivo';end if;
 insert into public.participants(event_id,car_number,crew_name) values(p_event_id,trim(p_car_number),nullif(trim(p_crew_name),'')) on conflict(event_id,car_number) do update set crew_name=excluded.crew_name returning * into v;
 return v;
end;$$;
revoke all on function public.join_rally_event(uuid,text,text) from public;grant execute on function public.join_rally_event(uuid,text,text) to anon,authenticated;
do $$ begin alter publication supabase_realtime add table public.timing_results;exception when duplicate_object then null;when undefined_object then null;end $$;