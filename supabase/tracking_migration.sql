-- Rally Timing - tracking pubblico delle vetture
-- Eseguire una sola volta nel SQL Editor di Supabase.
-- Le posizioni sono scritte solo tramite RPC con token personale dell'equipaggio.
-- La vista pubblica espone solo dati necessari alla mappa.

create table if not exists public.vehicle_positions (
  participant_id uuid primary key references public.participants(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy double precision not null check (accuracy >= 0 and accuracy <= 10000),
  heading double precision check (heading is null or heading between 0 and 360),
  speed double precision check (speed is null or speed >= 0),
  recorded_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create index if not exists vehicle_positions_event_recorded_idx
  on public.vehicle_positions(event_id, recorded_at desc);

alter table public.vehicle_positions enable row level security;
revoke all on table public.vehicle_positions from public, anon, authenticated;
grant select on table public.vehicle_positions to anon, authenticated;

drop view if exists public.live_tracking;
create view public.live_tracking
with (security_invoker = false)
as
select
  vp.event_id,
  e.name as event_name,
  e.code as event_code,
  vp.participant_id,
  p.car_number,
  p.crew_name,
  vp.latitude,
  vp.longitude,
  vp.accuracy,
  vp.heading,
  vp.speed,
  vp.recorded_at
from public.vehicle_positions vp
join public.participants p on p.id = vp.participant_id
join public.events e on e.id = vp.event_id
where e.status = 'active';

revoke all on public.live_tracking from public;
grant select on public.live_tracking to anon, authenticated;

create or replace function public.update_vehicle_position(
  p_participant_id uuid,
  p_access_token uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy double precision,
  p_heading double precision,
  p_speed double precision,
  p_recorded_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
begin
  if p_latitude is null or p_latitude < -90 or p_latitude > 90
     or p_longitude is null or p_longitude < -180 or p_longitude > 180
     or p_accuracy is null or p_accuracy < 0 or p_accuracy > 10000
     or p_recorded_at is null
     or p_recorded_at < now() - interval '2 minutes'
     or p_recorded_at > now() + interval '30 seconds' then
    raise exception 'Dati posizione non validi';
  end if;

  select p.event_id into v_event_id
  from public.participants p
  join public.events e on e.id = p.event_id
  where p.id = p_participant_id
    and p.access_token = p_access_token
    and e.status = 'active';

  if v_event_id is null then
    raise exception 'Autorizzazione equipaggio non valida o evento non attivo';
  end if;

  insert into public.vehicle_positions (
    participant_id,event_id,latitude,longitude,accuracy,heading,speed,recorded_at,updated_at
  ) values (
    p_participant_id,v_event_id,p_latitude,p_longitude,p_accuracy,p_heading,p_speed,p_recorded_at,now()
  )
  on conflict (participant_id) do update set
    event_id = excluded.event_id,
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    accuracy = excluded.accuracy,
    heading = excluded.heading,
    speed = excluded.speed,
    recorded_at = excluded.recorded_at,
    updated_at = now()
  where public.vehicle_positions.recorded_at <= excluded.recorded_at;
end;
$$;

revoke all on function public.update_vehicle_position(uuid, uuid, double precision, double precision, double precision, double precision, double precision, timestamptz) from public, anon, authenticated;
grant execute on function public.update_vehicle_position(uuid, uuid, double precision, double precision, double precision, double precision, double precision, timestamptz) to anon, authenticated;