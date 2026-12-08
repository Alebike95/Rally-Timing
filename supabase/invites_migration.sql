-- Rally Timing — inviti individuali per vettura
-- Applicare dopo schema.sql, next_step.sql, tracking_migration.sql e laps_migration.sql.
-- Gli inviti vengono creati dall'organizzatore via SQL Editor. Il codice in chiaro
-- viene mostrato solo al momento della creazione; nel DB rimane soltanto l'hash.

create or replace function public.hash_event_invite_code(p_code text)
returns bytea
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_hash bytea;
  v_input bytea := pg_catalog.convert_to(upper(pg_catalog.btrim(p_code)), 'UTF8');
begin
  if pg_catalog.to_regprocedure('extensions.digest(bytea,text)') is not null then
    execute 'select extensions.digest($1, $2)' into v_hash using v_input, 'sha256';
  elsif pg_catalog.to_regprocedure('public.digest(bytea,text)') is not null then
    execute 'select public.digest($1, $2)' into v_hash using v_input, 'sha256';
  else
    raise exception 'pgcrypto digest non disponibile';
  end if;
  return v_hash;
end;
$$;
revoke all on function public.hash_event_invite_code(text) from public, anon, authenticated;

create table if not exists public.participant_invites (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  car_number text not null,
  crew_name text,
  invite_hash bytea not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  redeemed_at timestamptz,
  participant_id uuid references public.participants(id) on delete set null,
  constraint participant_invites_car_number_len check (length(btrim(car_number)) between 1 and 12),
  constraint participant_invites_crew_name_len check (crew_name is null or length(crew_name) <= 80)
);

create index if not exists participant_invites_event_idx
  on public.participant_invites(event_id);

create unique index if not exists participant_invites_one_open_per_car_idx
  on public.participant_invites(event_id, car_number)
  where redeemed_at is null and revoked_at is null;

alter table public.participant_invites enable row level security;
revoke all on table public.participant_invites from public, anon, authenticated;

-- Un codice è monouso. La transazione blocca la riga per impedire due riscatti simultanei.
-- La funzione non restituisce mai l'hash del codice né consente di scegliere il numero vettura.
create or replace function public.redeem_event_invite(
  p_event_code text,
  p_invite_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
  v_invite public.participant_invites;
  v_participant public.participants;
  v_code text;
begin
  if p_event_code is null or length(pg_catalog.btrim(p_event_code)) < 2
     or length(pg_catalog.btrim(p_event_code)) > 32
     or p_invite_code is null
     or length(pg_catalog.btrim(p_invite_code)) < 8
     or length(pg_catalog.btrim(p_invite_code)) > 32 then
    raise exception 'Codice evento o invito non valido';
  end if;

  v_code := upper(pg_catalog.btrim(p_invite_code));

  select e.* into v_event
  from public.events e
  where upper(e.code) = upper(pg_catalog.btrim(p_event_code))
    and e.status = 'active';

  if not found then
    raise exception 'Codice evento o invito non valido, scaduto o già utilizzato';
  end if;

  select i.* into v_invite
  from public.participant_invites i
  where i.event_id = v_event.id
    and i.invite_hash = public.hash_event_invite_code(v_code)
  for update;

  if not found
     or v_invite.revoked_at is not null
     or v_invite.redeemed_at is not null
     or (v_invite.expires_at is not null and v_invite.expires_at <= now()) then
    raise exception 'Codice evento o invito non valido, scaduto o già utilizzato';
  end if;

  insert into public.participants(event_id, car_number, crew_name)
  values (v_event.id, v_invite.car_number, v_invite.crew_name)
  on conflict (event_id, car_number)
  do update set
    crew_name = excluded.crew_name,
    access_token = gen_random_uuid()
  returning * into v_participant;

  update public.participant_invites
  set redeemed_at = now(), participant_id = v_participant.id
  where id = v_invite.id;

  return pg_catalog.jsonb_build_object(
    'id', v_participant.id,
    'event_id', v_participant.event_id,
    'car_number', v_participant.car_number,
    'crew_name', v_participant.crew_name,
    'access_token', v_participant.access_token
  );
end;
$$;

revoke all on function public.redeem_event_invite(text, text) from public;
grant execute on function public.redeem_event_invite(text, text) to anon, authenticated;

-- Disattiva la vecchia registrazione libera: non deve più essere possibile
-- scegliere un numero vettura conoscendo soltanto il codice evento.
revoke all on function public.join_rally_event(uuid, text, text) from public, anon, authenticated;

-- La funzione hash serve solo internamente alla redemption e non è invocabile dai client.
