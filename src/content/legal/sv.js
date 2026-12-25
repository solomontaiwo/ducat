/**
 * Swedish (sv-SE) privacy policy and terms of use.
 *
 * REVIEW REQUIRED: translated from the Italian/English source and not yet
 * checked by a native-speaking lawyer. Have it reviewed before release.
 */
export default {
  privacy: [
    {
      title: "Personuppgiftsansvarig",
      paragraphs: [
        "Personuppgiftsansvarig är {{entity}}, {{address}}. För alla frågor om dina personuppgifter kan du skriva till {{email}}.",
      ],
    },
    {
      title: "Vilka uppgifter vi behandlar",
      paragraphs: [
        "{{app}} behandlar bara det som appen behöver för att fungera: din e-postadress, ett valfritt visningsnamn och de transaktioner du anger (typ, belopp, valuta, kategori, beskrivning och datum), tillsammans med de budgetar och återkommande utgifter du ställer in.",
        "Om du loggar in med Google eller Apple får vi från den leverantör du väljer en identifierare för ditt konto, din e-postadress (med Apple kan det vara en privat vidarebefordringsadress) och, om leverantören delar dem, grundläggande profiluppgifter som namn och bild. Vi använder dem bara för att skapa ditt konto och logga in dig. {{app}} får aldrig lösenordet till ditt Google- eller Apple-konto. För Apple sparar vi också en krypterad auktorisering, som bara används för att återkalla åtkomsten när du kopplar bort Apple eller raderar ditt konto.",
        "Utseende, språk, inställningar för snabbtillägg, sekretessläge och transaktioner som sparats offline i väntan på synkronisering stannar på enheten (och raderas när du raderar ditt konto). Om du använder {{app}} utan konto stannar alla dina data (transaktioner, återkommande poster, budgetar och inställningar) endast på enheten och skickas aldrig till oss: du raderar dem i profilen eller flyttar dem till ett konto om du väljer att skapa ett. På iOS hanteras upplåsning med Face ID eller Touch ID helt av operativsystemet: {{app}} läser eller överför aldrig biometriska uppgifter. Appen läser inte dina kontakter, din plats eller adressbok, ansluter inte till bankkonton och samlar inte in reklamdata.",
        "Om du skannar ett kvitto på iOS analyserar appen fotot du väljer eller tar på din enhet för att föreslå belopp, beskrivning och datum. Appen sparar eller skickar inte bilden. Uppgifter som du bekräftar behandlas på samma sätt som för andra transaktioner.",
        "Om du använder röstdiktering på iOS eller Mac transkriberas ljudet via Apples taligenkänning (på enheten när det är tillgängligt, annars via Apples tjänst) och texten analyseras på din enhet för att föreslå belopp, beskrivning, datum och kategori. Om du använder diktering i en webbläsare, eller på andra system där det är tillgängligt, hanteras ljudet av webbläsarens eller systemets taligenkänning, som kan skicka det till sin leverantör (till exempel Google för Chrome) enligt leverantörens integritetspolicy. {{app}} sparar eller skickar inte ljudinspelningar. Uppgifter som du bekräftar behandlas på samma sätt som för andra transaktioner.",
      ],
    },
    {
      title: "Rättslig grund och ändamål",
      paragraphs: [
        "Behandlingen grundar sig på fullgörandet av det avtal du godkänner när du skapar ett konto (artikel 6.1 b GDPR): uppgifterna används uteslutande för att logga in dig, spara dina transaktioner, beräkna statistik och budgetar, synkronisera dina enheter och skapa de exporter du begär.",
        "Vi använder inte dina uppgifter för profilering, marknadsföring eller automatiserade beslut.",
      ],
    },
    {
      title: "Lagringstid",
      paragraphs: [
        "Uppgifterna förblir kopplade till ditt konto tills du raderar det. På profilsidan kan du när som helst radera kontot: profil och transaktioner tas bort och kan inte återställas. Tekniska säkerhetskopior skrivs över enligt databasleverantörens tidsplan.",
      ],
    },
    {
      title: "Mottagare",
      paragraphs: [
        "Supabase (PostgreSQL och autentisering) är den tekniska leverantör som driftar databasen. Webbplatsen publiceras via Cloudflare (ducatapp.com). Installationsprogram och uppdateringar för datorappen distribueras via GitHub Releases: när du laddar ner appen eller söker efter uppdateringar får GitHub din IP-adress och begärans tekniska uppgifter. Vi säljer inte uppgifter och delar dem inte med annonsörer eller datamäklare.",
        "Om du väljer att logga in med Google eller Apple sköter leverantören autentiseringen, vet att du loggar in på {{app}} och får begärans tekniska uppgifter, till exempel din IP-adress, som leverantören behandlar enligt sin egen integritetspolicy. Vid inloggningen skickar vi inte dina transaktioner, budgetar eller andra ekonomiska uppgifter till leverantören. Det är frivilligt att använda Google eller Apple.",
        "Om installationen konfigurerar en slutpunkt för felrapportering skickas bara tekniska uppgifter om felet (meddelande, appversion, sida), aldrig innehållet i transaktioner.",
      ],
    },
    {
      title: "Överföringar utanför Europeiska unionen",
      paragraphs: [
        "Databasen driftas inom Europeiska unionen. Tekniska leverantörer kan behandla uppgifter även utanför EU på grundval av Europeiska kommissionens standardavtalsklausuler.",
      ],
    },
    {
      title: "Dina rättigheter",
      paragraphs: [
        "Du kan begära tillgång, rättelse, radering, begränsning och dataportabilitet samt invända mot behandlingen genom att skriva till {{email}}. Du kan exportera dina uppgifter som JSON, CSV eller PDF direkt från appen. Om du anser att behandlingen inte följer lagstiftningen kan du lämna in ett klagomål till den nationella tillsynsmyndigheten för dataskydd.",
      ],
    },
    {
      title: "Säkerhet",
      paragraphs: [
        "Trafiken krypteras med HTTPS. Databasen tillämpar åtkomstregler per rad: varje konto kan bara läsa och ändra sina egna uppgifter.",
        "Supabase Auth hanterar inloggning med lösenord. Om du aktiverar snabbinloggning i iOS sparar appen din e-postadress och ditt lösenord i nyckelringen enbart på den här enheten. För att logga in dig hämtar appen uppgifterna när du har bekräftat din identitet med Face ID, Touch ID eller enhetens lösenkod. Du kan också välja att spara dem i Lösenord i iOS.",
        "Om du aktiverar det krypterade arkivet krypteras transaktioner, återkommande poster, budgetar och ekonomiska inställningar på din enhet innan de synkroniseras. Supabase behåller kopplingen till ditt konto, men administratörer kan inte läsa det krypterade arkivets innehåll. Tidigare tekniska kopior från före migreringen följer leverantörens lagringstider.",
        "För arkivets återställningsalternativ sparar Supabase också listan över enheter med åtkomst, med en krypterad beskrivning och tidpunkten för den senaste upplåsningen, samt de återställningsnycklar (passkeys) du lägger till: passkeyns ID, dess domän, en krypterad beskrivning och arkivnyckeln krypterad med passkeyn. Utan passkeyn eller återställningskoden går det inte att läsa arkivet med dessa uppgifter.",
      ],
    },
    {
      title: "Barn",
      paragraphs: [
        "{{app}} är inte avsedd för personer under 16 år och samlar inte medvetet in uppgifter från barn.",
      ],
    },
    {
      title: "Ändringar",
      paragraphs: [
        "Om den här policyn ändras väsentligt visas uppdateringen i appen innan ändringarna träder i kraft. Datumet högst upp anger den senaste revideringen.",
      ],
    },
  ],
  terms: [
    {
      title: "Vad det här är",
      paragraphs: [
        "{{app}} är en applikation för att hålla koll på personliga inkomster och utgifter, ställa in budgetar och läsa statistik. Den är gratis och kräver inget köp.",
      ],
    },
    {
      title: "Inte ekonomisk rådgivning",
      paragraphs: [
        "{{app}} är ett informativt verktyg för privatekonomi. Den ger inga finansiella, skattemässiga, juridiska eller investeringsrelaterade råd och ersätter inte en kvalificerad rådgivare.",
      ],
    },
    {
      title: "Konto och inloggningsuppgifter",
      paragraphs: [
        "Du ansvarar för att de uppgifter du anger är korrekta och för att dina inloggningsuppgifter hålls hemliga. Anmäl obehörig åtkomst till {{email}} direkt.",
      ],
    },
    {
      title: "Tillåten användning",
      paragraphs: [
        "Du förbinder dig att inte använda appen för olaglig verksamhet, att inte försöka få åtkomst till andras konton och att inte störa tjänstens funktion.",
      ],
    },
    {
      title: "Dina uppgifter",
      paragraphs: [
        "De uppgifter du anger förblir dina. Du kan exportera dem när som helst och radera kontot på profilsidan: raderingen är permanent och kan inte ångras.",
      ],
    },
    {
      title: "Tillgänglighet",
      paragraphs: [
        "Appen är beroende av tredjepartstjänster (Supabase för databas och autentisering, Cloudflare för webbplatsen, GitHub för att distribuera datorappen och dess uppdateringar). Avbrott, underhåll och ändringar kan förekomma. Funktioner kan ändras över tid; versionerna för iOS och Mac App Store uppdateras via App Store.",
      ],
    },
    {
      title: "Ansvarsbegränsning",
      paragraphs: [
        "I den utsträckning lagen tillåter tillhandahålls tjänsten ”i befintligt skick” och vi ansvarar inte för indirekta förluster, felaktigt angivna uppgifter eller beslut som fattats utifrån den statistik som visas.",
      ],
    },
    {
      title: "Immateriella rättigheter",
      paragraphs: [
        "Appens namn, logotyp och kod skyddas av gällande lagstiftning. Koden släpps under MIT-licensen; varumärket och den visuella identiteten omfattas inte av licensen.",
      ],
    },
    {
      title: "Tillämplig lag",
      paragraphs: [
        "Dessa villkor regleras av italiensk lag. För konsumenter förblir domstolen på deras hemvist eller bosättningsort behörig, i enlighet med tillämplig lagstiftning.",
      ],
    },
    {
      title: "Kontakt",
      paragraphs: [
        "Har du frågor om dessa villkor kan du skriva till {{email}}.",
      ],
    },
  ],
};
