-- Attivazione temporanea per il test controllato Rally Timing.
-- Eseguire SOLO quando si è pronti a far accedere i telefoni con il codice TPMS26.
begin;

update public.events
set status = 'active'
where id = 'e17e55f9-27ca-4217-9621-3501353fe552'
  and code = 'TPMS26';

update public.stages
set active = true
where id = '30877c8a-b047-4fe7-9fd3-183aded0fa54'
  and event_id = 'e17e55f9-27ca-4217-9621-3501353fe552';

commit;

select e.name, e.code, e.status, s.name as stage_name, s.active as stage_active
from public.events e
join public.stages s on s.event_id = e.id
where e.id = 'e17e55f9-27ca-4217-9621-3501353fe552';
