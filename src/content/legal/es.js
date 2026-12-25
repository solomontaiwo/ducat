/**
 * Spanish (es-ES) privacy policy and terms of use.
 *
 * REVIEW REQUIRED: translated from the Italian/English source and not yet
 * checked by a native-speaking lawyer. Have it reviewed before release.
 */
export default {
  privacy: [
    {
      title: "Responsable del tratamiento",
      paragraphs: [
        "El responsable del tratamiento es {{entity}}, {{address}}. Para cualquier solicitud relacionada con tus datos personales puedes escribir a {{email}}.",
      ],
    },
    {
      title: "Datos que tratamos",
      paragraphs: [
        "{{app}} trata únicamente los datos necesarios para que la app funcione: tu dirección de correo electrónico, un nombre visible (opcional) y los movimientos que introduces (tipo, importe, divisa, categoría, descripción y fecha), junto con los presupuestos y los gastos recurrentes que configuras.",
        "Si inicias sesión con Google o Apple, recibimos del proveedor elegido un identificador de tu cuenta, tu dirección de correo electrónico (con Apple puede ser una dirección de reenvío privada) y, si el proveedor los comunica, datos básicos del perfil, como el nombre y la imagen. Los usamos únicamente para crear tu cuenta e iniciar tu sesión. {{app}} nunca recibe la contraseña de tu cuenta de Google o Apple. En el caso de Apple, conservamos además una autorización cifrada que solo sirve para revocar el acceso cuando desvinculas Apple o eliminas la cuenta.",
        "El tema, el idioma, las preferencias de entrada rápida, el modo privacidad y los movimientos guardados sin conexión a la espera de sincronizarse permanecen en el dispositivo (y se eliminan cuando borras tu cuenta). Si usas {{app}} sin cuenta, todos tus datos (movimientos, recurrentes, presupuestos y preferencias) se quedan solo en el dispositivo y nunca se nos envían: los eliminas desde el perfil o los trasladas a una cuenta si decides crear una. En iOS, el desbloqueo con Face ID o Touch ID lo gestiona por completo el sistema operativo: {{app}} no lee ni transmite datos biométricos. La app no lee tus contactos, ubicación ni agenda, no se conecta a cuentas bancarias y no recoge datos publicitarios.",
        "Si escaneas un recibo en iOS, la app analiza en tu dispositivo la foto que seleccionas o haces para sugerirte un importe, una descripción y una fecha. La app no guarda ni envía la imagen. Los datos que confirmes se tratan como los de cualquier otro movimiento.",
        "Si utilizas el dictado por voz en iOS o Mac, el audio se transcribe mediante el reconocimiento de voz de Apple (en tu dispositivo cuando esté disponible o, de lo contrario, a través del servicio de Apple) y el texto se analiza en tu dispositivo para sugerirte un importe, una descripción, una fecha y una categoría. Si utilizas el dictado en un navegador, o en otros sistemas en los que esté disponible, el audio lo gestiona el reconocimiento de voz del navegador o del sistema, que puede enviarlo a su proveedor (por ejemplo, Google en el caso de Chrome) según la política de privacidad de este. {{app}} no guarda ni envía grabaciones de audio. Los datos que confirmes se tratan como los de cualquier otro movimiento.",
      ],
    },
    {
      title: "Base jurídica y finalidad",
      paragraphs: [
        "El tratamiento se basa en la ejecución del contrato que aceptas al crear una cuenta (art. 6.1.b del RGPD): los datos se utilizan únicamente para autenticarte, guardar tus movimientos, calcular estadísticas y presupuestos, sincronizar tus dispositivos y generar las exportaciones que solicitas.",
        "No utilizamos tus datos para elaborar perfiles, para marketing ni para decisiones automatizadas.",
      ],
    },
    {
      title: "Conservación",
      paragraphs: [
        "Los datos permanecen vinculados a tu cuenta hasta que la elimines. Desde la página Perfil puedes eliminar la cuenta en cualquier momento: el perfil y los movimientos se borran y no se pueden recuperar. Las copias de seguridad técnicas se sobrescriben según los plazos del proveedor de la base de datos.",
      ],
    },
    {
      title: "Destinatarios",
      paragraphs: [
        "Supabase (PostgreSQL y autenticación) es el proveedor técnico que aloja la base de datos. El sitio web se publica a través de Cloudflare (ducatapp.com). Los instaladores y las actualizaciones de la app de escritorio se distribuyen a través de GitHub Releases: cuando descargas la app o buscas actualizaciones, GitHub recibe tu dirección IP y los datos técnicos de la solicitud. No vendemos ni compartimos datos con anunciantes ni con intermediarios de datos.",
        "Si eliges iniciar sesión con Google o Apple, el proveedor elegido gestiona la autenticación, sabe que inicias sesión en {{app}} y recibe los datos técnicos de la solicitud, como tu dirección IP, que trata según su propia política de privacidad. Al iniciar sesión no le enviamos tus movimientos, presupuestos ni otros datos financieros. Usar Google o Apple es opcional.",
        "Si la instalación configura un punto de envío de informes de errores, solo se envían datos técnicos sobre el error (mensaje, versión de la app, página), nunca el contenido de los movimientos.",
      ],
    },
    {
      title: "Transferencias fuera de la Unión Europea",
      paragraphs: [
        "La base de datos está alojada en la Unión Europea. Los proveedores técnicos pueden tratar datos también fuera de la UE sobre la base de las cláusulas contractuales tipo de la Comisión Europea.",
      ],
    },
    {
      title: "Tus derechos",
      paragraphs: [
        "Puedes solicitar el acceso, la rectificación, la supresión, la limitación, la portabilidad y oponerte al tratamiento escribiendo a {{email}}. Puedes exportar tus datos en JSON, CSV o PDF directamente desde la app. Si consideras que el tratamiento no cumple la normativa, puedes presentar una reclamación ante la autoridad nacional de protección de datos.",
      ],
    },
    {
      title: "Seguridad",
      paragraphs: [
        "El tráfico se cifra con HTTPS. La base de datos aplica reglas de acceso por fila: cada cuenta solo puede ver y modificar sus propios datos.",
        "Supabase Auth gestiona la autenticación con contraseña. Si activas el inicio de sesión rápido en iOS, la app guarda tu correo electrónico y tu contraseña en el llavero de este dispositivo únicamente. Para iniciar sesión, la app recupera estos datos después de que confirmes tu identidad con Face ID, Touch ID o el código del dispositivo. También puedes optar por guardarlos en Contraseñas de iOS.",
        "Si activas el archivo cifrado, los movimientos, los elementos recurrentes, los presupuestos y las preferencias financieras se cifran en tu dispositivo antes de sincronizarse. Supabase conserva la asociación con tu cuenta, pero los administradores no pueden leer el contenido del archivo cifrado. Las copias técnicas anteriores a la migración siguen los plazos de conservación del proveedor.",
        "Para las opciones de recuperación del archivo, Supabase conserva además la lista de dispositivos con acceso, con una descripción cifrada y la fecha del último desbloqueo, y las claves de acceso (passkeys) de recuperación que añadas: el identificador de la passkey, su dominio, una descripción cifrada y la clave del archivo cifrada con la passkey. Sin la passkey o el código de recuperación, estos datos no permiten leer el archivo.",
      ],
    },
    {
      title: "Menores",
      paragraphs: [
        "{{app}} no está dirigida a personas menores de 16 años y no recoge conscientemente datos de menores.",
      ],
    },
    {
      title: "Cambios",
      paragraphs: [
        "Si esta política cambia de forma sustancial, la actualización se mostrará en la app antes de que los cambios entren en vigor. La fecha que aparece arriba indica la última revisión.",
      ],
    },
  ],
  terms: [
    {
      title: "Objeto",
      paragraphs: [
        "{{app}} es una aplicación para llevar el control de tus ingresos y gastos personales, fijar presupuestos y consultar estadísticas. Es gratuita y no requiere ninguna compra.",
      ],
    },
    {
      title: "No es asesoramiento financiero",
      paragraphs: [
        "{{app}} es una herramienta informativa de gestión personal. No ofrece asesoramiento financiero, fiscal, jurídico ni de inversión y no sustituye a un profesional cualificado.",
      ],
    },
    {
      title: "Cuenta y credenciales",
      paragraphs: [
        "Eres responsable de la exactitud de los datos que introduces y de la confidencialidad de tus credenciales. Comunica de inmediato a {{email}} cualquier acceso no autorizado.",
      ],
    },
    {
      title: "Uso permitido",
      paragraphs: [
        "Te comprometes a no utilizar la app para actividades ilícitas, a no intentar acceder a cuentas ajenas y a no interferir en el funcionamiento del servicio.",
      ],
    },
    {
      title: "Tus datos",
      paragraphs: [
        "Los datos que introduces siguen siendo tuyos. Puedes exportarlos en cualquier momento y eliminar la cuenta desde la página Perfil: la eliminación es definitiva y no se puede deshacer.",
      ],
    },
    {
      title: "Disponibilidad del servicio",
      paragraphs: [
        "La app depende de servicios de terceros (Supabase para la base de datos y la autenticación, Cloudflare para el sitio web, GitHub para distribuir la app de escritorio y sus actualizaciones). Pueden producirse interrupciones, tareas de mantenimiento o cambios. Las funciones pueden variar con el tiempo; las versiones para iOS y la Mac App Store se actualizan a través de la App Store.",
      ],
    },
    {
      title: "Limitación de responsabilidad",
      paragraphs: [
        "En la medida permitida por la ley, el servicio se ofrece «tal cual» y no respondemos de pérdidas indirectas, de datos introducidos de forma incorrecta ni de decisiones tomadas a partir de las estadísticas mostradas.",
      ],
    },
    {
      title: "Propiedad intelectual",
      paragraphs: [
        "El nombre, el logotipo y el código de la app están protegidos por la normativa aplicable. El código se distribuye bajo licencia MIT; la marca y la identidad visual no están incluidas en la licencia.",
      ],
    },
    {
      title: "Ley aplicable",
      paragraphs: [
        "Estos términos se rigen por la ley italiana. En el caso de los consumidores, sigue siendo competente el juez del lugar de su residencia o domicilio, conforme a la normativa aplicable.",
      ],
    },
    {
      title: "Contacto",
      paragraphs: [
        "Si tienes preguntas sobre estos términos, escribe a {{email}}.",
      ],
    },
  ],
};
