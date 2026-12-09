# Privacy Core — documentazione di lavoro

**Stato: BOZZA NON APPROVATA — non pubblicare come informativa definitiva.**

Questa cartella raccoglie i modelli iniziali per l'ecosistema di applicazioni web gestito da [TITOLARE / ATTIVITÀ]. I modelli devono essere completati con i dati reali, le finalità e le basi giuridiche effettive e verificati da un professionista privacy prima dell'uso.

## Regola sui ruoli

Il ruolo va determinato per ogni singolo trattamento:
- il soggetto che decide finalità e mezzi è titolare (anche autonomo);
- chi tratta dati esclusivamente per conto e su istruzioni documentate del titolare può essere responsabile ex art. 28 GDPR;
- se le decisioni sono prese congiuntamente, va valutata la contitolarità ex art. 26 GDPR.

Il fatto che il gestore della piattaforma sia titolare autonomo per alcuni trattamenti non esclude un diverso ruolo per altre attività.

## Modelli inclusi

- `individual-invites-rally-timing.md`: procedura inviti monouso per vettura.
- `privacy-policy-template.md`: informativa del gestore per i trattamenti di cui è titolare.
- `event-notice-template.md`: informativa specifica per l'evento, da completare con l'organizzatore.
- `terms-template.md`: condizioni d'uso.
- `organizer-role-checklist.md`: analisi dei ruoli e checklist contrattuale.
- `processing-register-template.md`: registro/mappatura dei trattamenti.
- `data-breach-procedure.md`: procedura interna per gli incidenti.

## Dati da completare prima della pubblicazione

1. Nome e cognome / denominazione legale del titolare applicabile al progetto.
2. Indirizzo o sede, email di contatto privacy e, se applicabile, PEC e partita IVA.
3. Elenco esatto delle app e dei domini.
4. Fornitori effettivamente utilizzati, regioni di hosting, DPA, sub-responsabili e trasferimenti extra SEE.
5. Finalità e base giuridica per ciascun trattamento.
6. Tempi di conservazione distinti per GPS live, log, account, allegati, risultati e backup.
7. Destinatari effettivi e visibilità dei risultati.
8. Modalità per esercitare i diritti e presentare reclamo al Garante.

## Regola GPS per la prima versione

La pagina di tracking usa un link segreto non enumerabile. Chiunque riceva o a cui venga inoltrato il link può vedere la posizione corrente delle vetture dell'evento: il link è una credenziale bearer, non un'autenticazione nominativa. Deve essere condiviso solo con destinatari appropriati, avere una scadenza, poter essere revocato e non deve mostrare lo storico dei percorsi.

La migrazione SQL elimina le posizioni correnti quando l'evento viene portato allo stato `closed`. L'organizzatore/operatore deve chiudere l'evento tempestivamente. La scadenza del link, da sola, non equivale alla cancellazione dei dati.

## Avvertenze

- Nessun modello sostituisce la verifica delle basi giuridiche.
- Non usare il consenso come soluzione universale: va scelto il presupposto corretto per ogni finalità.
- Valutare DPIA prima di trattamenti che possono presentare rischio elevato.
- Se partecipano minorenni, usare informativa comprensibile e verificare la capacità/autorità di chi presta eventuale consenso. La soglia italiana dei 14 anni riguarda solo il caso specifico dell'art. 8 GDPR e dell'art. 2-quinquies Codice Privacy.
- Non inserire dati personali reali o segreti nei file del repository.
