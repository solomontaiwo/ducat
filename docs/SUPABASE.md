# Ducat su Supabase

Guida per configurare un progetto Supabase per Ducat: produzione (`ducatapp.com`) o un ambiente nuovo.

Lo schema completo (tabelle, regole di accesso RLS, trigger, funzioni) è in `supabase/migrations/` ed è verificato da `npm run test:db`.

## 1. Crea il progetto

1. Su [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**.
2. Regione: **Central EU (Frankfurt)**, così i dati restano nell'Unione europea (lo dice anche la pagina Privacy dell'app).
3. Salva la password del database in un password manager.

Nel piano Free il progetto va in pausa dopo 7 giorni senza alcuna richiesta. Con l'uso quotidiano non succede; se capita, si riattiva dalla dashboard.

## 2. Applica le migrazioni

Da terminale, così Supabase registra anche le migrazioni applicate:

```bash
npx supabase login
npx supabase link --project-ref <REF_DEL_PROGETTO>
npx supabase db push --dry-run
npx supabase db push
```

Le migrazioni vanno applicate nell'ordine del nome del file:

| File | Contenuto |
|---|---|
| `20261010000000_initial_schema.sql` | tabelle, RLS, trigger, Realtime, funzione `delete_my_account` |
| `20261011000000_audit_reliability.sql` | salvataggio di movimento e ricorrenza nella stessa transazione, avanzamento atomico delle scadenze, aggiornamento delle preferenze per campi, lettura e ripristino del backup completo |
| `20261127000000_encrypted_vault.sql` | archivio cifrato per account, sincronizzazione a revisioni, migrazione dello storico |
| `20261127000001_vault_recovery_keys.sql` | formato per i nuovi archivi, con chiave protetta dal codice di recupero e PIN per dispositivo |
| `20261127000002_vault_pairing.sql` | richieste di abbinamento con scadenza e trasferimento cifrato della chiave |
| `20261127000003_vault_pairing_requests.sql` | rifiuto delle richieste di abbinamento |
| `20261128000000_vault_pairing_single_approval.sql` | abbinamento con un’unica approvazione e codice a tre cifre |
| `20261128120000_account_currency.sql` | valuta dell’account |
| `20261129000000_vault_recovery_options.sql` | sostituzione del codice di recupero, passkey di recupero, elenco dei dispositivi con accesso e reimpostazione dell’archivio |

In alternativa al terminale: **SQL Editor → New query**, esegui i file uno alla volta nell'ordine. Questa modalità crea lo schema ma non registra le migrazioni nella cronologia usata dalla CLI e da Supabase Preview. Non rieseguire solo lo schema iniziale dopo la seconda migrazione: sostituirebbe la funzione di eliminazione con la versione precedente.

La migrazione iniziale può essere rieseguita su uno schema equivalente: conserva tabelle e dati esistenti, aggiorna funzioni e trigger e aggiunge solo indici, policy e associazioni Realtime mancanti. Le modifiche successive allo schema vanno in nuove migrazioni.

Controllo: in **Table Editor** devono esserci `profiles`, `transactions`, `recurring`, `budgets`, `preferences`, tutte con l'etichetta RLS attiva. La terza migrazione aggiunge `vault_accounts` e `vault_records`, anch’esse con RLS.

### Attivazione dell’archivio cifrato

1. Applica la migrazione dell’archivio su un progetto di prova. Verifica un account con movimenti esistenti, budget, preferenze e almeno una ricorrenza. Le migrazioni eseguite dalla CLI preparano lo schema. La migrazione dei dati parte sul dispositivo dell’utente quando attiva l’archivio.
2. Distribuisci client compatibili su web, desktop e iOS prima di attivare la cifratura per gli utenti. Imposta `VITE_ENABLE_ENCRYPTED_VAULT=true` al momento della build per consentire nuove attivazioni. I workflow leggono la variabile GitHub Actions con lo stesso nome. Puoi disattivare le nuove attivazioni mantenendo l’accesso agli archivi già creati con un client compatibile.
3. Sul progetto di prova, verifica l’attivazione con una versione aggiornata, interrompi e riprendi una migrazione, poi sblocca lo stesso account da un secondo dispositivo. Verifica i totali, una ricorrenza, la coda offline e il ripristino di un backup precedente. Controlla che le tabelle legacy siano vuote per quell’utente dopo la migrazione e che `vault_records` contenga ID opachi, revisioni e cifrati.

