# API do Zap: bot de WhatsApp com a API oficial

Bot de atendimento para WhatsApp usando a **WhatsApp Cloud API**, a API oficial da Meta. Feito em Node.js, com uma única dependência (Express).

## Por que a API oficial

| | API oficial (Cloud API) | Bibliotecas não oficiais (Baileys, whatsapp-web.js, etc.) |
|---|---|---|
| Risco de banimento por automação | Nenhum: automação é o uso previsto | Alto: viola os Termos do WhatsApp |
| Estabilidade | Servidores da Meta, sem QR code nem sessão para cair | Quebra quando o WhatsApp Web muda |
| Botões e listas | Sim, oficiais | Instáveis ou bloqueados |
| Custo | Cobra por mensagem (veja [Custos](#custos)) | Grátis |
| Iniciar conversa | Só com template aprovado | Livre |
| Número | Precisa ser registrado na API | O seu número pessoal |

O número ainda pode ser **restrito por baixa qualidade** (muitos clientes bloqueando ou denunciando) ou por violar as políticas comerciais do WhatsApp. Mande mensagem só para quem pediu e não faça spam.

## O que o bot faz

- Cumprimenta o cliente pelo nome e mostra um **menu em lista** (Horário, Endereço, Serviços, Atendente).
- Entende clique em botão, número digitado ("2") e palavras-chave ("qual o horário?"), sem diferenciar acentos nem maiúsculas.
- Responde cada opção com **botões** de próximo passo (Voltar ao menu / Falar com atendente).
- **Passa para um humano**: quando o cliente pede um atendente, o bot fica em silêncio por 60 minutos (configurável) ou até o cliente digitar `menu`.
- Marca as mensagens como lidas.

Detalhes técnicos que evitam dor de cabeça em produção:

- **Valida a assinatura** (`X-Hub-Signature-256`) de cada webhook: ninguém consegue falsificar mensagens.
- **Responde 200 na hora** e processa depois, senão a Meta reenvia o evento.
- **Ignora duplicatas** (a Meta às vezes entrega o mesmo evento duas vezes) e mensagens antigas reentregues depois de uma queda.
- **Processa em ordem** as mensagens de um mesmo cliente.
- **Tenta de novo com backoff** em limite de taxa e instabilidade da Meta. Erros definitivos aparecem no log com a explicação em português (ex.: código 131047, janela de 24h expirada).
- **Uma mensagem por resposta** (texto e botões juntos), para gastar menos.
- Mascara telefones nos logs (LGPD) e desliga de forma ordenada, sem cortar respostas em andamento.

## Passo a passo

### 1. Criar o app na Meta

1. Acesse <https://developers.facebook.com>, faça login e clique em **Meus apps → Criar app**.
2. Escolha o caso de uso do **WhatsApp** (ou o tipo **Empresa**) e vincule a um portfólio empresarial (Business Manager). Se não tiver um, o assistente cria.
3. No painel do app, abra **WhatsApp → API Setup** (Configuração da API). Ali você encontra:
   - **Token de acesso temporário** (expira em 24h) → `WHATSAPP_TOKEN`
   - **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`
   - Um **número de teste** gratuito da Meta. Em "To", adicione o seu WhatsApp pessoal como destinatário de teste (você recebe um código de confirmação).
4. Em **Configurações do app → Básico**, copie a **Chave secreta do app** → `WHATSAPP_APP_SECRET`.

### 2. Rodar localmente

Requisito: Node.js 20.12 ou mais recente (recomendado 22).

```bash
npm install
cp .env.example .env   # preencha os valores
npm run dev            # reinicia sozinho quando você edita o código
```

### 3. Expor o servidor para a internet

A Meta precisa de uma URL **HTTPS pública**. Para testar, use um túnel:

```bash
# opção 1: Cloudflare (sem cadastro)
cloudflared tunnel --url http://localhost:3000

# opção 2: ngrok
ngrok http 3000
```

Copie a URL gerada (ex.: `https://abc-123.trycloudflare.com`).

### 4. Cadastrar o webhook

1. No painel do app: **WhatsApp → Configuration** (Configuração).
2. **Callback URL**: `https://SUA-URL/webhook`
3. **Verify token**: o mesmo valor de `WHATSAPP_VERIFY_TOKEN` do seu `.env`.
4. Clique em **Verificar e salvar**. O log do bot mostra `webhook verificado pela Meta`.
5. Em **Webhook fields**, assine o campo **`messages`**.

### 5. Testar

Mande "oi" do seu WhatsApp para o número de teste. O bot responde com o menu.

## Indo para produção

1. **Token permanente**: em <https://business.facebook.com> → Configurações do negócio → Usuários → **Usuários do sistema** → adicione um usuário Admin, atribua a ele o app e a conta do WhatsApp, e gere um token com as permissões `whatsapp_business_messaging` e `whatsapp_business_management` (validade: nunca expira).
2. **Número próprio**: em WhatsApp → API Setup → "Adicionar número de telefone". O número precisa receber SMS ou ligação para verificação. Um número já usado no app do WhatsApp precisa ser desconectado antes, a não ser que sua conta tenha acesso ao recurso de coexistência com o app WhatsApp Business.
3. **Verificação do negócio** no Business Manager: aumenta os limites de envio e libera o nome de exibição.
4. **Hospedagem com HTTPS**: qualquer serviço que rode Node ou Docker (Render, Railway, Fly.io, uma VPS com Nginx, etc.). Configure as variáveis do `.env.example` no painel da hospedagem e atualize a Callback URL na Meta.
5. **Mais de uma instância?** As sessões e a lista de duplicatas ficam em memória. Para escalar horizontalmente, troque `src/bot/sessions.js` por uma versão com Redis (mesma interface `get/set/delete`).

Com Docker:

```bash
docker build -t api-do-zap .
docker run -p 3000:3000 --env-file .env api-do-zap
```

## Regras da API oficial

- **Janela de 24 horas**: depois que o cliente manda mensagem, você pode responder livremente por 24h. Passado esse prazo, só com **template aprovado** (o log mostra o erro 131047). O bot já trabalha dentro dessa regra, porque só responde a quem escreveu.
- **Templates**: para *iniciar* conversas (lembretes, confirmações, promoções), crie e aprove modelos no WhatsApp Manager e use `client.sendTemplate(numero, 'nome_do_template', 'pt_BR')`.
- **Opt-in**: só envie mensagem ativa para quem autorizou receber.
- **Limites de envio**: contas novas têm um limite diário de conversas iniciadas pela empresa. Ele sobe sozinho com volume e boa qualidade. Responder clientes não conta para esse limite.

## Custos

A Meta cobra **por mensagem entregue**, com preço diferente por categoria (marketing, utilidade, autenticação, serviço) e por país. Pelas fontes que consultei, desde **1º de outubro de 2026** as respostas de atendimento (mensagens de serviço dentro da janela de 24h) também passaram a ser cobradas, com uma franquia mensal gratuita (1.000 mensagens). As fontes discordam sobre os detalhes, então **confirme na [página oficial de preços](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)** antes de estimar o orçamento.

Por isso o bot manda cada resposta numa mensagem só (texto e botões juntos) em vez de duas.

## Personalizando

- **Textos, opções do menu e palavras-chave**: `src/bot/content.js`. É o único arquivo que você precisa mexer para adaptar ao seu negócio. Um teste confere se os textos respeitam os limites da Meta (`npm test`).
- **Lógica da conversa**: `src/bot/handler.js`.
- **Avisar a equipe quando o cliente pede atendente**: função `onHandoff` em `src/index.js` (e-mail, Slack, painel de atendimento...).
- **Conectar uma IA** para responder perguntas livres: no `handler.js`, troque o ramo "não entendi" por uma chamada ao modelo.

## Estrutura

```
src/
  index.js            ponto de entrada: monta tudo e sobe o servidor
  config.js           lê e valida as variáveis de ambiente
  server.js           rotas do webhook (verificação, assinatura, dedupe, fila)
  whatsapp/
    client.js         envio: texto, botões, lista, template, marcar como lida
    parser.js         transforma o payload da Meta em mensagens simples
    signature.js      validação HMAC do webhook
  bot/
    content.js        textos e menu (edite aqui)
    handler.js        fluxo da conversa
    sessions.js       estado da conversa por cliente (memória; troque por Redis se precisar)
    text.js           normalização de texto
  utils/              logger, cache com expiração, fila por cliente
test/                 testes (npm test)
```

## Erros comuns

| Sintoma / código | Causa | Solução |
|---|---|---|
| Verificação do webhook falha | Verify token diferente, ou URL sem `/webhook` | Confira `WHATSAPP_VERIFY_TOKEN` e a Callback URL |
| `assinatura do webhook inválida` no log | App Secret errado | Confira `WHATSAPP_APP_SECRET` |
| Webhook verificado, mas nenhuma mensagem chega | Campo `messages` não assinado | WhatsApp → Configuration → Webhook fields |
| 190 | Token expirado (o temporário dura 24h) | Gere outro ou use token de System User |
| 131030 | Seu número não é destinatário de teste | Adicione em WhatsApp → API Setup |
| 131047 | Mais de 24h desde a última mensagem do cliente | Use um template aprovado |
| 131026 | Mensagem não pôde ser entregue | O número pode não ter WhatsApp |
| 130429 / 131056 | Limite de taxa | O bot já tenta de novo; se persistir, reduza o volume |

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Roda com recarga automática |
| `npm start` | Roda em modo produção |
| `npm test` | Roda os testes |
