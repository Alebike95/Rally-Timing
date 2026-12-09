-- Privacy Core v1 — accesso al tracking tramite link non enumerabile.
-- Eseguire DOPO schema.sql, next_step.sql, tracking_migration.sql e laps_migration.sql.
-- Questa migrazione NON va eseguita prima di aver verificato il backup del progetto.
--
-- Il token grezzo viene conservato soltanto nel link condiviso. Nel database viene
-- salvato il suo hash SHA-256. Chiunque possieda il link può vedere le sole posizioni
-- correnti dell'evento associato: il link è quindi una credenziale bearer, non un login.

create or replace function public.hash_event_tracking_token(p_token uuid)
returns bytea
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_hash bytea;
  v_input bytea := pg_catalog.convert_to(p_token::text, 'UTF8');
begin
  -- Supabase può installare pgcrypto nello schema extensions; installazioni
  -- precedenti possono invece averlo nello schema public.
  if pg_catalog.to_regprocedure('extensions.digest(bytea,text)') is not null then
    execute 'select extensions.digest($1, $2)' into v_hash using v_input, 'sha256';
  elsif pg_catalog.to_regprocedure('public.digest(bytea,text)') is not null then
    execute 'select public.digest($1, $2)' into v_hash using v_input, 'sha256';
  else
    raise exception 'Funzione digest di pgcrypto non disponibile: verificare installazione pgcrypto';
  end if;
  return v_hash;
end;
$$;

revoke all on function public.hash_event_tracking_token(uuid) from public, anon, authenticated;

create table if not exists public.event_tracking_links (
  event_id uuid primary key references public.events(id) on delete cascade,
  token_hash bytea not null unique,
  enabled boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.event_tracking_links enable row level security;
revoke all on table public.event_tracking_links from public, anon, authenticated;

-- La tabella delle posizioni non deve essere interrogabile direttamente dal browser.
-- L'accesso in lettura passa esclusivamente dalla RPC get_live_tracking con token evento.
alter table public.vehicle_positions enable row level security;
revoke all on table public.vehicle_positions from public, anon, authenticated;

-- La classifica resta pubblica per gli eventi attivi, ma solo in lettura.
-- Rimuove privilegi superflui eventualmente rimasti da migrazioni precedenti.
revoke all on public.leaderboard from public, anon, authenticated;
grant select on public.leaderboard to anon, authenticated;

-- Elimina la precedente esposizione anonima di TUTTI gli eventi attivi.
revoke all on public.live_tracking from public, anon, authenticated;

drop function if exists public.get_live_tracking(uuid);
create function public.get_live_tracking(p_share_token uuid)
returns table (
  event_name text,
  car_number text,
  latitude double precision,
  longitude double precision,
  accuracy double precision,
  heading double precision,
  speed double precision,
  recorded_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    e.name,
    p.car_number,
    vp.latitude,
    vp.longitude,
    vp.accuracy,
    vp.heading,
    vp.speed,
    vp.recorded_at
  from public.event_tracking_links l
  join public.events e on e.id = l.event_id
  join public.vehicle_positions vp on vp.event_id = e.id
  join public.participants p on p.id = vp.participant_id
  where l.token_hash = public.hash_event_tracking_token(p_share_token)
    and l.enabled = true
    and (l.expires_at is null or l.expires_at > now())
    and e.status = 'active'
    and vp.recorded_at >= now() - interval '2 minutes'
  order by p.car_number;
$$;

revoke all on function public.get_live_tracking(uuid) from public;
grant execute on function public.get_live_tracking(uuid) to anon, authenticated;

-- Quando l'evento viene chiuso, il tracking viene disabilitato e le posizioni
-- correnti vengono cancellate. I risultati di cronometraggio non vengono toccati.
create or replace function public.purge_event_live_tracking_on_close()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'active' and new.status = 'closed' then
    update public.event_tracking_links
      set enabled = false
      where event_id = new.id;

    delete from public.vehicle_positions
      where event_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_purge_event_live_tracking_on_close on public.events;
create trigger trg_purge_event_live_tracking_on_close
after update of status on public.events
for each row
when (old.status is distinct from new.status)
execute function public.purge_event_live_tracking_on_close();

revoke all on function public.purge_event_live_tracking_on_close() from public, anon, authenticated;

-- Generazione del link (eseguire nel SQL Editor per ogni evento, sostituendo l'UUID):
-- WITH token AS (SELECT gen_random_uuid() AS value),
-- inserted AS (
--   INSERT INTO public.event_tracking_links(event_id, token_hash, enabled, expires_at)
--   SELECT
--     'UUID-EVENTO'::uuid,
--     public.hash_event_tracking_token(token.value),
--     true,
--     '2026-12-10 23:59:59+01'::timestamptz
--   FROM token
--   ON CONFLICT (event_id) DO UPDATE
--     SET token_hash = excluded.token_hash,
--         enabled = true,
--         expires_at = excluded.expires_at
--   RETURNING event_id
-- )
-- SELECT 'https://TUO-USERNAME.github.io/Rally-Timing/tracking.html?share=' || token.value
--   AS link_da_condividere
-- FROM token, inserted;

-- Revoca immediata di un link:
-- UPDATE public.event_tracking_links SET enabled = false WHERE event_id = 'UUID-EVENTO';
--
-- NOTA OPERATIVA: chiudere l'evento impostando events.status='closed' al termine.
-- La scadenza del link impedisce nuove consultazioni ma non cancella da sola i dati;
-- la cancellazione automatica avviene alla chiusura dell'evento.
