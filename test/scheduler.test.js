import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zonedToEpoch } from '../src/posts/schedule.js';
import { createScheduler } from '../src/posts/scheduler.js';
import { createTestDb, seedGroup, silentLogger } from './helpers.js';

const TZ = 'America/Sao_Paulo';

function setup({ online = true } = {}) {
  let clock = zonedToEpoch('2026-12-25T09:00', TZ);
  const { repos } = createTestDb({ now: () => clock });
  const { connectionId, jid } = seedGroup(repos);
  const sent = [];
  const manager = {
    online,
    async sendToGroups(id, jids, content) {
      if (!this.online) throw Object.assign(new Error('desconectado'), { code: 'OFFLINE' });
      sent.push({ id, jids, content });
      return jids.map((j) => ({ jid: j, ok: true }));
    },
  };
  const scheduler = createScheduler({ repos, manager, logger: silentLogger, timeZone: TZ, now: () => clock });
  const base = { title: 'Bom dia', kind: 'text', body: 'Bom dia, grupo!', groupJids: [jid], active: true };
  return { repos, scheduler, manager, sent, connectionId, jid, base, advance: (ms) => (clock += ms) };
}

test('postagem semanal sai uma única vez no horário', async () => {
  const { repos, scheduler, sent, connectionId, base } = setup();
  repos.posts.create(connectionId, { ...base, scheduleType: 'weekly', weekdays: [5], timeOfDay: '09:00' });
  await scheduler.tick();
  await scheduler.tick();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].content, { text: 'Bom dia, grupo!' });
});

test('postagem única sai e é desativada', async () => {
  const { repos, scheduler, sent, connectionId, base } = setup();
  const id = repos.posts.create(connectionId, { ...base, scheduleType: 'once', runAt: zonedToEpoch('2026-12-25T08:00', TZ) });
  await scheduler.tick();
  assert.equal(sent.length, 1);
  assert.equal(repos.posts.get(connectionId, id).active, 0);
});

test('com o WhatsApp desconectado, a postagem espera e sai quando reconectar', async () => {
  const { repos, scheduler, manager, sent, connectionId, base, advance } = setup({ online: false });
  const id = repos.posts.create(connectionId, { ...base, scheduleType: 'once', runAt: zonedToEpoch('2026-12-25T08:00', TZ) });
  await scheduler.tick();
  assert.equal(sent.length, 0);
  assert.match(repos.posts.get(connectionId, id).last_error, /desconectado/);
  assert.equal(repos.posts.get(connectionId, id).active, 1);

  manager.online = true;
  advance(60_000);
  await scheduler.tick();
  assert.equal(sent.length, 1);
  assert.equal(repos.posts.get(connectionId, id).last_error, null);
});

test('enviar agora não desativa uma postagem única ainda agendada', async () => {
  const { repos, scheduler, sent, connectionId, base } = setup();
  const id = repos.posts.create(connectionId, { ...base, scheduleType: 'once', runAt: zonedToEpoch('2026-12-31T08:00', TZ) });
  await scheduler.sendNow(repos.posts.get(connectionId, id));
  assert.equal(sent.length, 1);
  assert.equal(repos.posts.get(connectionId, id).active, 1);
});