Ducat blocca le scritture legacy per l’account dall’inizio della migrazione. Il dispositivo confronta i record cifrati riletti dal server con gli originali prima del passaggio definitivo. Da quel momento le vecchie versioni dell’app non possono accedere allo storico migrato. Le copie preesistenti nei backup di Supabase seguono il periodo di conservazione del progetto.

Supabase conserva l’associazione tra account e archivio cifrato. Per i nuovi archivi l’utente può approvare un dispositivo da Profilo → Sicurezza su un dispositivo già sbloccato oppure usare il codice di recupero. L’abbinamento mostra un codice di tre cifre sul nuovo dispositivo, da inserire su quello già sbloccato; la richiesta scade dopo dieci minuti e trasferisce la chiave già cifrata. Il codice breve serve a individuare la richiesta, non è una credenziale segreta; l’identificativo completo e lo scambio crittografico restano invariati. Se più richieste attive hanno lo stesso codice, occorre annullare quelle in eccesso e riprovare. Dopo l’abbinamento, l’utente sceglie un PIN sul nuovo dispositivo. Il PIN rimane sul dispositivo e dopo cinque errori serve di nuovo il codice di recupero. Su iOS e macOS lo sblocco viene ricordato nel portachiavi del dispositivo (`WhenUnlockedThisDeviceOnly`); sul web e su Windows viene ricordato nello storage locale cifrato del dispositivo. Lo sblocco ricordato resta valido sullo stesso dispositivo anche dopo un logout e viene rimosso all’eliminazione dell’account. Gli archivi già attivati con una passphrase continuano ad accettarla. I nuovi backup di account sono cifrati con quella stessa chiave. Il ripristino di un backup precedente in chiaro avviene sul dispositivo. Il reset della password di accesso non modifica la chiave dell’archivio.

### Accesso con Google e Apple

Sul web il flusso usa OAuth con PKCE nella stessa scheda, dietro `VITE_ENABLE_SOCIAL_AUTH=true`. Su iOS il consenso avviene nella sessione di autenticazione di sistema (`ASWebAuthenticationSession`), su desktop nel browser di sistema. Supabase restituisce un codice monouso, non una sessione nell'URL. I link email e la modalità locale non cambiano.

In **Profilo → Account → Metodi di accesso collegati**, Ducat mostra le identità Google e Apple associate in Supabase. Si può scollegare un provider solo se rimane un altro metodo di accesso. Per Apple servono la password dell'account e la funzione di revoca `apple-grant` operativa.

