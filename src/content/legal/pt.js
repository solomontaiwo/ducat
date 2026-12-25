/**
 * Portuguese (pt-PT) privacy policy and terms of use.
 *
 * REVIEW REQUIRED: translated from the Italian/English source and not yet
 * checked by a native-speaking lawyer. Have it reviewed before release.
 */
export default {
  privacy: [
    {
      title: "Responsável pelo tratamento",
      paragraphs: [
        "O responsável pelo tratamento é {{entity}}, {{address}}. Para qualquer pedido relativo aos teus dados pessoais, podes escrever para {{email}}.",
      ],
    },
    {
      title: "Dados tratados",
      paragraphs: [
        "O {{app}} trata apenas os dados necessários ao funcionamento da app: o teu endereço de email, um nome de apresentação (facultativo) e os movimentos que introduzes (tipo, montante, moeda, categoria, descrição e data), juntamente com os orçamentos e as despesas recorrentes que configuras.",
        "Se iniciares sessão com a Google ou a Apple, recebemos do fornecedor escolhido um identificador da tua conta, o teu endereço de email (com a Apple, pode ser um endereço de reencaminhamento privado) e, se o fornecedor os comunicar, dados básicos do perfil, como o nome e a imagem. Usamo-los apenas para criar a tua conta e iniciar a tua sessão. O {{app}} nunca recebe a palavra-passe da tua conta Google ou Apple. No caso da Apple, guardamos ainda uma autorização cifrada, que serve apenas para revogar o acesso quando desassocias a Apple ou eliminas a conta.",
        "O tema, o idioma, as preferências de introdução rápida, o modo de privacidade e os movimentos guardados offline a aguardar sincronização permanecem no dispositivo (e são eliminados quando apagas a conta). Se usares a {{app}} sem conta, todos os teus dados (movimentos, recorrências, orçamentos e preferências) ficam apenas no dispositivo e nunca nos são enviados: eliminas-os no perfil ou transferes-os para uma conta, se decidires criar uma. No iOS, o desbloqueio com Face ID ou Touch ID é gerido inteiramente pelo sistema operativo: o {{app}} não lê nem transmite dados biométricos. A app não lê os teus contactos, localização ou agenda, não se liga a contas bancárias e não recolhe dados publicitários.",
        "Se digitalizares um recibo no iOS, a app analisa no teu dispositivo a fotografia que selecionas ou tiras para sugerir um montante, uma descrição e uma data. A app não guarda nem envia a imagem. Os dados que confirmares são tratados como os de qualquer outro movimento.",
        "Se usares o ditado por voz no iOS ou no Mac, o áudio é transcrito através do reconhecimento de voz da Apple (no dispositivo quando disponível; caso contrário, através do serviço da Apple) e o texto é analisado no teu dispositivo para sugerir um montante, uma descrição, uma data e uma categoria. Se usares o ditado num navegador, ou noutros sistemas em que esteja disponível, o áudio é tratado pelo reconhecimento de voz do navegador ou do sistema, que o pode enviar ao respetivo fornecedor (por exemplo, a Google no caso do Chrome) de acordo com a política de privacidade deste. O {{app}} não guarda nem envia gravações de áudio. Os dados que confirmares são tratados como os de qualquer outro movimento.",
      ],
    },
    {
      title: "Fundamento jurídico e finalidade",
      paragraphs: [
        "O tratamento baseia-se na execução do contrato que aceitas ao criar uma conta (art. 6.º, n.º 1, alínea b, do RGPD): os dados servem exclusivamente para te autenticar, guardar os movimentos, calcular estatísticas e orçamentos, sincronizar os dispositivos e gerar as exportações que pedes.",
        "Não utilizamos os teus dados para definição de perfis, marketing ou decisões automatizadas.",
      ],
    },
    {
      title: "Conservação",
      paragraphs: [
        "Os dados permanecem associados à tua conta até a eliminares. Na página Perfil podes eliminar a conta a qualquer momento: o perfil e os movimentos são apagados e já não podem ser recuperados. As cópias de segurança técnicas são substituídas de acordo com os prazos do fornecedor da base de dados.",
      ],
    },
    {
      title: "Destinatários",
      paragraphs: [
        "A Supabase (PostgreSQL e autenticação) é o fornecedor técnico que aloja a base de dados. O sítio web é publicado através da Cloudflare (ducatapp.com). Os instaladores e as atualizações da app de computador são distribuídos através do GitHub Releases: quando transferes a app ou procuras atualizações, o GitHub recebe o teu endereço IP e os dados técnicos do pedido. Não vendemos nem partilhamos dados com anunciantes ou corretores de dados.",
        "Se escolheres iniciar sessão com a Google ou a Apple, o fornecedor escolhido gere a autenticação, sabe que inicias sessão no {{app}} e recebe os dados técnicos do pedido, como o teu endereço IP, que trata de acordo com a sua própria política de privacidade. No início de sessão, não lhe enviamos os teus movimentos, orçamentos ou outros dados financeiros. Usar a Google ou a Apple é opcional.",
        "Se a instalação configurar um ponto de envio de relatórios de erros, são enviados apenas dados técnicos sobre o erro (mensagem, versão da app, página), nunca o conteúdo dos movimentos.",
      ],
    },
    {
      title: "Transferências para fora da União Europeia",
      paragraphs: [
        "A base de dados está alojada na União Europeia. Os fornecedores técnicos podem tratar dados também fora da UE com base nas cláusulas contratuais-tipo da Comissão Europeia.",
      ],
    },
    {
      title: "Os teus direitos",
      paragraphs: [
        "Podes pedir o acesso, a retificação, o apagamento, a limitação, a portabilidade e opor-te ao tratamento escrevendo para {{email}}. Podes exportar os teus dados em JSON, CSV ou PDF diretamente a partir da app. Se considerares que o tratamento não cumpre a lei, podes apresentar reclamação à autoridade nacional de proteção de dados.",
      ],
    },
    {
      title: "Segurança",
      paragraphs: [
        "O tráfego é cifrado com HTTPS. A base de dados aplica regras de acesso por linha: cada conta só pode ver e alterar os seus próprios dados.",
        "O Supabase Auth gere a autenticação por palavra-passe. Se ativares o início de sessão rápido no iOS, a app guarda o teu endereço de email e a tua palavra-passe no Porta-chaves apenas neste dispositivo. Para iniciar sessão, a app recupera estas credenciais depois de confirmares a tua identidade com o Face ID, o Touch ID ou o código do dispositivo. Também podes optar por guardá-las em Palavras-passe no iOS.",
        "Se ativares o arquivo cifrado, os movimentos, os itens recorrentes, os orçamentos e as preferências financeiras são cifrados no dispositivo antes da sincronização. A Supabase mantém a associação à tua conta, mas os administradores não conseguem ler o conteúdo do arquivo cifrado. As cópias técnicas anteriores à migração seguem os prazos de conservação do fornecedor.",
        "Para as opções de recuperação do arquivo, a Supabase guarda ainda a lista de dispositivos com acesso, com uma descrição cifrada e a data do último desbloqueio, e as chaves de acesso (passkeys) de recuperação que adicionares: o identificador da chave de acesso, o domínio, uma descrição cifrada e a chave do arquivo cifrada com a chave de acesso. Sem a chave de acesso ou o código de recuperação, estes dados não permitem ler o arquivo.",
      ],
    },
    {
      title: "Menores",
      paragraphs: [
        "O {{app}} não se destina a pessoas com menos de 16 anos e não recolhe conscientemente dados de menores.",
      ],
    },
    {
      title: "Alterações",
      paragraphs: [
        "Se esta política mudar de forma substancial, a atualização é mostrada na app antes de as alterações produzirem efeitos. A data no topo indica a última revisão.",
      ],
    },
  ],
  terms: [
    {
      title: "Objeto",
      paragraphs: [
        "O {{app}} é uma aplicação para acompanhar receitas e despesas pessoais, definir orçamentos e consultar estatísticas. É gratuita e não exige qualquer compra.",
      ],
    },
    {
      title: "Não é aconselhamento financeiro",
      paragraphs: [
        "O {{app}} é uma ferramenta informativa de gestão pessoal. Não presta aconselhamento financeiro, fiscal, jurídico ou de investimento e não substitui um profissional habilitado.",
      ],
    },
    {
      title: "Conta e credenciais",
      paragraphs: [
        "És responsável pela exatidão dos dados que introduzes e pela confidencialidade das tuas credenciais. Comunica de imediato a {{email}} qualquer acesso não autorizado.",
      ],
    },
    {
      title: "Utilização permitida",
      paragraphs: [
        "Comprometes-te a não utilizar a app para atividades ilícitas, a não tentar aceder a contas de terceiros e a não interferir com o funcionamento do serviço.",
      ],
    },
    {
      title: "Os teus dados",
      paragraphs: [
        "Os dados que introduzes continuam a ser teus. Podes exportá-los a qualquer momento e eliminar a conta na página Perfil: a eliminação é definitiva e irreversível.",
      ],
    },
    {
      title: "Disponibilidade do serviço",
      paragraphs: [
        "A app depende de serviços de terceiros (Supabase para a base de dados e a autenticação, Cloudflare para o sítio web, GitHub para distribuir a app de computador e as suas atualizações). Podem ocorrer interrupções, manutenções ou alterações. As funcionalidades podem mudar ao longo do tempo; as versões para iOS e para a Mac App Store são atualizadas através da App Store.",
      ],
    },
    {
      title: "Limitação de responsabilidade",
      paragraphs: [
        "Dentro dos limites permitidos por lei, o serviço é fornecido «tal como está» e não respondemos por perdas indiretas, por dados introduzidos incorretamente ou por decisões tomadas com base nas estatísticas apresentadas.",
      ],
    },
    {
      title: "Propriedade intelectual",
      paragraphs: [
        "O nome, o logótipo e o código da app estão protegidos pela legislação aplicável. O código é distribuído sob licença MIT; a marca e a identidade visual não estão incluídas na licença.",
      ],
    },
    {
      title: "Lei aplicável",
      paragraphs: [
        "Estes termos são regidos pela lei italiana. Para os consumidores, mantém-se competente o tribunal do local de residência ou domicílio, conforme previsto na legislação aplicável.",
      ],
    },
    {
      title: "Contacto",
      paragraphs: [
        "Para questões sobre estes termos, escreve para {{email}}.",
      ],
    },
  ],
};
