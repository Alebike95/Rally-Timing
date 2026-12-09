-- Rally Timing - giri illimitati
-- Eseguire una sola volta nel SQL Editor di Supabase.
-- Mantiene timing_results come archivio legacy; i nuovi passaggi usano timing_laps.

create table if not exists public.timing_laps (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  stage_id uuid not null references public.stages(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  lap_number integer not null check (lap_number > 0),
  start_at timestamptz not null,
  finish_at timestamptz,
  elapsed_ms bigint,
  status text not null default 'started' check (status in ('started','finished','review')),
  created_at timestamptz not null default now(),
  unique (stage_id, participant_id, lap_number),
  constraint timing_lap_elapsed_nonnegative check (elapsed_ms is null or elapsed_ms >= 0)
);

create index if not exists timing_laps_event_elapsed_idx
  on public.timing_laps(event_id, elapsed_ms)
  where status = 'finished';

alter table public.timing_laps enable row level security;
revoke all on table public.timing_laps from public, anon, authenticated;
grant select on table public.timing_laps to anon, authenticated;

drop policy if exists "read laps for active events" on public.timing_laps;
create policy "read laps for active events"
on public.timing_laps for select to anon, authenticated
using (exists (
  select 1 from public.events e
  where e.id = timing_laps.event_id and e.status = 'active'
));

drop view if exists public.leaderboard;

create view public.leaderboard
with (security_invoker = false)
as
select
  tl.event_id,
  tl.stage_id,
  tl.participant_id,
  p.car_number,
  p.crew_name,
  tl.lap_number,
  tl.start_at,
  tl.finish_at,
  tl.elapsed_ms,
  tl.status
from public.timing_laps tl
join public.participants p on p.id = tl.participant_id
join public.events e on e.id = tl.event_id
where e.status = 'active';

revoke all on public.leaderboard from public, anon, authenticated;
grant select on public.leaderboard to anon, authenticated;

drop function if exists public.record_rally_crossing(uuid, uuid, uuid, text, timestamptz);

create function public.record_rally_crossing(
  p_participant_id uuid,
  p_access_token uuid,
  p_stage_id uuid,
  p_crossing text,
  p_crossed_at timestamptz
)
returns public.timing_laps
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant public.participants;
  v_stage public.stages;
  v_result public.timing_laps;
  v_lap_number integer;
begin
  if p_crossing not in ('start', 'finish') then
    raise exception 'Tipo di passaggio non valido';
  end if;
  if p_crossed_at is null
     or p_crossed_at < now() - interval '2 hours'
     or p_crossed_at > now() + interval '2 minutes' then
    raise exception 'Orario del passaggio non valido';
  end if;

  select * into v_participant
  from public.participants p
  where p.id = p_participant_id and p.access_token = p_access_token;
  if not found then raise exception 'Autorizzazione equipaggio non valida'; end if;

  select s.* into v_stage
  from public.stages s
  join public.events e on e.id = s.event_id
  where s.id = p_stage_id and s.event_id = v_participant.event_id
    and s.active = true and e.status = 'active';
  if not found then raise exception 'Prova non attiva o fase non disponibile'; end if;

  if p_crossing = 'start' then
    if exists (
      select 1 from public.timing_laps tl
      where tl.stage_id = p_stage_id and tl.participant_id = p_participant_id
        and tl.status = 'started'
    ) then
      raise exception 'Giro già iniziato: attraversamento di partenza ignorato';
    end if;
    select coalesce(max(tl.lap_number), 0) + 1 into v_lap_number
    from public.timing_laps tl
    where tl.stage_id = p_stage_id and tl.participant_id = p_participant_id;
    insert into public.timing_laps (
      event_id, stage_id, participant_id, lap_number, start_at, status
    ) values (
      v_participant.event_id, p_stage_id, p_participant_id,
      v_lap_number, p_crossed_at, 'started'
    ) returning * into v_result;
  else
    update public.timing_laps tl
    set finish_at = p_crossed_at,
        elapsed_ms = (extract(epoch from (p_crossed_at - tl.start_at)) * 1000)::bigint,
        status = 'finished'
    where tl.id = (
      select x.id from public.timing_laps x
      where x.stage_id = p_stage_id and x.participant_id = p_participant_id
        and x.status = 'started'
      order by x.lap_number desc limit 1
    )
    and p_crossed_at >= tl.start_at
    returning * into v_result;
    if not found then
      raise exception 'Nessun giro in corso oppure arrivo precedente alla partenza';
    end if;
  end if;
  return v_result;
end;
$$;

revoke all on function public.record_rally_crossing(uuid, uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_rally_crossing(uuid, uuid, uuid, text, timestamptz) to anon, authenticated;

do $$
begin
  alter publication supabase_realtime add table public.timing_laps;
exception
  when duplicate_object then null;
  when undefined_object then null;
end
$$;
