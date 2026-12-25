/**
 * Privacy policy and terms of use.
 *
 * Italian and English live here (the source texts). Every other language is
 * a lazily loaded module in `./legal/<lng>.js` exposing `{ privacy, terms }`,
 * so the extra text never weighs on the main bundle. `{{app}}` is replaced
 * with the current product name at render time.
 *
 * The non-Italian/English translations were not reviewed by a native-speaking
 * lawyer: have them checked before release, and re-check them whenever the
 * source texts change.
 *
 * The controller data is the only part that changes from person to person:
 * check it before submitting the app, together with the Supabase region.
 */
export const PRIVACY_UPDATED_ISO = "2026-12-26";
export const TERMS_UPDATED_ISO = "2026-12-17";

export const LEGAL_ENTITY = {
  name: "Solomon Taiwo",
  address: "Torino, Italia",
  email: "support@ducatapp.com",
  jurisdiction: "Torino, Italia",
};

export const PRIVACY_SECTIONS = {
  it: [
    {
      title: "Titolare del trattamento",
      paragraphs: [
        "Il titolare del trattamento è {{entity}}, {{address}}. Per qualsiasi richiesta relativa ai dati personali puoi scrivere a {{email}}.",
      ],
    },
    {
      title: "Dati trattati",
      paragraphs: [
        "{{app}} tratta solo i dati necessari a far funzionare l’app: indirizzo email, nome visualizzato (facoltativo) e i movimenti che inserisci (tipo, importo, valuta, categoria, descrizione e data), insieme ai budget e alle spese ricorrenti che imposti.",
        "Se accedi con Google o Apple, riceviamo dal fornitore scelto un identificativo del tuo account, l’indirizzo email (con Apple può essere un indirizzo di inoltro privato) e, se il fornitore li comunica, dati di base del profilo come nome e immagine. Li usiamo solo per creare il tuo account e farti accedere. {{app}} non riceve mai la password del tuo account Google o Apple. Per Apple conserviamo anche un’autorizzazione cifrata, che serve solo a revocare l’accesso quando scolleghi Apple o elimini l’account.",
        "Tema, lingua, preferenze di inserimento rapido, modalità privacy ed eventuali movimenti salvati offline in attesa di sincronizzazione restano sul dispositivo (e vengono eliminati quando cancelli l’account). Se usi {{app}} senza account, tutti i tuoi dati (movimenti, ricorrenze, budget e preferenze) restano solo sul dispositivo e non ci vengono mai inviati: li elimini dal profilo, oppure li sposti in un account quando decidi di crearne uno. Su iOS lo sblocco con Face ID o Touch ID è gestito interamente dal sistema operativo: {{app}} non legge né trasmette dati biometrici. L’app non legge la tua rubrica, la posizione o i contatti, non accede ai conti bancari e non raccoglie dati pubblicitari.",
        "Se usi la scansione degli scontrini su iOS, l’app analizza sul dispositivo la foto che selezioni o acquisisci per proporti importo, descrizione e data. L’app non salva né invia l’immagine. I dati che confermi vengono trattati come quelli di qualsiasi altro movimento.",
        "Se usi la dettatura vocale su iOS o su Mac, l’audio viene trascritto tramite il riconoscimento vocale di Apple (sul dispositivo quando disponibile, altrimenti tramite i servizi Apple) e il testo viene interpretato sul dispositivo per proporti importo, descrizione, data e categoria. Se usi la dettatura in un browser, o su altri sistemi in cui è disponibile, l’audio è gestito dal riconoscimento vocale del browser o del sistema, che può inviarlo al proprio fornitore (per esempio Google per Chrome) secondo la relativa informativa sulla privacy. {{app}} non salva né invia le registrazioni audio. I dati che confermi vengono trattati come quelli di qualsiasi altro movimento.",
      ],
    },
    {
      title: "Base giuridica e finalità",
      paragraphs: [
        "Il trattamento si basa sull’esecuzione del contratto che accetti creando un account (art. 6, par. 1, lett. b, GDPR): i dati servono esclusivamente per autenticarti, salvare i movimenti, calcolare statistiche e budget, sincronizzare i dispositivi e generare gli export che richiedi.",
        "Non usiamo i tuoi dati per profilazione, marketing o decisioni automatizzate.",
      ],
    },
    {
      title: "Conservazione",
      paragraphs: [
        "I dati restano associati al tuo account finché non lo elimini. Dalla pagina Profilo puoi eliminare l’account in qualsiasi momento: profilo e movimenti vengono cancellati e non sono più recuperabili. Eventuali copie tecniche di sicurezza vengono sovrascritte secondo i tempi del fornitore del database.",
      ],
    },
    {
      title: "Destinatari",
      paragraphs: [
        "Supabase (PostgreSQL e autenticazione) è il fornitore tecnico che ospita il database. Il sito web è pubblicato tramite Cloudflare (ducatapp.com). Gli installer e gli aggiornamenti dell’app desktop sono distribuiti tramite GitHub Releases: quando scarichi l’app o controlli gli aggiornamenti, GitHub riceve l’indirizzo IP e i dati tecnici della richiesta. Non vendiamo né condividiamo dati con inserzionisti o data broker.",
        "Se scegli di accedere con Google o Apple, il fornitore scelto gestisce l’autenticazione, sa che accedi a {{app}} e riceve i dati tecnici della richiesta, come l’indirizzo IP, che tratta secondo la propria informativa sulla privacy. Per l’accesso non gli inviamo movimenti, budget o altri dati finanziari. Usare Google o Apple è facoltativo.",
        "Se l’installazione configura un endpoint di segnalazione errori, vengono inviati solo dati tecnici sull’errore (messaggio, versione dell’app, pagina), senza il contenuto dei movimenti.",
      ],
    },
    {
      title: "Trasferimenti fuori dall’Unione europea",
      paragraphs: [
        "Il database è ospitato nell’Unione europea. I fornitori tecnici possono trattare dati anche fuori dall’UE sulla base delle clausole contrattuali standard della Commissione europea.",
      ],
    },
    {
      title: "I tuoi diritti",
      paragraphs: [
        "Puoi chiedere accesso, rettifica, cancellazione, limitazione, portabilità e opposizione al trattamento scrivendo a {{email}}. Puoi esportare i tuoi dati in JSON, CSV o PDF direttamente dall’app. Se ritieni che il trattamento non rispetti la normativa puoi proporre reclamo al Garante per la protezione dei dati personali o all’autorità di controllo del tuo Paese.",
      ],
    },
    {
      title: "Sicurezza",
      paragraphs: [
        "Il traffico è cifrato con HTTPS. Il database applica regole di accesso per riga: ogni account vede e modifica solo i propri dati.",
        "Supabase Auth gestisce l’autenticazione con password. Se attivi l’accesso rapido su iOS, l’app salva email e password nel Portachiavi solo su questo dispositivo. Per farti accedere, l’app recupera le credenziali dopo che hai confermato la tua identità con Face ID, Touch ID o il codice del dispositivo. Puoi anche scegliere di salvarle nelle Password di iOS.",
        "Se attivi l’archivio cifrato, movimenti, ricorrenze, budget e preferenze finanziarie vengono cifrati sul dispositivo prima della sincronizzazione. Supabase conserva l’associazione con il tuo account, ma gli amministratori non possono leggere il contenuto dell’archivio cifrato. Eventuali copie tecniche precedenti alla migrazione seguono i tempi di conservazione del fornitore.",
        "Per le opzioni di recupero dell’archivio, Supabase conserva anche l’elenco dei dispositivi con accesso, con una descrizione cifrata e la data dell’ultimo sblocco, e le passkey di recupero che aggiungi: identificativo della passkey, dominio, descrizione cifrata e chiave dell’archivio cifrata con la passkey. Senza la passkey o il codice di recupero questi dati non permettono di leggere l’archivio.",
      ],
    },
    {
      title: "Minori",
      paragraphs: [
        "{{app}} non è destinata a persone di età inferiore a 16 anni e non raccoglie consapevolmente dati di minori.",
      ],
    },
    {
      title: "Modifiche",
      paragraphs: [
        "Se questa informativa cambia in modo sostanziale, l’aggiornamento viene mostrato nell’app prima che le modifiche diventino effettive. La data in cima indica l’ultima revisione.",
      ],
    },
  ],
  en: [
    {
      title: "Data controller",
      paragraphs: [
        "The data controller is {{entity}}, {{address}}. For any request about your personal data you can write to {{email}}.",
      ],
    },
    {
      title: "What we process",
      paragraphs: [
        "{{app}} processes only what the app needs to work: your email address, an optional display name and the transactions you enter (type, amount, currency, category, description and date), together with the budgets and recurring expenses you set.",
        "If you sign in with Google or Apple, we receive from the provider you choose an identifier for your account, your email address (with Apple, this may be a private relay address) and, if the provider shares them, basic profile details such as your name and picture. We use them only to create your account and sign you in. {{app}} never receives the password of your Google or Apple account. For Apple, we also keep an encrypted authorization, used only to revoke access when you unlink Apple or delete your account.",
        "Theme, language, quick-add preferences, privacy mode and any movements queued offline while waiting to sync stay on the device (and are cleared when you delete your account). If you use {{app}} without an account, all your data (movements, recurring rules, budgets and preferences) stays on the device only and is never sent to us: you delete it from the profile, or move it into an account if you decide to create one. On iOS, Face ID and Touch ID unlock are handled entirely by the operating system: {{app}} never reads or transmits biometric data. The app does not read your contacts, location or address book, does not connect to bank accounts and does not collect advertising data.",
        "If you use receipt scanning on iOS, the app processes the photo you select or capture locally on your device to suggest an amount, description and date. The app does not save or transmit the image. Any details you confirm are handled like any other transaction data.",
        "If you use voice dictation on iOS or Mac, audio is transcribed through Apple’s speech recognition (on your device when available, otherwise through Apple’s speech service) and the transcript is parsed on your device to suggest an amount, description, date and category. If you use dictation in a browser, or on other systems where it is available, audio is handled by the speech recognition of the browser or system, which may send it to its provider (for example, Google for Chrome) under that provider’s privacy policy. {{app}} does not save or transmit audio recordings. Any details you confirm are handled like any other transaction data.",
      ],
    },
    {
      title: "Legal basis and purpose",
      paragraphs: [
        "Processing is based on performing the contract you accept when creating an account (Art. 6(1)(b) GDPR): the data is used only to sign you in, store your transactions, compute statistics and budgets, sync your devices and produce the exports you ask for.",
        "We do not use your data for profiling, marketing or automated decisions.",
      ],
    },
    {
      title: "Retention",
      paragraphs: [
        "Data stays linked to your account until you delete it. From the Profile page you can delete the account at any time: profile and transactions are erased and cannot be recovered. Technical backups are overwritten according to the database provider's schedule.",
      ],
    },
    {
      title: "Recipients",
      paragraphs: [
        "Supabase (PostgreSQL and authentication) is the technical provider hosting the database. The website is published through Cloudflare (ducatapp.com). Desktop installers and updates are distributed through GitHub Releases: when you download the app or check for updates, GitHub receives your IP address and the technical details of the request. We do not sell or share data with advertisers or data brokers.",
        "If you choose to sign in with Google or Apple, that provider handles authentication, knows that you are signing in to {{app}} and receives the technical details of the request, such as your IP address, which it processes under its own privacy policy. We do not send it your transactions, budgets or other financial data as part of sign-in. Using Google or Apple is optional.",
        "If the installation configures an error-reporting endpoint, only technical data about the error is sent (message, app version, page), never transaction contents.",
      ],
    },
    {
      title: "Transfers outside the European Union",
      paragraphs: [
        "The database is hosted in the European Union. Technical providers may process data outside the EU under the European Commission's standard contractual clauses.",
      ],
    },
    {
      title: "Your rights",
      paragraphs: [
        "You can request access, rectification, erasure, restriction, portability and object to processing by writing to {{email}}. You can export your data as JSON, CSV or PDF from the app. If you believe processing does not comply with the law, you can lodge a complaint with your national data protection authority.",
      ],
    },
    {
      title: "Security",
      paragraphs: [
        "Traffic is encrypted with HTTPS. The database enforces row level security: each account can only read and change its own data.",
        "Supabase Auth handles password authentication. If you enable quick sign-in on iOS, the app stores your email address and password in the Keychain on this device only. To sign you in, the app retrieves these credentials after you confirm your identity with Face ID, Touch ID or your device passcode. You can also choose to save them in Passwords on iOS.",
        "If you enable the encrypted archive, transactions, recurring items, budgets and financial preferences are encrypted on your device before syncing. Supabase keeps the archive linked to your account, but administrators can’t read its encrypted contents. Earlier technical backups follow the database provider’s retention schedule.",
        "For the archive recovery options, Supabase also keeps the list of devices with access, with an encrypted description and the time of the last unlock, and any recovery passkeys you add: the passkey ID, its domain, an encrypted description and the archive key encrypted with the passkey. Without the passkey or the recovery code, this data cannot be used to read the archive.",
      ],
    },
    {
      title: "Children",
      paragraphs: [
        "{{app}} is not intended for people under 16 and does not knowingly collect data from children.",
      ],
    },
    {
      title: "Changes",
      paragraphs: [
        "If this policy changes materially, the update is shown in the app before it takes effect. The date at the top is the last revision.",
      ],
    },
  ],
};

