-- Rally Timing - fase 2: token equipaggio e registrazione controllata dei passaggi
-- Eseguire DOPO schema.sql, una sola volta.
-- Non contiene chiavi segrete.

alter table public.participants
  add column if not exists access_token uuid not null default gen_random_uuid();

-- Il browser non deve poter leggere i token degli altri equipaggi.
revoke select on table public.participants from anon, authenticated;

-- La classifica espone solo i campi necessari, senza token o identificativi interni.
create or replace view public.leaderboard
with (security_invoker = false)
as
select
  tr.event_id,
  tr.stage_id,
  p.car_number,
  p.crew_name,
  tr.elapsed_ms,
  tr.status
from public.timing_results tr
join public.participants p on p.id = tr.participant_id
join public.events e on e.id = tr.event_id
where e.status = 'active';

revoke all on public.leaderboard from public;
grant select on public.leaderboard to anon, authenticated;

-- La funzione di iscrizione restituisce il token privato solo all'equipaggio che si registra.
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

-- Registra partenza o arrivo solo se il chiamante possiede il token dell'equipaggio.
-- Il client invia l'istante interpolato dal GPS; il server calcola il tempo trascorso.
create or replace function public.record_rally_crossing(
  p_participant_id uuid,
  p_access_token uuid,
  p_stage_id uuid,
  p_crossing text,
  p_crossed_at timestamptz
)
returns public.timing_results
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant public.participants;
  v_stage public.stages;
  v_result public.timing_results;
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
  where p.id = p_participant_id
    and p.access_token = p_access_token;

  if not found then
    raise exception 'Autorizzazione equipaggio non valida';
  end if;

  select s.* into v_stage
  from public.stages s
  join public.events e on e.id = s.event_id
  where s.id = p_stage_id
    and s.event_id = v_participant.event_id
    and s.active = true
    and e.status = 'active';

  if not found then
    raise exception 'Prova non attiva o fase non disponibile';
  end if;

  if p_crossing = 'start' then
    insert into public.timing_results (
      event_id, stage_id, participant_id, start_at, status
    )
    values (
      v_participant.event_id, p_stage_id, p_participant_id, p_crossed_at, 'started'
    )
    on conflict (stage_id, participant_id)
    do update set
      start_at = excluded.start_at,
      finish_at = null,
      elapsed_ms = null,
      status = 'started'
    returning * into v_result;
  else
    update public.timing_results tr
    set finish_at = p_crossed_at,
        elapsed_ms = (extract(epoch from (p_crossed_at - tr.start_at)) * 1000)::bigint,
        status = 'finished'
    where tr.stage_id = p_stage_id
      and tr.participant_id = p_participant_id
      and tr.start_at is not null
      and tr.status = 'started'
      and p_crossed_at >= tr.start_at
    returning * into v_result;

    if not found then
      raise exception 'Partenza non registrata oppure arrivo precedente alla partenza';
    end if;
  end if;

  return v_result;
end;
$$;

revoke all on function public.record_rally_crossing(uuid, uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_rally_crossing(uuid, uuid, uuid, text, timestamptz) to anon, authenticated;
