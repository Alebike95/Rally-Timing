-- CREA INVITI INDIVIDUALI — eseguire nel Supabase SQL Editor come amministratore.
-- Sostituire EVENT UUID e inserire una riga per ogni vettura.
-- I codici in chiaro compaiono nel risultato UNA SOLA VOLTA: esportare/stampare e
-- consegnare privatamente a ciascun equipaggio. Non inserirli in repository o chat pubbliche.

with roster(car_number, crew_name) as (
  values
    ('25', 'Equipaggio 25'),
    ('26', 'Equipaggio 26'),
    ('27', 'Equipaggio 27')
),
generated as (
  select
    r.car_number,
    r.crew_name,
    upper(encode(gen_random_bytes(16), 'hex')) as invite_code
  from roster r
),
inserted as (
  insert into public.participant_invites(event_id, car_number, crew_name, invite_hash)
  select
    'INSERISCI-UUID-EVENTO'::uuid,
    g.car_number,
    g.crew_name,
    public.hash_event_invite_code(g.invite_code)
  from generated g
  returning id, car_number
)
select i.car_number, g.crew_name, g.invite_code
from inserted i
join generated g using (car_number)
order by i.car_number;

-- REVOCA un invito non ancora utilizzato:
-- update public.participant_invites set revoked_at = now()
-- where event_id = 'UUID-EVENTO' and car_number = '25' and redeemed_at is null;

-- CREA UN NUOVO CODICE per una vettura (dopo revoca o smarrimento):
-- eseguire un nuovo INSERT con un nuovo codice casuale e hash, non riattivare il vecchio codice.
