# Spese

App web per registrare spese, entrate, debiti e crediti, e confrontare settimane, mesi, trimestri e anni. Funziona su telefono e PC, anche senza rete.

**Qui c'è solo il codice, nessun dato.** Le spese stanno in un repository privato separato, che l'app legge con una chiave salvata solo sul dispositivo di chi la usa.

## Collegarla
1. Su GitHub: *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*.
2. *Repository access*: *Only select repositories*, solo il repository privato dei dati.
3. *Permissions*: *Contents: Read and write*, nient'altro. Imposta una scadenza.
4. Apri l'app, scheda *Altro*, e incolla la chiave.

## Sicurezza
- La chiave e una copia dei dati restano nel browser: usa l'app solo su dispositivi tuoi e protetti da blocco schermo.
- Se perdi un dispositivo, revoca la chiave dalla stessa pagina di GitHub.
- L'app comunica solo con `api.github.com` e non carica codice di terzi.
