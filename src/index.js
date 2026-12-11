import { createBot } from './bot/handler.js';
import { content } from './bot/content.js';
import { createMemorySessionStore } from './bot/sessions.js';
import { loadConfig } from './config.js';
import { createApp } from './server.js';
import { createLogger } from './utils/logger.js';
import { createWhatsAppClient } from './whatsapp/client.js';

// Carrega o .env se existir (em produção as variáveis normalmente vêm da plataforma de hospedagem).
try {
  process.loadEnvFile();
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const logger = createLogger(config.logLevel);

const client = createWhatsAppClient({
  token: config.token,
  phoneNumberId: config.phoneNumberId,
  apiVersion: config.apiVersion,
});

const bot = createBot({
  client,
  sessions: createMemorySessionStore(),
  content,
  logger,
  handoffMinutes: config.humanHandoffMinutes,
  // Ponto de integração: avise sua equipe aqui (e-mail, Slack, painel de atendimento...).
  onHandoff: async () => {},
});

const app = createApp({ config, bot, logger });

const server = app.listen(config.port, () => {
  logger.info('bot no ar', { port: config.port, apiVersion: config.apiVersion });
});

// Desligamento gracioso: para de aceitar conexões e termina as respostas em andamento.
async function shutdown(signal) {
  logger.info('encerrando', { signal });
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close();
  await app.locals.drain();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => logger.error('promise rejeitada sem tratamento', { err }));
