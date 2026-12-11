import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/server.js';
import { sign, silentLogger, textMessage, webhookPayload } from './helpers.js';

const config = { phoneNumberId: '111', verifyToken: 'verify-me', appSecret: 'segredo', messageMaxAgeSeconds: 600 };
const handled = [];
const bot = { handleMessage: async (msg) => handled.push(msg) };
const app = createApp({ config, bot, logger: silentLogger });
let server;
let baseUrl;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

function postWebhook(payload, { secret = config.appSecret } = {}) {
  const body = JSON.stringify(payload);
  return fetch(`${baseUrl}/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sign(body, secret) },
    body,
  });
}

test('GET /health', async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('verificação do webhook devolve o challenge com o token certo', async () => {
  const res = await fetch(`${baseUrl}/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345`);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '12345');
  assert.match(res.headers.get('content-type'), /text\/plain/);
});

test('verificação do webhook recusa token errado', async () => {
  const res = await fetch(`${baseUrl}/webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=12345`);
  assert.equal(res.status, 403);
});

test('POST com assinatura inválida é recusado e não chega no bot', async () => {
  handled.length = 0;
  const res = await postWebhook(webhookPayload({ messages: [textMessage('oi', { id: 'wamid.bad' })] }), { secret: 'falso' });
  assert.equal(res.status, 401);
  await app.locals.drain();
  assert.equal(handled.length, 0);
});

test('POST válido responde 200 e entrega a mensagem ao bot uma única vez', async () => {
  handled.length = 0;
  const payload = webhookPayload({ messages: [textMessage('oi', { id: 'wamid.ok' })] });
  assert.equal((await postWebhook(payload)).status, 200);
  assert.equal((await postWebhook(payload)).status, 200); // reentrega da Meta
  await app.locals.drain();
  assert.deepEqual(handled.map((m) => m.id), ['wamid.ok']);
});

test('ignora mensagens antigas e de outro número da conta', async () => {
  handled.length = 0;
  const old = Math.floor(Date.now() / 1000) - 3600;
  await postWebhook(webhookPayload({ messages: [textMessage('oi', { id: 'wamid.old', timestamp: old })] }));
  await postWebhook(webhookPayload({ messages: [textMessage('oi', { id: 'wamid.other' })], phoneNumberId: '222' }));
  await app.locals.drain();
  assert.equal(handled.length, 0);
});

test('JSON inválido devolve 400 sem stack trace', async () => {
  const res = await fetch(`${baseUrl}/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{quebrado' });
  assert.equal(res.status, 400);
  assert.doesNotMatch(await res.text(), /at /);
});