1. **Supabase → Authentication → URL Configuration.** Imposta **Site URL** sull'origine di Ducat per quel progetto. In **Redirect URLs** aggiungi `https://<host-ducat>/login?social=login&sb_flow_id=*` e `https://<host-ducat>/profile?social=link&sb_flow_id=*`. Usa `ducatapp.com` per produzione. Per provare il flusso in locale con un progetto Supabase di test, aggiungi nel progetto di test gli stessi due percorsi con `http://localhost:5173`. Il wildcard è limitato al valore dinamico di `sb_flow_id`: per le origini diverse dalla Site URL, Supabase confronta anche la query string. Mantieni i redirect già presenti per email. Abilita **Manual identity linking** nelle impostazioni di Authentication per consentire il collegamento dal profilo.
2. **[Google Auth Platform](https://console.cloud.google.com/auth/overview).** Configura Branding, Audience e gli scope `openid`, `email` e `profile`. Crea un client OAuth di tipo **Web application**, aggiungi l'origine web di Ducat tra le Authorized JavaScript origins e incolla nelle Authorized redirect URIs **l'URL di callback mostrato da Supabase** nel provider Google (normalmente `https://<project-ref>.supabase.co/auth/v1/callback`). Copia client ID e secret in **Supabase → Authentication → Sign In / Providers → Google**. In modalità Testing aggiungi gli account di prova; pubblica la configurazione prima del rilascio pubblico.
3. **[Apple Developer → Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list).** Abilita Sign in with Apple sull'App ID primario di Ducat, crea e associa un **Services ID**, poi configura il dominio del callback Supabase e il relativo **Return URL** HTTPS (quello mostrato nel provider Apple, normalmente `https://<project-ref>.supabase.co/auth/v1/callback`, non `/login` di Ducat). Crea una chiave Sign in with Apple (`.p8`) associata all'App ID e genera il client secret con Team ID, Key ID e Services ID seguendo la [guida Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-apple). Inserisci Services ID e client secret in **Supabase → Authentication → Sign In / Providers → Apple**. Custodisci la `.p8` fuori dal repository e pianifica la rotazione del secret prima della scadenza, al massimo ogni sei mesi. Per **Nascondi la mia email**, registra i domini/indirizzi mittente del tuo SMTP nel Private Email Relay di Apple e verifica la consegna del reset password a un indirizzo relay.
4. **Build.** Imposta `VITE_ENABLE_SOCIAL_AUTH=true` nelle variabili di build del Worker Cloudflare per la produzione o in `.env.local` per lo sviluppo locale; non aggiungere mai segreti dei provider a variabili `VITE_*`. Il flag non abilita automaticamente nuove attivazioni dell'archivio: per quelle resta valida la configurazione descritta sopra.

Per un account esistente, collega il provider da **Profilo → Metodi di accesso collegati** prima di usarlo per accedere. Supabase può collegare automaticamente identità con lo stesso indirizzo verificato, ma l'indirizzo relay di Apple può essere diverso; un accesso diretto con quell'indirizzo può creare un altro account. Consiglia di configurare una passkey dell'archivio da **Profilo → Sicurezza** prima di cambiare dispositivo. Su un nuovo browser compatibile, il login social è seguito dalla conferma della passkey, senza imporre un nuovo PIN; senza passkey restano l'approvazione da un altro dispositivo o il codice di recupero. Il login non sostituisce nessuno di questi metodi.

Per eliminare un account o reimpostare l'archivio serve ancora la verifica recente della password: chi ha creato l'account via OAuth può richiedere un link per impostarla dalla schermata di conferma. Prima di attivare il flag in produzione, verifica accesso, collegamento allo stesso account, annullamento, nuovo browser con e senza passkey e consegna email a un indirizzo relay Apple.

#### iOS, desktop e revoca Apple

1. Aggiungi alle **Redirect URLs di Supabase** i ritorni seguenti. Le console Apple e Google continuano a usare **il callback HTTPS di Supabase**, non gli schemi dell'app. Il flusso iOS usa lo stesso Services ID Apple e lo stesso client web Google: non servono client iOS aggiuntivi.

   | Build | Accesso | Collegamento |
   | --- | --- | --- |
   | iPhone/iPad | `ducat-ios-auth://callback/login?social=login&sb_flow_id=*` | `ducat-ios-auth://callback/link?social=link&sb_flow_id=*` |
   | Desktop Tauri | `ducat-desktop-auth://callback/login?social=login&sb_flow_id=*` | `ducat-desktop-auth://callback/link?social=link&sb_flow_id=*` |
   | Desktop Electron | `ducat-electron-auth://callback/login?social=login&sb_flow_id=*` | `ducat-electron-auth://callback/link?social=link&sb_flow_id=*` |

2. Applica la migrazione `20261220000000_apple_account_revocation.sql`. Nei **Secrets** del progetto Supabase imposta `APPLE_SERVICES_ID`, `APPLE_CLIENT_SECRET` (lo stesso secret usato dal provider Apple di Supabase) e `APPLE_GRANT_STORAGE_KEY` (32 byte casuali codificati in Base64, ad esempio generati con `openssl rand -base64 32`). Conserva la chiave di storage: sostituirla senza migrare i grant li rende illeggibili. Al rinnovo del client secret Apple aggiornalo sia nel provider Auth sia nei Secrets, senza cambiare la chiave di storage.
3. Pubblica la funzione con `supabase functions deploy apple-grant --project-ref <project-ref> --no-verify-jwt`. La funzione verifica comunque il bearer Supabase tramite Auth e l'identità Apple prima di conservare il grant cifrato. Alla cancellazione, verifica la riautenticazione e [revoca i grant Apple](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion) prima che il database cancelli l'account. In caso di errore Apple la cancellazione resta da riprovare, anziché perdere il grant. Gli account Apple già creati sul web prima di questo deployment registrano il grant al prossimo accesso con Apple a funzione abilitata.
4. Attiva `VITE_ENABLE_APPLE_REVOCATION=true` sul web e in tutte le build con accesso all'account, così la cancellazione funziona anche cambiando piattaforma. Poi abilita `VITE_ENABLE_IOS_SOCIAL_AUTH=true` e `VITE_ENABLE_DESKTOP_SOCIAL_AUTH=true` nelle rispettive build GitHub Actions. Sul desktop prova un'app installata: la registrazione dello schema fa parte del pacchetto. Non disattivare la revoca nelle build che possono cancellare account con grant già salvati.

Su iOS la passkey di recupero compatibile apre l'archivio dopo l'accesso e può ricordare lo sblocco nel portachiavi; dove non è utilizzabile, restano codice e approvazione da un altro dispositivo. Su desktop resta disponibile il percorso di recupero tramite browser e approvazione. Nelle prove di rilascio usa un account Apple di test con indirizzo relay: collegalo, accedi da un'app appena installata e verifica la cancellazione.

### Supabase Preview: `relation "profiles" already exists`

Questo errore indica che Preview sta applicando la migrazione iniziale a un database in cui `profiles` esiste già. Può succedere quando lo schema è stato creato dal SQL Editor e la cronologia delle migrazioni non è allineata.

Se il progetto è stato inizializzato manualmente, verifica che tutto lo schema corrisponda ai file SQL (non solo le cinque tabelle: anche colonne, vincoli, indici, funzioni, trigger, policy RLS e Realtime), poi allinea la cronologia:

```bash
npx supabase migration list
npx supabase migration repair 20261010000000 --status applied
npx supabase migration list
```

`migration repair` registra la migrazione come applicata senza eseguirne il SQL. Usalo solo se lo schema completo è già presente e la versione manca dalla cronologia remota. Vedi la [documentazione Supabase sulla riparazione delle migrazioni](https://supabase.com/docs/reference/cli/supabase-migration-repair).

## 3. Autenticazione

**Authentication → Sign In / Providers → Email**

- Email provider: attivo
- **Confirm email**: attivo (senza conferma l'account non vede i dati)
- **Secure email change**: attivo
- Minimum password length: **8**

**Authentication → URL Configuration**

- Site URL: `https://ducatapp.com/`
- Redirect URLs:
  - `https://ducatapp.com/**`
  - `http://localhost:5173/**` (sviluppo locale, facoltativo)

L'app desktop e quella iOS usano gli stessi link web (`VITE_DESKTOP_WEB_URL`, predefinito `https://ducatapp.com/`).

**Authentication → Emails → SMTP Settings**

Il servizio email incluso consegna solo agli indirizzi del team del progetto e con un limite molto basso: per gli utenti veri serve un SMTP proprio (Ducat usa Resend con il sottodominio `mail.ducatapp.com`, ad esempio `noreply@mail.ducatapp.com`, così da non confliggere con Cloudflare Email Routing su `ducatapp.com`). Dopo averlo configurato, alza il limite in **Authentication → Rate Limits** (es. 30 email/ora).

**Authentication → Emails → Templates**

I modelli sono in `supabase/templates/`, nelle 10 lingue dell'app (italiano, inglese, spagnolo, francese, tedesco, portoghese, olandese, polacco, svedese, rumeno): l'app salva la lingua dell'utente in `user_metadata.lang` e il modello sceglie il testo (italiano se manca o se la lingua non è supportata). Un solo corpo HTML per modello: ogni frase è una catena `{{ if eq $lang "en" }}…{{ else if … }}…{{ else }}italiano{{ end }}`, quindi per correggere un testo si cambia una riga per lingua. `$lang` è sempre uno dei codici ammessi, anche se `lang` manca o contiene altro.

I link di **Confirm signup** e **Reset password** non usano `{{ .ConfirmationURL }}`: puntano all'app (`{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=…`) e l'app scambia il token con la sessione (`verifyOtp`, vedi `src/utils/authLink.js`). Così i token di accesso non passano mai in un URL e un antivirus che apre il link in anteprima non lo consuma. **Change email address** usa ancora `{{ .ConfirmationURL }}`. Dopo aver aggiornato i modelli nel progetto, i link già inviati nel vecchio formato continuano a funzionare.

Sia il campo **Subject** sia **Message body (Source)** supportano le variabili Go di Supabase. Per ogni modello copia il corpo da `supabase/templates/<file>` e incolla in **Subject** il testo qui sotto (una sola riga):

**Confirm signup** (`confirm-signup.html`)

```
{{ $lang := "it" }}{{ if .Data.lang }}{{ if or (eq .Data.lang "en") (eq .Data.lang "es") (eq .Data.lang "fr") (eq .Data.lang "de") (eq .Data.lang "pt") (eq .Data.lang "nl") (eq .Data.lang "pl") (eq .Data.lang "sv") (eq .Data.lang "ro") }}{{ $lang = .Data.lang }}{{ end }}{{ end }}{{ if eq $lang "en" }}Confirm your Ducat account{{ else if eq $lang "es" }}Confirma tu cuenta de Ducat{{ else if eq $lang "fr" }}Confirmez votre compte Ducat{{ else if eq $lang "de" }}Bestätige dein Ducat-Konto{{ else if eq $lang "pt" }}Confirma a tua conta Ducat{{ else if eq $lang "nl" }}Bevestig je Ducat-account{{ else if eq $lang "pl" }}Potwierdź swoje konto Ducat{{ else if eq $lang "sv" }}Bekräfta ditt Ducat-konto{{ else if eq $lang "ro" }}Confirmă-ți contul Ducat{{ else }}Conferma il tuo account Ducat{{ end }}
```

**Reset password** (`reset-password.html`)

```
{{ $lang := "it" }}{{ if .Data.lang }}{{ if or (eq .Data.lang "en") (eq .Data.lang "es") (eq .Data.lang "fr") (eq .Data.lang "de") (eq .Data.lang "pt") (eq .Data.lang "nl") (eq .Data.lang "pl") (eq .Data.lang "sv") (eq .Data.lang "ro") }}{{ $lang = .Data.lang }}{{ end }}{{ end }}{{ if eq $lang "en" }}Reset your Ducat password{{ else if eq $lang "es" }}Restablece tu contraseña de Ducat{{ else if eq $lang "fr" }}Réinitialisez votre mot de passe Ducat{{ else if eq $lang "de" }}Setze dein Ducat-Passwort zurück{{ else if eq $lang "pt" }}Repõe a palavra-passe do Ducat{{ else if eq $lang "nl" }}Stel je Ducat-wachtwoord opnieuw in{{ else if eq $lang "pl" }}Zresetuj hasło do Ducat{{ else if eq $lang "sv" }}Återställ ditt Ducat-lösenord{{ else if eq $lang "ro" }}Resetează-ți parola Ducat{{ else }}Reimposta la password di Ducat{{ end }}
```

**Change email address** (`change-email.html`)

```
{{ $lang := "it" }}{{ if .Data.lang }}{{ if or (eq .Data.lang "en") (eq .Data.lang "es") (eq .Data.lang "fr") (eq .Data.lang "de") (eq .Data.lang "pt") (eq .Data.lang "nl") (eq .Data.lang "pl") (eq .Data.lang "sv") (eq .Data.lang "ro") }}{{ $lang = .Data.lang }}{{ end }}{{ end }}{{ if eq $lang "en" }}Confirm your new Ducat email{{ else if eq $lang "es" }}Confirma tu nuevo correo de Ducat{{ else if eq $lang "fr" }}Confirmez votre nouvelle adresse e-mail Ducat{{ else if eq $lang "de" }}Bestätige deine neue Ducat-E-Mail-Adresse{{ else if eq $lang "pt" }}Confirma o teu novo email do Ducat{{ else if eq $lang "nl" }}Bevestig je nieuwe Ducat-e-mailadres{{ else if eq $lang "pl" }}Potwierdź nowy adres e-mail w Ducat{{ else if eq $lang "sv" }}Bekräfta din nya Ducat-e-postadress{{ else if eq $lang "ro" }}Confirmă noua adresă de e-mail Ducat{{ else }}Conferma il nuovo indirizzo email di Ducat{{ end }}
```

Per aggiungere una lingua: estendi le liste in tutte e tre i modelli e negli oggetti, in modo che ogni catena abbia lo stesso ramo `else if eq $lang "xx"`, e aggiungi il codice all'elenco `or (eq .Data.lang …)` in cima. Le traduzioni delle email non sono state riviste da un madrelingua: fallo prima del rilascio.

## 4. Chiavi

**Project Settings → API Keys**

- **Publishable key** (`sb_publishable_…`, o la vecchia `anon`): va nell'app. È pubblica per natura; i dati sono protetti dalle regole RLS.
- **Secret key** (`sb_secret_…`, o la vecchia `service_role`): non serve all'app. Mai nel codice, mai su GitHub.

File `.env` locale:

```
VITE_SUPABASE_URL=https://<REF>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Gli stessi due valori servono:

- su GitHub (**Settings → Secrets and variables → Actions**) come secret `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`, per le build iOS e desktop;
- su Cloudflare, nelle variabili di build del Worker `ducat` (vedi [APP_STORE_RELEASE.md](APP_STORE_RELEASE.md) §8).

"Elimina account" è attivo di default e usa la funzione SQL `delete_my_account`; `VITE_ENABLE_ACCOUNT_DELETION=false` lo nasconde.

## 5. Sicurezza e funzioni del database

- L'eliminazione dell'account richiede un'autenticazione con password negli ultimi due minuti, verificata nel database tramite il campo `amr` del JWT firmato da Supabase. La richiesta della password nel profilo esegue già questa autenticazione; il rinnovo del token da solo non basta. Vedi i [campi JWT di Supabase](https://supabase.com/docs/guides/auth/jwt-fields).
- **Ripristina backup** (profilo) accetta file JSON schemaVersion 2 fino a 10 MB, esportati dallo stesso account. Aggiunge soltanto gli ID mancanti; movimenti e ricorrenze già presenti restano invariati. Budget e preferenze vengono sostituiti solo scegliendo l'opzione dedicata. Il ripristino è una singola transazione e un tentativo ripetuto non duplica gli ID.
- Tutte le funzioni rispettano RLS e richiedono un account con email verificata.

`npm run test:db` verifica migrazioni, RLS, rollback dei salvataggi composti e del ripristino, tentativi ripetuti, date delle ricorrenze e autenticazione recente. Dopo aver applicato una migrazione, prova con un account di prova anche Realtime tra due browser e un backup con relativo ripristino.

## 6. Backup

Il piano Free non offre backup scaricabili. Oltre al "Backup completo" nel profilo dell'app, ogni tanto puoi esportare il database con `pg_dump` usando la connection string di **Project Settings → Database** (es. `pg_dump "$DATABASE_URL" --data-only --schema=public -f backup.sql`).

### Opzioni di recupero dell’archivio

La migrazione `20261129000000_vault_recovery_options.sql` aggiunge le opzioni di recupero per gli archivi con codice di recupero (versione 2):

- **Sostituzione del codice** (Profilo → Sicurezza → Codice di recupero): il dispositivo cifra la stessa chiave dell’archivio con un nuovo codice e la funzione `rotate_vault_recovery` sostituisce l’involucro. Il codice precedente smette di funzionare. Il campo `keys.id` conserva l’involucro originale: i PIN e gli sblocchi ricordati dei dispositivi sono legati a quel valore e continuano a funzionare. La chiave che cifra i dati non cambia. Il kit di recupero in PDF viene generato sul dispositivo e non viene caricato.
- **Passkey di recupero** (`vault_passkeys`): l’estensione WebAuthn PRF produce un segreto che solo la passkey può generare, dopo la verifica dell’utente; da questo segreto deriva la chiave che cifra la chiave dell’archivio. Il server conserva l’identificativo della passkey, il dominio, il sale, la chiave cifrata e una descrizione cifrata, e non verifica asserzioni WebAuthn. Il dominio della passkey (relying party) è `ducatapp.com` anche per `www.`, così la stessa passkey funziona sul web e nell’app iOS. Nel browser serve un’origine https o `localhost`. L’app iOS (da iOS 18, con l’estensione PRF) usa AuthenticationServices tramite `VaultPasskeyPlugin.swift`: richiede `webcredentials:ducatapp.com` negli entitlement e l’ID dell’app nella sezione `webcredentials` del file `apple-app-site-association`, che `scripts/generate-aasa.mjs` scrive già. Le chiavi di sicurezza fisiche sono supportate nell’app da iOS 26.4. Le app desktop indicano ancora di usare il browser e poi di approvare il dispositivo.
- **Dispositivi con accesso** (`vault_devices`): ogni client aggiornato si registra dopo lo sblocco con un identificativo casuale e una descrizione cifrata con la chiave dell’archivio. Un dispositivo rimosso dall’elenco dimentica PIN, sblocco ricordato e copia locale al successivo collegamento. La revoca richiede la collaborazione del dispositivo rimosso: non sostituisce il cambio del codice di recupero.
- **Accesso rapido nell’app iOS** (`SavedLoginPlugin.swift`): la WebView non mostra la proposta «Salva password» di Safari, quindi dopo un accesso con password l’app propone due cose. L’accesso rapido salva email e password nel Portachiavi del dispositivo, protette da Face ID o dal codice (`.userPresence`, `WhenPasscodeSetThisDeviceOnly`, senza iCloud), e nella pagina di login fa partire Face ID da solo, una volta, con il pulsante «Accedi con Face ID» per riprovare; si può spegnere o riattivare da Profilo → Sicurezza. In più chiede a iOS di salvare la password tra le Password di `ducatapp.com` (`SecAddSharedWebCredential`) così è disponibile anche sugli altri dispositivi e nel tasto «Password» sopra la tastiera: serve `webcredentials:ducatapp.com` negli entitlement e `APPLE_TEAM_ID` reale nel file `apple-app-site-association`. L’accesso rapido viene rimosso quando la password cambia (reimpostazione), se il login con la password salvata fallisce e quando si elimina l’account; il logout lo lascia attivo.
- **Reimpostazione** (`reset_vault`): elimina definitivamente l’archivio con record, richieste di abbinamento, dispositivi e passkey. Come l’eliminazione dell’account, richiede un’autenticazione con password negli ultimi due minuti. I dati ancora nelle tabelle legacy durante una migrazione non completata restano e vengono migrati dal nuovo archivio.

Le scritture che cambiano il modo di aprire l’archivio richiedono una prova di possesso della chiave: un HMAC derivato dalla chiave dell’archivio, di cui il server conserva solo lo SHA-256 (`vault_accounts.key_proof`). Il valore viene registrato alla prima scrittura, cioè alla registrazione automatica del dispositivo dopo il primo sblocco con un client aggiornato. Una sessione di accesso rubata, da sola, non può quindi sostituire il codice, aggiungere passkey o rimuovere dispositivi.

I client aggiornati funzionano anche prima della migrazione: senza le nuove tabelle e funzioni, le opzioni di recupero non compaiono e la registrazione del dispositivo viene saltata. Applica la migrazione prima di annunciare le nuove funzioni.

Per il nuovo abbinamento a tre cifre distribuisci client aggiornati su entrambi i dispositivi e applica anche la migrazione `20261128000000_vault_pairing_single_approval.sql`: i client precedenti mostrano il codice lungo e non possono essere abbinati usando il nuovo flusso. Se la migrazione non è disponibile, l’utente può sbloccare l’archivio con il codice di recupero.
