# Zap Bot: moderador e postador para grupos de WhatsApp

Sistema para vender como serviço. Cada cliente cria uma conta no site, conecta um número de WhatsApp e configura o bot pelo painel, que funciona bem no celular.

## O que o bot faz

**Moderação**, configurada grupo a grupo:
- **Apaga links**: todos os links, ou só convites de grupo, canais e `wa.me`. Dá para liberar sites específicos (ex.: youtube.com). Pega link sem `http` (`bit.ly/x`, `loja.com.br`) e mensagem editada para incluir link.
- **Apaga palavrões**: lista padrão com cerca de 50 palavras, mais as palavras que o cliente quiser. Pega as burlas comuns (`p0rr4`, `porraaa`, `p.o.r.r.a`, `p o r r a`) sem bloquear palavras inocentes ("computador" não é barrado por conter "puta").
- **Advertências**: marca a pessoa no grupo ("⚠️ @fulano, advertência 1/3: links não são permitidos"). Ao atingir o limite, remove do grupo (opcional). Mensagens personalizáveis.
- Administradores do grupo podem ficar de fora da moderação.
- Histórico do que foi apagado e de quem foi advertido. O painel tem um botão para zerar as advertências de uma pessoa.

**Postagens**, em um ou vários grupos ao mesmo tempo:
- **Texto**, **lista** numerada, **tabela** alinhada e **enquete** nativa do WhatsApp.
- Envio **na hora**, **uma vez** em data e hora marcadas, ou **toda semana** nos dias e horário escolhidos (horário de Brasília).
- Se o número estiver desconectado no horário, a postagem espera e sai quando ele reconectar.

**Para você vender:**
- Cadastro de clientes pelo próprio site, ou criados por você.
- A primeira conta criada é a **administradora**. Na página **Clientes** você define quantos números cada cliente pode conectar e **bloqueia quem não pagou**: o login cai e os bots dele param na hora. Ao desbloquear, os bots voltam.
- Cada cliente só vê os próprios números, grupos e postagens.

**Conexão pelo celular:** além do QR code, o cliente pode gerar um **código de 8 dígitos** e digitar no WhatsApp do bot. Não precisa de uma segunda tela.

## ⚠️ Antes de vender: o risco da conexão não oficial

A API oficial do WhatsApp **não permite** moderar grupos comuns: ela só funciona em grupos criados pelo próprio bot, com até 8 pessoas, e não apaga mensagens. Por isso este sistema se conecta como o WhatsApp Web, usando a biblioteca [Baileys](https://github.com/WhiskeySockets/Baileys).

- Isso **vai contra os termos de uso do WhatsApp**, e o número do bot **pode ser banido** a qualquer momento.
- Deixe isso claro para seus clientes no contrato ou nos termos de uso.
- Oriente cada cliente a usar um **número dedicado ao bot**, nunca o pessoal ou o principal da empresa.

O sistema já reduz o risco: espaça as ações de cada número (1,5 s + variação aleatória), não fica "online" o tempo todo, não baixa histórico de conversas e não modera mensagens antigas ao reconectar. Mesmo assim, o risco não chega a zero. Comportamentos que costumam levar a banimento: número recém-criado mandando muita mensagem, postagens em massa em muitos grupos ao mesmo tempo e muitos membros denunciando o número.

## Colocando no ar

O bot precisa de um servidor **ligado 24 horas** e de um **disco persistente**, onde ficam o banco de dados e as sessões do WhatsApp. Serviços "serverless" (Vercel, Netlify) **não servem**.

### Opção recomendada: Railway (dá para fazer tudo pelo navegador do celular)

1. Crie uma conta em railway.com com seu GitHub.
2. **New Project → Deploy from GitHub repo** → escolha este repositório. O Railway detecta o `Dockerfile` sozinho.
3. Adicione um **Volume** ao serviço com o caminho de montagem (mount path) **`/data`**. Sem isso, o banco é apagado a cada atualização e todos os clientes precisam conectar o WhatsApp de novo.
4. Em **Variables**, adicione:
   - `NODE_ENV` = `production`
   - `APP_NAME` = o nome do seu produto
   - `ALLOW_SIGNUP` = `true` se qualquer pessoa puder se cadastrar, ou `false` se só você cadastra clientes
5. Em **Settings → Networking → Generate Domain**, gere o endereço do site. Depois dá para usar um domínio próprio.
6. Abra o endereço e **crie a sua conta primeiro**: a primeira conta vira a administradora.

Rode **apenas uma cópia** do servidor (1 réplica). Duas cópias com as mesmas sessões derrubam uma à outra.

### Outras opções

Qualquer hospedagem que rode Docker com disco persistente: VPS (Hetzner, Contabo, DigitalOcean, Oracle Cloud), Fly.io, Render (plano pago com disco). Numa VPS:

```bash
docker build -t zap-bot .
docker run -d --name zap-bot --restart unless-stopped -p 3000:3000 \
  -v zapbot-data:/data -e NODE_ENV=production -e APP_NAME="Zap Bot" zap-bot
```

Coloque um proxy com HTTPS na frente (Caddy ou Nginx com Let's Encrypt).

**Backup:** o único dado importante é a pasta `/data` (arquivo `app.db`). Faça cópias periódicas.

## Como o cliente usa

1. Cria a conta e toca em **Nova conexão**.
2. Toca em **Gerar código de conexão**, informa o número do bot e digita o código no WhatsApp do bot (**Configurações → Aparelhos conectados → Conectar aparelho → Conectar com número de telefone**). No computador, também dá para escanear o QR code.
3. Adiciona o número do bot nos grupos e o torna **administrador**. Sem ser admin, o bot não consegue apagar mensagens nem remover pessoas.
4. Toca em **Atualizar grupos**, entra em cada grupo, liga a moderação e escolhe as regras.
5. Em **Postagens**, cria e agenda o que quiser enviar.

## Desenvolvimento

Requisito: Node.js 22.13 ou mais recente.

```bash
npm install
cp .env.example .env
npm run dev     # http://localhost:3000
npm test        # 41 testes
```

```
src/
  index.js              liga tudo: banco, WhatsApp, agendador e site
  config.js             variáveis de ambiente
  db/                   SQLite nativo do Node (esquema e consultas)
  whatsapp/
    manager.js          uma conexão por número: QR, código de pareamento, reconexão, grupos, envio
    auth-state.js       sessão do WhatsApp salva no banco
    message-utils.js    texto das mensagens, admins (número e LID), mensagens editadas
  moderation/           links, palavrões, advertências
  posts/                formatos (lista, tabela, enquete), horários e agendador
  web/                  painel: rotas, páginas, login, segurança
test/                   testes automáticos
```

**Segurança:** senhas com scrypt, sessão em cookie HttpOnly, proteção CSRF em todos os formulários, escape automático contra XSS, limite de tentativas de login, cabeçalhos de segurança (CSP) e consultas parametrizadas. Números de membros aparecem mascarados nos logs, e o histórico de moderação é apagado depois de 30 dias.

## Próximos passos sugeridos

- **Cobrança automática**: planos com Pix e cartão (Mercado Pago ou Stripe) bloqueando e liberando o cliente sozinhos. Hoje isso é feito à mão na página Clientes.
- Mensagem de boas-vindas para quem entra no grupo.
- Comandos dentro do grupo para admins (ex.: `!advertencias @fulano`).
- Envio de imagens nas postagens.
