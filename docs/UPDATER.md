# Aggiornamento automatico dell'app desktop (Tauri updater)

L'app desktop usa il plugin [`tauri-plugin-updater`](https://v2.tauri.app/plugin/updater/).
L'aggiornamento **non** avviene installando un nuovo installer a mano: l'app controlla gli
endpoint configurati, scarica l'aggiornamento firmato e si reinstalla, poi chiede il riavvio.

## Come funziona

1. All'avvio (solo desktop) l'app fa un check in background; se trova una versione più nuova
   mostra un prompt («Installa ora / Più tardi»). C'è anche una voce manuale
   **Profilo → Aggiornamenti**.
2. Il client (`src/services/updaterService.js`) chiama `check()` del plugin, che interroga
   `plugins.updater.endpoints` (un file JSON statico su GitHub Releases).
3. Se la risposta contiene una versione > di quella installata, l'app scarica il bundle,
   **verifica la firma minisign** con la chiave pubblica in `tauri.conf.json`, installa e
   propone il riavvio (`relaunch`).

### Endpoint e manifest

- Endpoint, provati in ordine:
  1. `https://ducatapp.com/download/latest.json`: un redirect (`public/_redirects`) verso il
     `latest.json` dell'ultima release. Se un giorno le release si spostano da GitHub, basta
     cambiare il redirect: le app installate continuano ad aggiornarsi.
  2. `https://github.com/solomontaiwo/ducat/releases/latest/download/latest.json`: riserva se il
     sito non risponde. Le installazioni precedenti all'endpoint su ducatapp.com conoscono solo
     questo, quindi
     `latest.json` deve restare un asset di ogni release.
- `latest.json` è il manifest statico generato da `scripts/build-update-manifest.mjs` durante
  la CI e caricato come asset della release. Contiene per ogni piattaforma `url` + `signature`
  (il contenuto del file `.sig`).

### Piattaforme coperte

| Piattaforma | Bundle updater | Installer manuale |
|---|---|---|
| macOS Apple silicon | `.app.tar.gz` (target `app`) | `.dmg` |
| Windows x64 | NSIS `-setup.exe` (target `nsis`) | idem |

Le release non includono più macOS Intel, Linux né Windows ARM64 nativo. Le installazioni
di quelle piattaforme non ricevono nuovi aggiornamenti automatici. Su Windows 11 ARM si
può installare manualmente la versione x64, eseguita tramite emulazione.

Il client rileva il tipo di bundle con `getBundleType()`: l'updater è abilitato solo per
`app` (macOS) e `nsis` (Windows). Qualsiasi altra installazione mostra nella pagina
Aggiornamenti il collegamento alle release, da cui scaricare la nuova versione a mano. Le
build Mac App Store (`VITE_APP_STORE=1`) non mostrano gli aggiornamenti: li gestisce lo Store.

## Firma

Gli aggiornamenti sono firmati con una coppia di chiavi minisign:

- **Chiave pubblica** — in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`). È pubblica,
  va committata.
- **Chiave privata** — in `~/.tauri/ducat.key` (NON committata). Senza di essa non è più
  possibile pubblicare aggiornamenti per le installazioni esistenti: va custodita con cura.

`plugins.updater.requireSignedVersion: true` impone che la versione firmata nel `.sig`
corrisponda a quella annunciata dal manifest.

## Passi manuali obbligatori

### 1. Aggiungere il secret CI

Creare il secret GitHub `TAURI_SIGNING_PRIVATE_KEY` con **l'intero contenuto** del file
`~/.tauri/ducat.key` (il valore base64 su una riga). Esempio:

```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY --body "$(cat ~/.tauri/ducat.key)"
```

> Senza questo secret la build CI fallisce (non può firmare gli aggiornamenti). Il file
> `~/.tauri/ducat.key` va salvato anche fuori dal repository (password manager o vault).

### 2. PAT per il bump automatico (solo se `main` è protetto)

Il bump di versione è **automatico**: il job `bump` di `release.yml` incrementa il **patch**
(`4.0.0` → `4.0.1`) a ogni push su `main` e committa `chore(release): <versione> [skip ci]`.
Il suffisso `[skip ci]` evita che il push del bump avvii un secondo giro di workflow: build e
release partono già nella stessa run, dal commit di bump.

Se `main` è protetto e il token predefinito non può pushare, serve un **Personal Access Token
(PAT)** con permesso `contents: write` (GitHub → Settings → Developer settings → Personal
access tokens). Senza il secret, il workflow usa `GITHUB_TOKEN`.

```bash
gh secret set RELEASE_PAT --body "ghp_..."
```

### 3. Pubblicare un aggiornamento

1. Push su `main`. `release.yml` esegue i controlli di qualità, incrementa la versione e da quel
   commit avvia `desktop.yml` (compila, firma e pubblica la release con `latest.json` e i bundle)
   e `ios.yml` (TestFlight).
2. Le installazioni con la versione precedente ricevono il prompt al successivo avvio.

Il confronto è **semver** e il bump automatico garantisce una versione crescente, quindi
**ogni push su `main` diventa un aggiornamento** per gli utenti installati. Se in futuro
servisse un controllo più fine (minor/major, o release solo su tag), basta sostituire il bump
patch con una gestione manuale/tag.

## File coinvolti

- `src-tauri/Cargo.toml` — dipendenze `tauri-plugin-updater`, `tauri-plugin-process` e `tauri-plugin-opener`.
- `src-tauri/src/lib.rs` — registrazione dei plugin.
- `src-tauri/capabilities/desktop.json` — permessi `updater:default` e `process:default`.
- `src-tauri/capabilities/default.json` — permesso `opener:default` per aprire le release dal browser.
- `src-tauri/tauri.conf.json` — `bundle.createUpdaterArtifacts`, `plugins.updater` (pubkey,
  endpoint, `requireSignedVersion`).
- `src/services/updaterService.js` (`canSelfUpdate`, `readBundleType`), `src/hooks/useUpdater.jsx` — logica client.
- `src/components/Update/*` — prompt, progress, voce «Aggiornamenti» e avviso per le installazioni da aggiornare a mano.
- `scripts/build-update-manifest.mjs` — genera `latest.json`.
- `scripts/bump-version.mjs` — incrementa il patch di versione (package.json, lockfile, Cargo.toml).
- `.github/workflows/release.yml` — a ogni push su `main`: controlli, bump di versione, poi build desktop e iOS.
- `.github/workflows/desktop.yml` — build macOS e Windows firmate, manifest + bundle (richiamato da `release.yml`).
  La cache Rust è separata per target e compilatore e non viene invalidata dal solo bump della versione di Ducat in `Cargo.lock`.

## Rigenerare le chiavi (solo se necessario)

```bash
npm run tauri signer generate -- -w ~/.tauri/ducat.key --ci
```

Poi sostituire il `pubkey` in `tauri.conf.json` con il contenuto di
`~/.tauri/ducat.key.pub` e aggiornare il secret CI. Le installazioni firmate con la
vecchia chiave non accetteranno più gli aggiornamenti firmati con la nuova.
