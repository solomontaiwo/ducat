/**
 * Polish (pl-PL) privacy policy and terms of use.
 *
 * REVIEW REQUIRED: translated from the Italian/English source and not yet
 * checked by a native-speaking lawyer. Have it reviewed before release.
 */
export default {
  privacy: [
    {
      title: "Administrator danych",
      paragraphs: [
        "Administratorem danych jest {{entity}}, {{address}}. W sprawach dotyczących Twoich danych osobowych możesz napisać na adres {{email}}.",
      ],
    },
    {
      title: "Jakie dane przetwarzamy",
      paragraphs: [
        "{{app}} przetwarza tylko dane potrzebne do działania aplikacji: Twój adres e-mail, opcjonalną nazwę wyświetlaną oraz wprowadzane przez Ciebie transakcje (rodzaj, kwotę, walutę, kategorię, opis i datę), a także ustawione przez Ciebie budżety i wydatki cykliczne.",
        "Jeśli logujesz się przez Google lub Apple, otrzymujemy od wybranego dostawcy identyfikator Twojego konta, adres e-mail (w przypadku Apple może to być prywatny adres przekierowujący) oraz, jeśli dostawca je przekazuje, podstawowe dane profilu, takie jak imię i nazwisko oraz zdjęcie. Używamy ich wyłącznie do utworzenia Twojego konta i logowania. {{app}} nigdy nie otrzymuje hasła do Twojego konta Google lub Apple. W przypadku Apple przechowujemy też zaszyfrowaną autoryzację, która służy wyłącznie do cofnięcia dostępu, gdy odłączysz Apple lub usuniesz konto.",
        "Motyw, język, preferencje szybkiego dodawania, tryb prywatności, transakcje zapisane offline i oczekujące na synchronizację pozostają na urządzeniu (i są usuwane po usunięciu konta). Jeśli korzystasz z {{app}} bez konta, wszystkie Twoje dane (transakcje, płatności cykliczne, budżety i preferencje) pozostają wyłącznie na urządzeniu i nigdy nie są do nas wysyłane: usuwasz je w profilu albo przenosisz na konto, jeśli zdecydujesz się je utworzyć. W systemie iOS odblokowywanie za pomocą Face ID lub Touch ID jest w całości obsługiwane przez system operacyjny: {{app}} nie odczytuje ani nie przesyła danych biometrycznych. Aplikacja nie odczytuje Twoich kontaktów ani książki adresowej, nie sprawdza Twojej lokalizacji, nie łączy się z kontami bankowymi i nie zbiera danych reklamowych.",
        "Jeśli skanujesz paragon w systemie iOS, aplikacja analizuje na urządzeniu wybrane lub zrobione przez Ciebie zdjęcie, aby zaproponować kwotę, opis i datę. Aplikacja nie zapisuje ani nie przesyła obrazu. Potwierdzone dane są przetwarzane tak samo jak dane innych transakcji.",
        "Jeśli korzystasz z dyktowania głosowego w systemie iOS lub na Macu, dźwięk jest transkrybowany przez funkcję rozpoznawania mowy Apple (na urządzeniu, gdy jest to dostępne, a w przeciwnym razie przez usługę Apple), a tekst jest analizowany na Twoim urządzeniu, aby zaproponować kwotę, opis, datę i kategorię. Jeśli korzystasz z dyktowania w przeglądarce lub w innych systemach, w których jest dostępne, dźwięk obsługuje funkcja rozpoznawania mowy przeglądarki lub systemu, która może wysłać go do swojego dostawcy (na przykład Google w przypadku Chrome) zgodnie z jego polityką prywatności. {{app}} nie zapisuje ani nie przesyła nagrań audio. Potwierdzone dane są przetwarzane tak samo jak dane innych transakcji.",
      ],
    },
    {
      title: "Podstawa prawna i cel",
      paragraphs: [
        "Przetwarzanie opiera się na wykonaniu umowy, którą zawierasz, zakładając konto (art. 6 ust. 1 lit. b RODO): dane służą wyłącznie do uwierzytelniania, zapisywania transakcji, obliczania statystyk i budżetów, synchronizowania urządzeń oraz tworzenia eksportów, o które prosisz.",
        "Nie wykorzystujemy Twoich danych do profilowania, marketingu ani zautomatyzowanego podejmowania decyzji.",
      ],
    },
    {
      title: "Okres przechowywania",
      paragraphs: [
        "Dane pozostają powiązane z Twoim kontem, dopóki go nie usuniesz. Na stronie Profil możesz w każdej chwili usunąć konto: profil i transakcje zostaną skasowane i nie będzie można ich odzyskać. Techniczne kopie zapasowe są nadpisywane zgodnie z harmonogramem dostawcy bazy danych.",
      ],
    },
    {
      title: "Odbiorcy danych",
      paragraphs: [
        "Supabase (PostgreSQL i uwierzytelnianie) to dostawca techniczny, który hostuje bazę danych. Strona internetowa jest publikowana przez Cloudflare (ducatapp.com). Instalatory i aktualizacje aplikacji na komputer są dystrybuowane przez GitHub Releases: gdy pobierasz aplikację lub sprawdzasz aktualizacje, GitHub otrzymuje Twój adres IP i techniczne dane żądania. Nie sprzedajemy danych ani nie udostępniamy ich reklamodawcom ani brokerom danych.",
        "Jeśli zdecydujesz się logować przez Google lub Apple, wybrany dostawca obsługuje uwierzytelnianie, wie, że logujesz się do {{app}}, i otrzymuje techniczne dane żądania, takie jak adres IP, które przetwarza zgodnie z własną polityką prywatności. Podczas logowania nie wysyłamy mu Twoich transakcji, budżetów ani innych danych finansowych. Korzystanie z Google lub Apple jest opcjonalne.",
        "Jeśli instalacja ma skonfigurowany punkt zgłaszania błędów, wysyłane są wyłącznie dane techniczne o błędzie (komunikat, wersja aplikacji, strona), nigdy treść transakcji.",
      ],
    },
    {
      title: "Przekazywanie danych poza Unię Europejską",
      paragraphs: [
        "Baza danych jest hostowana w Unii Europejskiej. Dostawcy techniczni mogą przetwarzać dane także poza UE na podstawie standardowych klauzul umownych Komisji Europejskiej.",
      ],
    },
    {
      title: "Twoje prawa",
      paragraphs: [
        "Możesz żądać dostępu do danych, ich sprostowania, usunięcia, ograniczenia przetwarzania i przenoszenia oraz wnieść sprzeciw wobec przetwarzania, pisząc na adres {{email}}. Dane możesz wyeksportować w formacie JSON, CSV lub PDF bezpośrednio z aplikacji. Jeśli uważasz, że przetwarzanie narusza przepisy, możesz złożyć skargę do krajowego organu ochrony danych.",
      ],
    },
    {
      title: "Bezpieczeństwo",
      paragraphs: [
        "Ruch jest szyfrowany protokołem HTTPS. Baza danych stosuje reguły dostępu na poziomie wiersza: każde konto może odczytywać i zmieniać tylko własne dane.",
        "Supabase Auth obsługuje uwierzytelnianie za pomocą hasła. Jeśli włączysz szybkie logowanie w systemie iOS, aplikacja zapisze Twój adres e-mail i hasło w pęku kluczy wyłącznie na tym urządzeniu. Aby Cię zalogować, aplikacja pobiera te dane po potwierdzeniu tożsamości za pomocą Face ID, Touch ID lub kodu urządzenia. Możesz też zapisać je w aplikacji Hasła w systemie iOS.",
        "Jeśli włączysz zaszyfrowane archiwum, transakcje, pozycje cykliczne, budżety i preferencje finansowe są szyfrowane na Twoim urządzeniu przed synchronizacją. Supabase przechowuje powiązanie z Twoim kontem, ale administratorzy nie mogą odczytać zawartości zaszyfrowanego archiwum. Wcześniejsze kopie techniczne sprzed migracji podlegają okresom przechowywania dostawcy.",
        "Na potrzeby opcji odzyskiwania archiwum Supabase przechowuje także listę urządzeń z dostępem, z zaszyfrowanym opisem i czasem ostatniego odblokowania, oraz dodane przez Ciebie klucze dostępu (passkeys) do odzyskiwania: identyfikator klucza, jego domenę, zaszyfrowany opis i klucz archiwum zaszyfrowany tym kluczem dostępu. Bez klucza dostępu lub kodu odzyskiwania tych danych nie da się wykorzystać do odczytania archiwum.",
      ],
    },
    {
      title: "Dzieci",
      paragraphs: [
        "{{app}} nie jest przeznaczona dla osób poniżej 16. roku życia i nie zbiera świadomie danych dzieci.",
      ],
    },
    {
      title: "Zmiany",
      paragraphs: [
        "Jeśli ta polityka ulegnie istotnej zmianie, aktualizacja zostanie wyświetlona w aplikacji, zanim zmiany wejdą w życie. Data na górze oznacza ostatnią zmianę.",
      ],
    },
  ],
  terms: [
    {
      title: "Przedmiot",
      paragraphs: [
        "{{app}} to aplikacja do śledzenia osobistych przychodów i wydatków, ustalania budżetów i przeglądania statystyk. Jest bezpłatna i nie wymaga żadnego zakupu.",
      ],
    },
    {
      title: "To nie jest doradztwo finansowe",
      paragraphs: [
        "{{app}} to informacyjne narzędzie do zarządzania finansami osobistymi. Nie zapewnia doradztwa finansowego, podatkowego, prawnego ani inwestycyjnego i nie zastępuje wykwalifikowanego specjalisty.",
      ],
    },
    {
      title: "Konto i dane logowania",
      paragraphs: [
        "Odpowiadasz za poprawność wprowadzanych danych oraz za poufność danych logowania. O każdym nieuprawnionym dostępie niezwłocznie poinformuj {{email}}.",
      ],
    },
    {
      title: "Dozwolone korzystanie",
      paragraphs: [
        "Zobowiązujesz się nie wykorzystywać aplikacji do działań niezgodnych z prawem, nie próbować uzyskać dostępu do cudzych kont i nie zakłócać działania usługi.",
      ],
    },
    {
      title: "Twoje dane",
      paragraphs: [
        "Dane, które wprowadzasz, pozostają Twoje. Możesz je w każdej chwili wyeksportować i usunąć konto na stronie Profil: usunięcie jest ostateczne i nieodwracalne.",
      ],
    },
    {
      title: "Dostępność usługi",
      paragraphs: [
        "Aplikacja zależy od usług podmiotów trzecich (Supabase dla bazy danych i uwierzytelniania, Cloudflare dla strony internetowej, GitHub do dystrybucji aplikacji na komputer i jej aktualizacji). Mogą występować przerwy, prace serwisowe i zmiany. Funkcje mogą się z czasem zmieniać; wersje na iOS i z Mac App Store są aktualizowane przez App Store.",
      ],
    },
    {
      title: "Ograniczenie odpowiedzialności",
      paragraphs: [
        "W granicach dozwolonych prawem usługa jest świadczona „tak, jak jest”, a my nie odpowiadamy za straty pośrednie, błędnie wprowadzone dane ani decyzje podjęte na podstawie wyświetlanych statystyk.",
      ],
    },
    {
      title: "Własność intelektualna",
      paragraphs: [
        "Nazwa, logo i kod aplikacji są chronione obowiązującymi przepisami. Kod jest udostępniany na licencji MIT; znak towarowy i identyfikacja wizualna nie są objęte tą licencją.",
      ],
    },
    {
      title: "Prawo właściwe",
      paragraphs: [
        "Niniejsze warunki podlegają prawu włoskiemu. W przypadku konsumentów właściwy pozostaje sąd miejsca zamieszkania lub pobytu, zgodnie z obowiązującymi przepisami.",
      ],
    },
    {
      title: "Kontakt",
      paragraphs: [
        "W razie pytań dotyczących tych warunków napisz na adres {{email}}.",
      ],
    },
  ],
};
