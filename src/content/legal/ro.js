/**
 * Romanian (ro-RO) privacy policy and terms of use.
 *
 * REVIEW REQUIRED: translated from the Italian/English source and not yet
 * checked by a native-speaking lawyer. Have it reviewed before release.
 */
export default {
  privacy: [
    {
      title: "Operatorul de date",
      paragraphs: [
        "Operatorul de date este {{entity}}, {{address}}. Pentru orice solicitare privind datele tale personale poți scrie la {{email}}.",
      ],
    },
    {
      title: "Ce date prelucrăm",
      paragraphs: [
        "{{app}} prelucrează doar ce îi trebuie aplicației pentru a funcționa: adresa ta de e-mail, un nume afișat opțional și tranzacțiile pe care le introduci (tip, sumă, monedă, categorie, descriere și dată), împreună cu bugetele și cheltuielile recurente pe care le setezi.",
        "Dacă te conectezi cu Google sau Apple, primim de la furnizorul ales un identificator al contului tău, adresa de e-mail (în cazul Apple, poate fi o adresă privată de redirecționare) și, dacă furnizorul le comunică, date de bază ale profilului, precum numele și imaginea. Le folosim doar pentru a-ți crea contul și a te conecta. {{app}} nu primește niciodată parola contului tău Google sau Apple. Pentru Apple păstrăm și o autorizație criptată, care servește doar la revocarea accesului atunci când deconectezi Apple de la cont sau ștergi contul.",
        "Aspectul, limba, preferințele de adăugare rapidă, modul de confidențialitate și tranzacțiile salvate offline, în așteptarea sincronizării, rămân pe dispozitiv (și sunt șterse atunci când îți ștergi contul). Dacă folosești {{app}} fără cont, toate datele tale (tranzacții, tranzacții recurente, bugete și preferințe) rămân doar pe dispozitiv și nu ne sunt trimise niciodată: le ștergi din profil sau le muți într-un cont, dacă decizi să creezi unul. Pe iOS, deblocarea cu Face ID sau Touch ID este gestionată în întregime de sistemul de operare: {{app}} nu citește și nu transmite date biometrice. Aplicația nu îți citește contactele, locația sau agenda, nu se conectează la conturi bancare și nu colectează date publicitare.",
        "Dacă scanezi un bon pe iOS, aplicația analizează pe dispozitiv fotografia pe care o selectezi sau o faci pentru a sugera o sumă, o descriere și o dată. Aplicația nu salvează și nu transmite imaginea. Datele pe care le confirmi sunt prelucrate la fel ca datele oricărei alte tranzacții.",
        "Dacă folosești dictarea vocală pe iOS sau pe Mac, sunetul este transcris prin recunoașterea vocală Apple (pe dispozitiv când este disponibilă, altfel prin serviciul Apple), iar textul este analizat pe dispozitivul tău pentru a sugera o sumă, o descriere, o dată și o categorie. Dacă folosești dictarea într-un browser sau pe alte sisteme pe care este disponibilă, sunetul este gestionat de recunoașterea vocală a browserului sau a sistemului, care îl poate trimite furnizorului său (de exemplu, Google pentru Chrome) conform politicii de confidențialitate a acestuia. {{app}} nu salvează și nu transmite înregistrări audio. Datele pe care le confirmi sunt prelucrate la fel ca datele oricărei alte tranzacții.",
      ],
    },
    {
      title: "Temei juridic și scop",
      paragraphs: [
        "Prelucrarea se bazează pe executarea contractului pe care îl accepți atunci când creezi un cont (art. 6 alin. (1) lit. (b) din RGPD): datele sunt folosite exclusiv pentru a te autentifica, a-ți salva tranzacțiile, a calcula statistici și bugete, a-ți sincroniza dispozitivele și a genera exporturile pe care le soliciți.",
        "Nu folosim datele tale pentru creare de profiluri, marketing sau decizii automatizate.",
      ],
    },
    {
      title: "Perioada de stocare",
      paragraphs: [
        "Datele rămân asociate contului tău până când îl ștergi. Din pagina Profil poți șterge contul în orice moment: profilul și tranzacțiile sunt șterse și nu mai pot fi recuperate. Copiile tehnice de siguranță sunt suprascrise conform calendarului furnizorului bazei de date.",
      ],
    },
    {
      title: "Destinatari",
      paragraphs: [
        "Supabase (PostgreSQL și autentificare) este furnizorul tehnic care găzduiește baza de date. Site-ul web este publicat prin Cloudflare (ducatapp.com). Programele de instalare și actualizările aplicației pentru computer sunt distribuite prin GitHub Releases: atunci când descarci aplicația sau cauți actualizări, GitHub primește adresa ta IP și datele tehnice ale solicitării. Nu vindem date și nu le partajăm cu agenți de publicitate sau cu intermediari de date.",
        "Dacă alegi să te conectezi cu Google sau Apple, furnizorul ales gestionează autentificarea, știe că te conectezi la {{app}} și primește datele tehnice ale solicitării, precum adresa ta IP, pe care le prelucrează conform propriei politici de confidențialitate. La conectare nu îi trimitem tranzacțiile, bugetele sau alte date financiare ale tale. Folosirea Google sau Apple este opțională.",
        "Dacă instalarea configurează un punct de raportare a erorilor, se trimit doar date tehnice despre eroare (mesaj, versiunea aplicației, pagina), niciodată conținutul tranzacțiilor.",
      ],
    },
    {
      title: "Transferuri în afara Uniunii Europene",
      paragraphs: [
        "Baza de date este găzduită în Uniunea Europeană. Furnizorii tehnici pot prelucra date și în afara UE, pe baza clauzelor contractuale standard ale Comisiei Europene.",
      ],
    },
    {
      title: "Drepturile tale",
      paragraphs: [
        "Poți solicita accesul, rectificarea, ștergerea, restricționarea, portabilitatea și te poți opune prelucrării scriind la {{email}}. Îți poți exporta datele în format JSON, CSV sau PDF direct din aplicație. Dacă consideri că prelucrarea nu respectă legea, poți depune o plângere la autoritatea națională de protecție a datelor.",
      ],
    },
    {
      title: "Securitate",
      paragraphs: [
        "Traficul este criptat cu HTTPS. Baza de date aplică reguli de acces la nivel de rând: fiecare cont poate citi și modifica doar propriile date.",
        "Supabase Auth gestionează autentificarea prin parolă. Dacă activezi conectarea rapidă pe iOS, aplicația salvează adresa ta de e-mail și parola în portchei doar pe acest dispozitiv. Pentru a te conecta, aplicația preia aceste date după ce îți confirmi identitatea cu Face ID, Touch ID sau codul de acces al dispozitivului. Poți alege să le salvezi și în aplicația Parole din iOS.",
        "Dacă activezi arhiva criptată, tranzacțiile, elementele recurente, bugetele și preferințele financiare sunt criptate pe dispozitivul tău înainte de sincronizare. Supabase păstrează asocierea cu contul tău, dar administratorii nu pot citi conținutul arhivei criptate. Copiile tehnice anterioare migrării respectă termenele de păstrare ale furnizorului.",
        "Pentru opțiunile de recuperare a arhivei, Supabase păstrează și lista dispozitivelor cu acces, cu o descriere criptată și momentul ultimei deblocări, precum și cheile de acces (passkeys) de recuperare pe care le adaugi: identificatorul cheii de acces, domeniul, o descriere criptată și cheia arhivei criptată cu cheia de acces. Fără cheia de acces sau codul de recuperare, aceste date nu permit citirea arhivei.",
      ],
    },
    {
      title: "Minori",
      paragraphs: [
        "{{app}} nu este destinată persoanelor sub 16 ani și nu colectează cu bună știință date de la minori.",
      ],
    },
    {
      title: "Modificări",
      paragraphs: [
        "Dacă această politică se modifică în mod substanțial, actualizarea este afișată în aplicație înainte ca modificările să intre în vigoare. Data de sus indică ultima revizuire.",
      ],
    },
  ],
  terms: [
    {
      title: "Obiect",
      paragraphs: [
        "{{app}} este o aplicație pentru urmărirea veniturilor și cheltuielilor personale, stabilirea bugetelor și consultarea statisticilor. Este gratuită și nu necesită nicio achiziție.",
      ],
    },
    {
      title: "Nu este consultanță financiară",
      paragraphs: [
        "{{app}} este un instrument informativ pentru gestiunea finanțelor personale. Nu oferă consultanță financiară, fiscală, juridică sau de investiții și nu înlocuiește un profesionist calificat.",
      ],
    },
    {
      title: "Cont și date de autentificare",
      paragraphs: [
        "Ești responsabil pentru corectitudinea datelor pe care le introduci și pentru confidențialitatea datelor de autentificare. Semnalează imediat la {{email}} orice acces neautorizat.",
      ],
    },
    {
      title: "Utilizare permisă",
      paragraphs: [
        "Te angajezi să nu folosești aplicația pentru activități ilicite, să nu încerci să accesezi conturile altor persoane și să nu perturbi funcționarea serviciului.",
      ],
    },
    {
      title: "Datele tale",
      paragraphs: [
        "Datele pe care le introduci rămân ale tale. Le poți exporta în orice moment și poți șterge contul din pagina Profil: ștergerea este definitivă și ireversibilă.",
      ],
    },
    {
      title: "Disponibilitatea serviciului",
      paragraphs: [
        "Aplicația depinde de servicii ale unor terți (Supabase pentru baza de date și autentificare, Cloudflare pentru site-ul web, GitHub pentru distribuirea aplicației pentru computer și a actualizărilor sale). Pot apărea întreruperi, lucrări de mentenanță sau modificări. Funcțiile se pot schimba în timp; versiunile pentru iOS și Mac App Store se actualizează prin App Store.",
      ],
    },
    {
      title: "Limitarea răspunderii",
      paragraphs: [
        "În limitele permise de lege, serviciul este oferit „ca atare” și nu răspundem pentru pierderi indirecte, pentru date introduse greșit sau pentru decizii luate pe baza statisticilor afișate.",
      ],
    },
    {
      title: "Proprietate intelectuală",
      paragraphs: [
        "Numele, sigla și codul aplicației sunt protejate de legislația aplicabilă. Codul este distribuit sub licența MIT; marca și identitatea vizuală nu sunt incluse în licență.",
      ],
    },
    {
      title: "Legea aplicabilă",
      paragraphs: [
        "Acești termeni sunt guvernați de legea italiană. Pentru consumatori rămâne competentă instanța locului de reședință sau de domiciliu, conform legislației aplicabile.",
      ],
    },
    {
      title: "Contact",
      paragraphs: [
        "Pentru întrebări despre acești termeni, scrie la {{email}}.",
      ],
    },
  ],
};
