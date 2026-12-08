# Inviti individuali Rally Timing — procedura operativa

## Modello

Ogni vettura riceve un codice personale, casuale e monouso. Il concorrente inserisce:
1. codice evento;
2. codice individuale ricevuto dall'organizzatore.

Non sceglie più autonomamente numero vettura o nome equipaggio: questi dati sono associati all'invito nel database. L'invito viene riscattato una sola volta e genera un token tecnico personale usato dall'app per inviare passaggi e posizione GPS.

Il codice invito non è un account e non verifica l'identità civile della persona. Chiunque entri in possesso del codice prima del riscatto potrebbe usarlo: consegnarlo privatamente e revocarlo se divulgato.

## Attivazione database

1. Eseguire backup del progetto Supabase.
2. Verificare che siano state applicate le migrazioni di base e quella del tracking link.
3. Eseguire `supabase/invites_migration.sql` nel SQL Editor.
4. Generare gli inviti con `supabase/create_event_invites.example.sql`, sostituendo l'UUID evento e l'elenco vetture.
5. Conservare il risultato in modo sicuro: i codici in chiaro vengono mostrati una sola volta.

## Distribuzione

Consegnare a ogni equipaggio soltanto il proprio codice, insieme al codice evento e all'informativa dell'evento. Non pubblicare l'elenco completo. Se un codice viene perso prima dell'uso, revocarlo e generarne uno nuovo. Se viene perso dopo il riscatto e il dispositivo non conserva più la sessione, revocare/gestire la vecchia partecipazione e predisporre un nuovo invito secondo la procedura amministrativa.

## Comportamento applicazione

- La schermata chiede codice evento e codice invito.
- Numero vettura ed eventuale nome equipaggio vengono recuperati dall'invito.
- Il codice contiene 128 bit casuali, è monouso; l'app salva localmente il token tecnico per riaprire la sessione sullo stesso browser/dispositivo.
- Il codice invito non viene salvato in chiaro nel browser: viene usata un'impronta SHA-256 per ritrovare la sessione locale.
- Se la memoria locale viene cancellata o si cambia dispositivo dopo il riscatto, contattare l'organizzatore per un nuovo invito. Il nuovo riscatto invalida il token tecnico precedente per quella vettura.
- Il token tecnico resta nel dispositivo: proteggere il dispositivo e non condividerne i dati del browser.

## Limiti della prima versione

- La creazione e revoca degli inviti avviene dal SQL Editor Supabase; non esiste ancora una console organizzatore.
- Il codice individuale autorizza una singola vettura, ma non identifica in modo verificato il conducente o ogni membro dell'equipaggio.
- La classifica resta separata dagli inviti e la sua visibilità deve essere decisa e protetta con una successiva modifica.
- Le funzioni amministrative devono restare fuori dal browser e non devono usare la publishable key per privilegi elevati.
