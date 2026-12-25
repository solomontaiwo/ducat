/**
 * Dutch (nl-NL) privacy policy and terms of use.
 *
 * REVIEW REQUIRED: translated from the Italian/English source and not yet
 * checked by a native-speaking lawyer. Have it reviewed before release.
 */
export default {
  privacy: [
    {
      title: "Verwerkingsverantwoordelijke",
      paragraphs: [
        "De verwerkingsverantwoordelijke is {{entity}}, {{address}}. Voor elk verzoek over je persoonsgegevens kun je schrijven naar {{email}}.",
      ],
    },
    {
      title: "Welke gegevens we verwerken",
      paragraphs: [
        "{{app}} verwerkt alleen wat de app nodig heeft om te werken: je e-mailadres, een optionele weergavenaam en de transacties die je invoert (type, bedrag, valuta, categorie, omschrijving en datum), samen met de budgetten en terugkerende uitgaven die je instelt.",
        "Als je inlogt met Google of Apple, ontvangen we van de gekozen aanbieder een identificatie van je account, je e-mailadres (bij Apple kan dit een privé-doorstuuradres zijn) en, als de aanbieder die deelt, basisgegevens van je profiel, zoals je naam en afbeelding. We gebruiken ze alleen om je account aan te maken en je in te loggen. {{app}} ontvangt nooit het wachtwoord van je Google- of Apple-account. Voor Apple bewaren we ook een versleutelde autorisatie, die alleen dient om de toegang in te trekken wanneer je Apple ontkoppelt of je account verwijdert.",
        "Weergave, taal, voorkeuren voor snel toevoegen, privacymodus en offline opgeslagen transacties die op synchronisatie wachten, blijven op het apparaat (en worden gewist wanneer je je account verwijdert). Als je {{app}} zonder account gebruikt, blijven al je gegevens (transacties, terugkerende posten, budgetten en voorkeuren) alleen op het apparaat en worden ze nooit naar ons verzonden: je verwijdert ze via het profiel of zet ze over naar een account als je er een aanmaakt. Op iOS wordt ontgrendelen met Face ID of Touch ID volledig door het besturingssysteem afgehandeld: {{app}} leest of verzendt nooit biometrische gegevens. De app leest je contacten, locatie of adresboek niet, maakt geen verbinding met bankrekeningen en verzamelt geen advertentiegegevens.",
        "Als je op iOS een bon scant, analyseert de app de foto die je selecteert of maakt op je apparaat om een bedrag, omschrijving en datum voor te stellen. De app slaat de afbeelding niet op en verstuurt deze niet. Gegevens die je bevestigt, worden op dezelfde manier verwerkt als andere transactiegegevens.",
        "Als je op iOS of Mac spraakdictatie gebruikt, wordt de audio getranscribeerd via de spraakherkenning van Apple (op je apparaat wanneer beschikbaar, anders via de spraakdienst van Apple) en wordt de tekst op je apparaat verwerkt om een bedrag, omschrijving, datum en categorie voor te stellen. Als je dictatie gebruikt in een browser, of op andere systemen waar deze beschikbaar is, wordt de audio verwerkt door de spraakherkenning van de browser of het systeem, die de audio naar de eigen aanbieder kan sturen (bijvoorbeeld Google bij Chrome) volgens het privacybeleid van die aanbieder. {{app}} slaat geen audio-opnamen op en verzendt deze niet. Gegevens die je bevestigt, worden op dezelfde manier verwerkt als andere transactiegegevens.",
      ],
    },
    {
      title: "Rechtsgrond en doel",
      paragraphs: [
        "De verwerking is gebaseerd op de uitvoering van de overeenkomst die je aangaat door een account aan te maken (art. 6, lid 1, onder b, AVG): de gegevens worden uitsluitend gebruikt om je in te loggen, je transacties op te slaan, statistieken en budgetten te berekenen, je apparaten te synchroniseren en de exports te maken waar je om vraagt.",
        "We gebruiken je gegevens niet voor profilering, marketing of geautomatiseerde besluitvorming.",
      ],
    },
    {
      title: "Bewaartermijn",
      paragraphs: [
        "Gegevens blijven aan je account gekoppeld totdat je het verwijdert. Op de profielpagina kun je het account op elk moment verwijderen: profiel en transacties worden gewist en kunnen niet worden hersteld. Technische back-ups worden overschreven volgens het schema van de databaseleverancier.",
      ],
    },
    {
      title: "Ontvangers",
      paragraphs: [
        "Supabase (PostgreSQL en authenticatie) is de technische leverancier die de database host. De website wordt gepubliceerd via Cloudflare (ducatapp.com). Installatieprogramma’s en updates van de computer-app worden verspreid via GitHub Releases: wanneer je de app downloadt of op updates controleert, ontvangt GitHub je IP-adres en de technische gegevens van het verzoek. We verkopen geen gegevens en delen ze niet met adverteerders of datahandelaren.",
        "Als je ervoor kiest om in te loggen met Google of Apple, verzorgt de gekozen aanbieder de authenticatie, weet deze dat je inlogt bij {{app}} en ontvangt deze de technische gegevens van het verzoek, zoals je IP-adres, die volgens het eigen privacybeleid van de aanbieder worden verwerkt. Bij het inloggen sturen we geen transacties, budgetten of andere financiële gegevens naar de aanbieder. Het gebruik van Google of Apple is optioneel.",
        "Als de installatie een eindpunt voor foutrapportage configureert, worden alleen technische gegevens over de fout verzonden (bericht, appversie, pagina), nooit de inhoud van transacties.",
      ],
    },
    {
      title: "Doorgifte buiten de Europese Unie",
      paragraphs: [
        "De database wordt gehost in de Europese Unie. Technische leveranciers kunnen gegevens ook buiten de EU verwerken op grond van de standaardcontractbepalingen van de Europese Commissie.",
      ],
    },
    {
      title: "Je rechten",
      paragraphs: [
        "Je kunt inzage, rectificatie, wissing, beperking en overdraagbaarheid vragen en bezwaar maken tegen de verwerking door te schrijven naar {{email}}. Je kunt je gegevens rechtstreeks vanuit de app exporteren als JSON, CSV of PDF. Als je vindt dat de verwerking niet aan de wet voldoet, kun je een klacht indienen bij de nationale toezichthouder voor gegevensbescherming.",
      ],
    },
    {
      title: "Beveiliging",
      paragraphs: [
        "Het verkeer wordt versleuteld met HTTPS. De database past toegangsregels per rij toe: elk account kan alleen zijn eigen gegevens lezen en wijzigen.",
        "Supabase Auth verzorgt de aanmelding met een wachtwoord. Als je snel inloggen op iOS inschakelt, bewaart de app je e-mailadres en wachtwoord alleen in de sleutelhanger van dit apparaat. Om je in te loggen haalt de app deze gegevens op nadat je je identiteit hebt bevestigd met Face ID, Touch ID of de toegangscode van je apparaat. Je kunt ze ook opslaan in Wachtwoorden op iOS.",
        "Als je het versleutelde archief inschakelt, worden transacties, terugkerende regels, budgetten en financiële voorkeuren op je apparaat versleuteld voordat ze worden gesynchroniseerd. Supabase bewaart de koppeling met je account, maar beheerders kunnen de versleutelde inhoud van het archief niet lezen. Eerdere technische kopieën van vóór de migratie volgen de bewaartermijnen van de leverancier.",
        "Voor de herstelopties van het archief bewaart Supabase ook de lijst met apparaten met toegang, met een versleutelde omschrijving en het tijdstip van de laatste ontgrendeling, en de herstelpasskeys die je toevoegt: de passkey-ID, het domein, een versleutelde omschrijving en de met de passkey versleutelde archiefsleutel. Zonder de passkey of de herstelcode kunnen deze gegevens niet worden gebruikt om het archief te lezen.",
      ],
    },
    {
      title: "Minderjarigen",
      paragraphs: [
        "{{app}} is niet bedoeld voor personen onder de 16 jaar en verzamelt niet bewust gegevens van kinderen.",
      ],
    },
    {
      title: "Wijzigingen",
      paragraphs: [
        "Als dit beleid wezenlijk verandert, wordt de update in de app getoond voordat de wijzigingen ingaan. De datum bovenaan geeft de laatste herziening aan.",
      ],
    },
  ],
  terms: [
    {
      title: "Waar het om gaat",
      paragraphs: [
        "{{app}} is een applicatie om persoonlijke inkomsten en uitgaven bij te houden, budgetten in te stellen en statistieken te bekijken. Ze is gratis en vereist geen aankoop.",
      ],
    },
    {
      title: "Geen financieel advies",
      paragraphs: [
        "{{app}} is een informatief hulpmiddel voor persoonlijk geldbeheer. Het geeft geen financieel, fiscaal, juridisch of beleggingsadvies en vervangt geen gekwalificeerde professional.",
      ],
    },
    {
      title: "Account en inloggegevens",
      paragraphs: [
        "Je bent verantwoordelijk voor de juistheid van de gegevens die je invoert en voor de vertrouwelijkheid van je inloggegevens. Meld onbevoegde toegang direct aan {{email}}.",
      ],
    },
    {
      title: "Toegestaan gebruik",
      paragraphs: [
        "Je stemt ermee in de app niet te gebruiken voor onwettige activiteiten, niet te proberen toegang te krijgen tot de accounts van anderen en de werking van de dienst niet te verstoren.",
      ],
    },
    {
      title: "Je gegevens",
      paragraphs: [
        "De gegevens die je invoert, blijven van jou. Je kunt ze op elk moment exporteren en het account verwijderen via de profielpagina: verwijderen is definitief en kan niet ongedaan worden gemaakt.",
      ],
    },
    {
      title: "Beschikbaarheid",
      paragraphs: [
        "De app is afhankelijk van diensten van derden (Supabase voor de database en authenticatie, Cloudflare voor de website, GitHub om de computer-app en de updates te verspreiden). Onderbrekingen, onderhoud en wijzigingen kunnen voorkomen. Functies kunnen in de loop van de tijd veranderen; de versies voor iOS en de Mac App Store worden bijgewerkt via de App Store.",
      ],
    },
    {
      title: "Beperking van aansprakelijkheid",
      paragraphs: [
        "Voor zover de wet dat toestaat, wordt de dienst geleverd “zoals hij is” en zijn wij niet aansprakelijk voor indirecte schade, voor onjuist ingevoerde gegevens of voor beslissingen die zijn genomen op basis van de getoonde statistieken.",
      ],
    },
    {
      title: "Intellectueel eigendom",
      paragraphs: [
        "De naam, het logo en de code van de app worden beschermd door de toepasselijke wetgeving. De code wordt uitgebracht onder de MIT-licentie; het merk en de visuele identiteit vallen niet onder die licentie.",
      ],
    },
    {
      title: "Toepasselijk recht",
      paragraphs: [
        "Op deze voorwaarden is Italiaans recht van toepassing. Voor consumenten blijft de rechter van hun woonplaats of verblijfplaats bevoegd, zoals de toepasselijke wetgeving voorschrijft.",
      ],
    },
    {
      title: "Contact",
      paragraphs: [
        "Heb je vragen over deze voorwaarden, schrijf dan naar {{email}}.",
      ],
    },
  ],
};
