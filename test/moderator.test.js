import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createModerator, findViolation, renderTemplate } from '../src/moderation/moderator.js';
import { DEFAULT_GROUP_SETTINGS } from '../src/moderation/settings.js';
import { createTestDb, seedGroup, silentLogger } from './helpers.js';

function setup(overrides = {}) {
  const { repos } = createTestDb();
  const settings = { ...DEFAULT_GROUP_SETTINGS, enabled: true, ...overrides };
  const { connectionId, jid } = seedGroup(repos, { settings });
  const moderator = createModerator({ repos, logger: silentLogger });
  const calls = [];
  const ctx = (fields = {}) => ({
    connectionId,
    groupJid: jid,
    participant: '5511988887777@s.whatsapp.net',
    mention: '@5511988887777',
    text: '',
    senderIsAdmin: false,
    botIsAdmin: true,
    deleteMessage: async () => calls.push('delete'),
    sendText: async (text, mentions) => calls.push(['send', text, mentions]),
    removeParticipant: async () => calls.push('remove'),
    ...fields,
  });
  return { repos, moderator, settings, ctx, calls, connectionId, jid };
}

test('mensagem limpa não gera ação', async () => {
  const { moderator, settings, ctx, calls } = setup();
  assert.equal((await moderator.handle(ctx({ text: 'bom dia, grupo!' }), settings)).action, 'none');
  assert.deepEqual(calls, []);
});

test('link: apaga, adverte com menção e registra no histórico', async () => {
  const { moderator, settings, ctx, calls, repos, connectionId, jid } = setup();
  const result = await moderator.handle(ctx({ text: 'compre em loja.com' }), settings);
  assert.equal(result.action, 'warned');
  assert.equal(calls[0], 'delete');
  assert.deepEqual(calls[1], ['send', '⚠️ @5511988887777, advertência 1/3: links não são permitidos neste grupo.', ['5511988887777@s.whatsapp.net']]);
  assert.deepEqual(repos.modLog.recent(connectionId, jid).map((l) => l.action), ['warned', 'deleted']);
});

test('na terceira advertência remove do grupo e zera a contagem', async () => {
  const { moderator, settings, ctx, calls, repos, connectionId, jid } = setup();
  await moderator.handle(ctx({ text: 'porra' }), settings);
  await moderator.handle(ctx({ text: 'merda' }), settings);
  const result = await moderator.handle(ctx({ text: 'site.com' }), settings);
  assert.equal(result.action, 'removed');
  assert.ok(calls.includes('remove'));
  assert.match(calls.at(-2)[1], /atingiu 3 advertências/);
  assert.deepEqual(repos.warnings.summary(connectionId, jid), []);
});

test('sem remoção automática, só continua advertindo', async () => {
  const { moderator, settings, ctx, calls } = setup({ maxWarnings: 1, removeOnMaxWarnings: false });
  const result = await moderator.handle(ctx({ text: 'porra' }), settings);
  assert.equal(result.action, 'warned');
  assert.ok(!calls.includes('remove'));
});

test('admins do grupo são ignorados (configurável)', async () => {
  const { moderator, settings, ctx, calls } = setup();
  assert.equal((await moderator.handle(ctx({ text: 'site.com', senderIsAdmin: true }), settings)).why, 'admin');
  assert.deepEqual(calls, []);
  const strict = { ...settings, ignoreAdmins: false };
  assert.equal((await moderator.handle(ctx({ text: 'site.com', senderIsAdmin: true }), strict)).action, 'warned');
});

test('bot sem admin e moderação desligada não fazem nada', async () => {
  const { moderator, settings, ctx, calls } = setup();
  assert.equal((await moderator.handle(ctx({ text: 'site.com', botIsAdmin: false }), settings)).why, 'bot-not-admin');
  assert.equal((await moderator.handle(ctx({ text: 'site.com' }), { ...settings, enabled: false })).why, 'disabled');
  assert.deepEqual(calls, []);
});

test('link tem prioridade e modelos de mensagem são preenchidos', () => {
  assert.equal(findViolation('porra site.com', { ...DEFAULT_GROUP_SETTINGS }).type, 'link');
  assert.equal(renderTemplate('{usuario} {n}/{max} {motivo} {outro}', { usuario: '@1', n: 2, max: 3, motivo: 'x' }), '@1 2/3 x {outro}');
});
