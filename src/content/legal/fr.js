/**
 * French (fr-FR) privacy policy and terms of use.
 *
 * REVIEW REQUIRED: translated from the Italian/English source and not yet
 * checked by a native-speaking lawyer. Have it reviewed before release.
 */
export default {
  privacy: [
    {
      title: "Responsable du traitement",
      paragraphs: [
        "Le responsable du traitement est {{entity}}, {{address}}. Pour toute demande relative à vos données personnelles, vous pouvez écrire à {{email}}.",
      ],
    },
    {
      title: "Données traitées",
      paragraphs: [
        "{{app}} ne traite que les données nécessaires au fonctionnement de l’app : votre adresse e-mail, un nom d’affichage (facultatif) et les opérations que vous saisissez (type, montant, devise, catégorie, description et date), ainsi que les budgets et les dépenses récurrentes que vous définissez.",
        "Si vous vous connectez avec Google ou Apple, nous recevons du fournisseur choisi un identifiant de votre compte, votre adresse e-mail (avec Apple, il peut s’agir d’une adresse de relais privée) et, si le fournisseur les communique, des données de profil de base telles que votre nom et votre image. Nous les utilisons uniquement pour créer votre compte et vous connecter. {{app}} ne reçoit jamais le mot de passe de votre compte Google ou Apple. Pour Apple, nous conservons également une autorisation chiffrée, qui sert uniquement à révoquer l’accès lorsque vous dissociez Apple ou supprimez votre compte.",
        "Le thème, la langue, les préférences de saisie rapide, le mode confidentialité et les opérations enregistrées hors ligne en attente de synchronisation restent sur l’appareil (et sont effacés lorsque vous supprimez votre compte). Si vous utilisez {{app}} sans compte, toutes vos données (opérations, opérations récurrentes, budgets et préférences) restent uniquement sur l’appareil et ne nous sont jamais envoyées : vous les supprimez depuis le profil, ou vous les transférez vers un compte si vous décidez d’en créer un. Sur iOS, le déverrouillage par Face ID ou Touch ID est entièrement géré par le système d’exploitation : {{app}} ne lit ni ne transmet aucune donnée biométrique. L’app ne lit pas vos contacts, votre position ni votre carnet d’adresses, ne se connecte pas aux comptes bancaires et ne collecte aucune donnée publicitaire.",
        "Si vous scannez un reçu sur iOS, l’app analyse sur votre appareil la photo que vous sélectionnez ou prenez pour vous proposer un montant, une description et une date. L’app n’enregistre ni ne transmet l’image. Les informations que vous confirmez sont traitées comme celles de toute autre opération.",
        "Si vous utilisez la dictée vocale sur iOS ou Mac, l’audio est transcrit par la reconnaissance vocale d’Apple (sur votre appareil lorsque cela est disponible, sinon via le service d’Apple) et le texte est analysé sur votre appareil pour vous proposer un montant, une description, une date et une catégorie. Si vous utilisez la dictée dans un navigateur, ou sur d’autres systèmes où elle est disponible, l’audio est traité par la reconnaissance vocale du navigateur ou du système, qui peut l’envoyer à son fournisseur (par exemple Google pour Chrome) selon la politique de confidentialité de ce dernier. {{app}} n’enregistre ni ne transmet d’enregistrements audio. Les informations que vous confirmez sont traitées comme celles de toute autre opération.",
      ],
    },
    {
      title: "Base juridique et finalités",
      paragraphs: [
        "Le traitement repose sur l’exécution du contrat que vous acceptez en créant un compte (art. 6, par. 1, point b, du RGPD) : les données servent uniquement à vous authentifier, à enregistrer vos opérations, à calculer des statistiques et des budgets, à synchroniser vos appareils et à générer les exports que vous demandez.",
        "Nous n’utilisons pas vos données à des fins de profilage, de marketing ou de décisions automatisées.",
      ],
    },
    {
      title: "Conservation",
      paragraphs: [
        "Les données restent associées à votre compte jusqu’à ce que vous le supprimiez. Depuis la page Profil, vous pouvez supprimer votre compte à tout moment : le profil et les opérations sont effacés et ne peuvent plus être récupérés. Les sauvegardes techniques sont écrasées selon le calendrier du fournisseur de la base de données.",
      ],
    },
    {
      title: "Destinataires",
      paragraphs: [
        "Supabase (PostgreSQL et authentification) est le prestataire technique qui héberge la base de données. Le site web est publié via Cloudflare (ducatapp.com). Les programmes d’installation et les mises à jour de l’app de bureau sont distribués via GitHub Releases : lorsque vous téléchargez l’app ou recherchez des mises à jour, GitHub reçoit votre adresse IP et les données techniques de la requête. Nous ne vendons ni ne partageons de données avec des annonceurs ou des courtiers en données.",
        "Si vous choisissez de vous connecter avec Google ou Apple, le fournisseur choisi gère l’authentification, sait que vous vous connectez à {{app}} et reçoit les données techniques de la requête, telles que votre adresse IP, qu’il traite selon sa propre politique de confidentialité. Lors de la connexion, nous ne lui envoyons ni vos opérations, ni vos budgets, ni d’autres données financières. L’utilisation de Google ou d’Apple est facultative.",
        "Si l’installation configure un point de collecte des rapports d’erreurs, seules des données techniques sur l’erreur sont envoyées (message, version de l’app, page), jamais le contenu des opérations.",
      ],
    },
    {
      title: "Transferts hors de l’Union européenne",
      paragraphs: [
        "La base de données est hébergée dans l’Union européenne. Les prestataires techniques peuvent traiter des données hors de l’UE sur la base des clauses contractuelles types de la Commission européenne.",
      ],
    },
    {
      title: "Vos droits",
      paragraphs: [
        "Vous pouvez demander l’accès, la rectification, l’effacement, la limitation, la portabilité et vous opposer au traitement en écrivant à {{email}}. Vous pouvez exporter vos données au format JSON, CSV ou PDF directement depuis l’app. Si vous estimez que le traitement ne respecte pas la réglementation, vous pouvez introduire une réclamation auprès de l’autorité nationale de protection des données.",
      ],
    },
    {
      title: "Sécurité",
      paragraphs: [
        "Le trafic est chiffré avec HTTPS. La base de données applique des règles d’accès par ligne : chaque compte ne peut lire et modifier que ses propres données.",
        "Supabase Auth gère l’authentification par mot de passe. Si vous activez la connexion rapide sous iOS, l’app enregistre votre adresse e-mail et votre mot de passe dans le trousseau de cet appareil uniquement. Pour vous connecter, l’app récupère ces identifiants après confirmation de votre identité par Face ID, Touch ID ou le code de l’appareil. Vous pouvez aussi choisir de les enregistrer dans Mots de passe sous iOS.",
        "Si vous activez l’archive chiffrée, les opérations, les éléments récurrents, les budgets et les préférences financières sont chiffrés sur votre appareil avant la synchronisation. Supabase conserve l’association avec votre compte, mais les administrateurs ne peuvent pas lire le contenu de l’archive chiffrée. Les copies techniques antérieures à la migration suivent les délais de conservation du fournisseur.",
        "Pour les options de récupération de l’archive, Supabase conserve également la liste des appareils ayant accès, avec une description chiffrée et la date du dernier déverrouillage, ainsi que les clés d’accès (passkeys) de récupération que vous ajoutez : l’identifiant de la passkey, son domaine, une description chiffrée et la clé de l’archive chiffrée avec la passkey. Sans la passkey ou le code de récupération, ces données ne permettent pas de lire l’archive.",
      ],
    },
    {
      title: "Mineurs",
      paragraphs: [
        "{{app}} n’est pas destinée aux personnes de moins de 16 ans et ne collecte pas sciemment de données de mineurs.",
      ],
    },
    {
      title: "Modifications",
      paragraphs: [
        "Si cette politique change de manière substantielle, la mise à jour est affichée dans l’app avant son entrée en vigueur. La date en haut de page indique la dernière révision.",
      ],
    },
  ],
  terms: [
    {
      title: "Objet",
      paragraphs: [
        "{{app}} est une application permettant de suivre vos revenus et dépenses personnels, de définir des budgets et de consulter des statistiques. Elle est gratuite et ne nécessite aucun achat.",
      ],
    },
    {
      title: "Pas un conseil financier",
      paragraphs: [
        "{{app}} est un outil d’information pour la gestion personnelle. Elle ne fournit aucun conseil financier, fiscal, juridique ou en investissement et ne remplace pas un professionnel qualifié.",
      ],
    },
    {
      title: "Compte et identifiants",
      paragraphs: [
        "Vous êtes responsable de l’exactitude des données que vous saisissez et de la confidentialité de vos identifiants. Signalez immédiatement à {{email}} tout accès non autorisé.",
      ],
    },
    {
      title: "Utilisation autorisée",
      paragraphs: [
        "Vous vous engagez à ne pas utiliser l’app à des fins illicites, à ne pas tenter d’accéder aux comptes d’autrui et à ne pas perturber le fonctionnement du service.",
      ],
    },
    {
      title: "Vos données",
      paragraphs: [
        "Les données que vous saisissez restent les vôtres. Vous pouvez les exporter à tout moment et supprimer votre compte depuis la page Profil : la suppression est définitive et irréversible.",
      ],
    },
    {
      title: "Disponibilité du service",
      paragraphs: [
        "L’app dépend de services tiers (Supabase pour la base de données et l’authentification, Cloudflare pour le site web, GitHub pour distribuer l’app de bureau et ses mises à jour). Des interruptions, des opérations de maintenance et des modifications peuvent survenir. Les fonctionnalités peuvent évoluer ; les versions iOS et Mac App Store sont mises à jour via l’App Store.",
      ],
    },
    {
      title: "Limitation de responsabilité",
      paragraphs: [
        "Dans les limites autorisées par la loi, le service est fourni « tel quel » et nous ne sommes pas responsables des pertes indirectes, des données saisies de manière erronée ni des décisions prises sur la base des statistiques affichées.",
      ],
    },
    {
      title: "Propriété intellectuelle",
      paragraphs: [
        "Le nom, le logo et le code de l’app sont protégés par les dispositions applicables. Le code est distribué sous licence MIT ; la marque et l’identité visuelle ne sont pas couvertes par cette licence.",
      ],
    },
    {
      title: "Droit applicable",
      paragraphs: [
        "Les présentes conditions sont régies par le droit italien. Pour les consommateurs, la juridiction du lieu de résidence ou de domicile reste compétente, conformément à la réglementation applicable.",
      ],
    },
    {
      title: "Contact",
      paragraphs: [
        "Pour toute question sur ces conditions, écrivez à {{email}}.",
      ],
    },
  ],
};
