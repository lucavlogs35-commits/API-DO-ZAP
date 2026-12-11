// Todo o texto do bot fica aqui: edite este arquivo para adaptar ao seu negócio.
// Formatação do WhatsApp: *negrito*, _itálico_, ~riscado~, ```monoespaçado```.
//
// Limites da Meta (o cliente valida e acusa erro se passar):
//   - title de cada opção: até 24 caracteres; description: até 72
//   - textos de botão: até 20 caracteres
//   - answer + afterAnswer: até 1024 caracteres (vão juntos numa mensagem com botões)
//   - no máximo 10 opções no menu

export const content = {
  businessName: 'Sua Empresa',

  greeting: (name) => `Olá${name ? `, ${name}` : ''}! 👋 Sou o assistente virtual da *Sua Empresa*.`,
  menuBody: 'Como posso te ajudar? Toque em *Ver opções* ou digite o número da opção.',
  menuButton: 'Ver opções',
  menuSectionTitle: 'Atendimento',

  // Palavras que abrem o menu (comparadas sem acento e sem diferenciar maiúsculas).
  menuKeywords: ['menu', 'oi', 'ola', 'opa', 'bom dia', 'boa tarde', 'boa noite', 'inicio', 'comecar', 'voltar'],

  // Ordem = numeração do menu (o cliente pode digitar "1", "2"...).
  // Opções com "answer" respondem direto; a opção com id "atendente" passa para um humano.
  menuItems: [
    {
      id: 'horario',
      title: 'Horário',
      description: 'Dias e horários de atendimento',
      keywords: ['horario', 'horarios', 'hora', 'abre', 'fecha', 'aberto', 'funcionamento'],
      answer:
        '🕘 *Horário de funcionamento*\n' +
        'Segunda a sexta: 9h às 18h\n' +
        'Sábado: 9h às 13h\n' +
        'Domingo e feriados: fechado',
    },
    {
      id: 'endereco',
      title: 'Endereço',
      description: 'Onde estamos e como chegar',
      keywords: ['endereco', 'onde fica', 'onde voces ficam', 'localizacao', 'como chegar', 'mapa'],
      answer: '📍 *Endereço*\nRua Exemplo, 123 – Centro\nSão Paulo – SP\n\nhttps://maps.google.com/?q=Rua+Exemplo+123',
    },
    {
      id: 'servicos',
      title: 'Serviços e preços',
      description: 'O que oferecemos',
      keywords: ['servico', 'servicos', 'preco', 'precos', 'valor', 'valores', 'quanto custa', 'produto', 'produtos', 'catalogo'],
      answer:
        '🛠️ *Serviços*\n' +
        '• Serviço A – R$ 50,00\n' +
        '• Serviço B – R$ 80,00\n' +
        '• Serviço C – sob consulta',
    },
    {
      id: 'atendente',
      title: 'Falar com atendente',
      description: 'Atendimento com uma pessoa',
      keywords: ['atendente', 'humano', 'pessoa', 'falar com alguem', 'atendimento', 'suporte'],
    },
  ],

  afterAnswer: 'Posso ajudar em mais alguma coisa?',
  backToMenuButton: 'Voltar ao menu',
  talkToHumanButton: 'Falar com atendente',

  handoff:
    'Certo! Um atendente vai continuar a conversa por aqui. 🙋\n' +
    'Enquanto isso, as respostas automáticas ficam pausadas. Para voltar ao menu, digite *menu*.',

  notUnderstood: 'Desculpe, não entendi. 🤔',
  unsupportedType: 'Por enquanto eu só entendo mensagens de texto. 😅',
};