const TERMS = {
  it: [
    {
      title: "Oggetto",
      paragraphs: [
        "{{app}} è un’applicazione per tenere traccia di entrate e spese personali, impostare budget e consultare statistiche. È gratuita e non richiede alcun acquisto.",
      ],
    },
    {
      title: "Non è consulenza finanziaria",
      paragraphs: [
        "{{app}} è uno strumento informativo di gestione personale. Non offre consulenza finanziaria, fiscale, legale o di investimento e non sostituisce un professionista abilitato.",
      ],
    },
    {
      title: "Account e credenziali",
      paragraphs: [
        "Sei responsabile della correttezza dei dati che inserisci e della riservatezza delle credenziali. Segnala subito a {{email}} un eventuale accesso non autorizzato.",
      ],
    },
    {
      title: "Uso consentito",
      paragraphs: [
        "Ti impegni a non usare l’app per attività illecite, a non tentare di accedere agli account altrui e a non interferire con il funzionamento del servizio.",
      ],
    },
    {
      title: "I tuoi dati",
      paragraphs: [
        "I dati che inserisci restano tuoi. Puoi esportarli in qualsiasi momento e puoi eliminare l’account dalla pagina Profilo: l’operazione è definitiva e non è reversibile.",
      ],
    },
    {
      title: "Disponibilità del servizio",
      paragraphs: [
        "L’app dipende da servizi di terze parti (Supabase per il database e l’autenticazione, Cloudflare per il sito, GitHub per distribuire l’app desktop e i suoi aggiornamenti). Possono esserci interruzioni, manutenzioni o modifiche. Le funzioni possono cambiare nel tempo; le versioni per iOS e dal Mac App Store si aggiornano tramite l’App Store.",
      ],
    },
    {
      title: "Limitazione di responsabilità",
      paragraphs: [
        "Nei limiti consentiti dalla legge, il servizio è fornito “così com’è” e non rispondiamo di perdite indirette, di dati inseriti in modo errato o di decisioni prese sulla base delle statistiche mostrate.",
      ],
    },
    {
      title: "Proprietà intellettuale",
      paragraphs: [
        "Il nome, il logo e il codice dell’app sono protetti dalle norme applicabili. Il codice è distribuito con licenza MIT; il marchio e l’identità visiva non sono inclusi nella licenza.",
      ],
    },
    {
      title: "Legge applicabile",
      paragraphs: [
        "Questi termini sono regolati dalla legge italiana. Per i consumatori resta competente il giudice del luogo di residenza o domicilio, come previsto dalla normativa applicabile.",
      ],
    },
    {
      title: "Contatti",
      paragraphs: [
        "Per domande su questi termini scrivi a {{email}}.",
      ],
    },
  ],
  en: [
    {
      title: "What this is",
      paragraphs: [
        "{{app}} is an application to track personal income and expenses, set budgets and read statistics. It is free and requires no purchase.",
      ],
    },
    {
      title: "Not financial advice",
      paragraphs: [
        "{{app}} is an informational personal-finance tool. It does not provide financial, tax, legal or investment advice and does not replace a qualified professional.",
      ],
    },
    {
      title: "Account and credentials",
      paragraphs: [
        "You are responsible for the accuracy of the data you enter and for keeping your credentials confidential. Report any unauthorised access to {{email}} right away.",
      ],
    },
    {
      title: "Acceptable use",
      paragraphs: [
        "You agree not to use the app for unlawful activity, not to attempt to access other people's accounts and not to interfere with the service.",
      ],
    },
    {
      title: "Your data",
      paragraphs: [
        "The data you enter remains yours. You can export it at any time and delete the account from the Profile page: deletion is permanent and cannot be undone.",
      ],
    },
    {
      title: "Availability",
      paragraphs: [
        "The app depends on third-party services (Supabase for the database and authentication, Cloudflare for the website, GitHub to distribute the desktop app and its updates). Interruptions, maintenance and changes may occur. Features may change over time; the iOS and Mac App Store versions are updated through the App Store.",
      ],
    },
    {
      title: "Limitation of liability",
      paragraphs: [
        "To the extent permitted by law, the service is provided “as is” and we are not liable for indirect losses, for data entered incorrectly or for decisions taken on the basis of the statistics shown.",
      ],
    },
    {
      title: "Intellectual property",
      paragraphs: [
        "The app's name, logo and code are protected by applicable law. The code is released under the MIT licence; the trademark and visual identity are not covered by that licence.",
      ],
    },
    {
      title: "Governing law",
      paragraphs: [
        "These terms are governed by Italian law. For consumers, the court of their place of residence or domicile remains competent, as required by applicable law.",
      ],
    },
    {
      title: "Contact",
      paragraphs: [
        "For questions about these terms write to {{email}}.",
      ],
    },
  ],
};

export const TERMS_SECTIONS = TERMS;

const translated = import.meta.glob("./legal/*.js");

/** Sections for one language that are available without loading anything. */
export const bundledLegal = (language) =>
  PRIVACY_SECTIONS[language] ? { privacy: PRIVACY_SECTIONS[language], terms: TERMS[language] } : null;

/**
 * Both documents for a language. Italian and English resolve immediately;
 * the others are fetched on demand. Falls back to English if a language has
 * no legal module yet.
 */
export const loadLegal = async (language) => {
  const bundled = bundledLegal(language);
  if (bundled) return bundled;
  const load = translated[`./legal/${language}.js`];
  if (!load) return bundledLegal("en");
  return (await load()).default;
};
