import { openDatabase } from '../src/db/database.js';
import { createRepos } from '../src/db/repos.js';
import { createLogger } from '../src/utils/logger.js';

export const silentLogger = createLogger('silent');

export function createTestDb({ now = Date.now } = {}) {
  const db = openDatabase(':memory:');
  return { db, repos: createRepos(db, { now }) };
}

// Cria dono + conexão + grupo, o mínimo para testar moderação e postagens
export function seedGroup(repos, { jid = '120363000000000001@g.us', settings } = {}) {
  const userId = repos.users.create({ name: 'Cliente', email: `c${Math.random()}@ex.com`, passwordHash: 'x' });
  const connectionId = repos.connections.create(userId, 'Bot');
  repos.groups.sync(connectionId, [{ jid, subject: 'Grupo Teste', size: 10, botIsAdmin: true }]);
  if (settings) repos.groups.saveSettings(connectionId, jid, settings);
  return { userId, connectionId, jid };
}
