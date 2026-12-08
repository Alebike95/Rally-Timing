# Attivazione tracking condiviso — Rally Timing

**Prima di applicare:** fare un backup del database e verificare che lo schema attivo corrisponda alle migrazioni presenti nel repository.

## 1. Cosa cambia

La pagina `tracking.html` non legge più la vista pubblica `live_tracking`. Richiede un token UUID nel parametro `share` e interroga la RPC `get_live_tracking`. La RPC restituisce soltanto numero vettura, posizione corrente e metadati minimi; non restituisce nome equipaggio, identificativo partecipante o storico.

Il link è una credenziale bearer: chiunque lo possieda può consultare il tracking di quell'evento e può inoltrarlo. Non equivale a login individuale né permette di sapere chi lo ha aperto.

## 2. Sequenza

1. Verificare che siano già state applicate le migrazioni originali: `schema.sql`, `next_step.sql`, `tracking_migration.sql`, `laps_migration.sql`.
2. Fare un backup.
3. Applicare `privacy_tracking_link_migration.sql` nel SQL Editor Supabase.
4. Generare un link per l'evento con lo script seguente.
5. Condividere il link solo con i destinatari autorizzati.
6. Alla fine dell'evento, impostare `events.status = 'closed'`: il trigger disabilita il link e cancella le posizioni correnti.

## 3. Generare un link

Sostituire `UUID-EVENTO` con l'ID reale dell'evento e impostare una scadenza coerente con la durata prevista. Eseguire nel SQL Editor Supabase:

```sql
WITH token AS (SELECT gen_random_uuid() AS value),
inserted AS (
  INSERT INTO public.event_tracking_links(event_id, token_hash, enabled, expires_at)
  SELECT
    'UUID-EVENTO'::uuid,
    public.hash_event_tracking_token(token.value),
    true,
    '2026-12-10 23:59:59+01'::timestamptz
  FROM token
  ON CONFLICT (event_id) DO UPDATE
    SET token_hash = excluded.token_hash,
        enabled = true,
        expires_at = excluded.expires_at
  RETURNING event_id
)
SELECT 'https://TUO-USERNAME.github.io/Rally-Timing/tracking.html?share=' || token.value
  AS link_da_condividere
FROM token, inserted;
```

Il token grezzo viene mostrato una sola volta nel risultato SQL. Copiare il link e conservarlo in modo sicuro. Non salvare il token in repository, issue, screenshot pubblici o log condivisi.

## 4. Revoca anticipata

```sql
UPDATE public.event_tracking_links
SET enabled = false
WHERE event_id = 'UUID-EVENTO';
```

Per sostituire un link, rieseguire la procedura di generazione: il token precedente viene invalidato.

## 5. Verifiche prima dell'uso

- Senza parametro `share`, la pagina non deve caricare posizioni.
- Token errato, revocato o scaduto: nessuna posizione visibile.
- Il token di un evento non deve mostrare vetture di altri eventi.
- La vista `live_tracking` non deve essere leggibile da `anon` o `authenticated`.
- Dopo la chiusura dell'evento, la tabella `vehicle_positions` non deve contenere posizioni di quell'evento.
- Verificare che il link non sia inserito in analytics, error reporting o sistemi di terze parti.

## 6. Limiti ancora da risolvere

- L'app principale attuale consente la registrazione tramite codice evento e numero vettura; non implementa ancora inviti nominativi o account autenticati per i partecipanti.
- La classifica è attualmente esposta tramite una vista per eventi attivi: occorre decidere se deve essere pubblica, protetta da link o riservata agli utenti autenticati.
- La configurazione dell'evento e la chiusura devono essere affidate a un flusso amministrativo autenticato. Non esporre funzioni amministrative al client anonimo.
- La chiusura cancella la posizione corrente, ma non elimina automaticamente log di hosting, dati di cronometraggio, file, backup o dati eventualmente copiati da terzi.

Questa migrazione non deve essere applicata in produzione finché non è stata verificata sullo schema effettivo del progetto Supabase.
