import { loadConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { createRepos } from './db/repos.js';
import { createModerator } from './moderation/moderator.js';
import { createScheduler } from './posts/scheduler.js';
import { createLogger } from './utils/logger.js';
import { createWebApp } from './web/app.js';
import { createConnectionManager } from './whatsapp/manager.js';

// Carrega o .env se existir (em produção as variáveis normalmente vêm da plataforma de hospedagem)
try {
  process.loadEnvFile();
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}

const config = loadConfig();
const logger = createLogger(config.logLevel);
const db = openDatabase(config.dbFile);
const repos = createRepos(db);

const moderator = createModerator({ repos, logger });
const manager = createConnectionManager({
  db,
  repos,
  moderator,
  logger,
  sendGapMs: config.sendGapMs,
  baileysLogLevel: process.env.BAILEYS_LOG_LEVEL || 'silent',
});
const scheduler = createScheduler({ repos, manager, logger, timeZone: config.timezone });
const app = createWebApp({ config, repos, manager, scheduler, logger, appName: process.env.APP_NAME || 'Zap Bot' });

const server = app.listen(config.port, () => {
  logger.info('painel no ar', { port: config.port, dados: config.dataDir });
});

manager.startAll();
scheduler.start();

// Limpeza periódica: sessões de login vencidas e histórico de moderação com mais de 30 dias
const cleanup = setInterval(() => {
  repos.sessions.deleteExpired();
  repos.modLog.prune();
}, 60 * 60 * 1000);
cleanup.unref();

async function shutdown(signal) {
  logger.info('encerrando', { signal });
  setTimeout(() => process.exit(1), 10_000).unref();
  scheduler.stop();
  server.close();
  await manager.stopAll();
  db.close();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => logger.error('promise rejeitada sem tratamento', { err }));
