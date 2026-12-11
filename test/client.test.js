import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWhatsAppClient, WhatsAppApiError } from '../src/whatsapp/client.js';

function fakeFetch(responses) {
  const requests = [];
  const fn = async (url, init) => {
    requests.push({ url, init, body: JSON.parse(init.body) });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return { ok: next.status < 400, status: next.status, json: async () => next.body };
  };
  fn.requests = requests;
  return fn;
}

const ok = { status: 200, body: { messaging_product: 'whatsapp', messages: [{ id: 'wamid.OK' }] } };

function makeClient(fetchImpl) {
  return createWhatsAppClient({ token: 'TOKEN', phoneNumberId: '111', apiVersion: 'v26.0', fetchImpl, sleep: async () => {} });
}

test('envia texto para o endpoint certo e devolve o id da mensagem', async () => {
  const fetchImpl = fakeFetch([ok]);
  const id = await makeClient(fetchImpl).sendText('5511988887777', 'Olá');
  assert.equal(id, 'wamid.OK');
  const [req] = fetchImpl.requests;
  assert.equal(req.url, 'https://graph.facebook.com/v26.0/111/messages');
  assert.equal(req.init.headers.Authorization, 'Bearer TOKEN');
  assert.deepEqual(req.body, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: '5511988887777',
    type: 'text',
    text: { body: 'Olá', preview_url: false },
  });
});

test('monta mensagem com botões no formato da API', async () => {
  const fetchImpl = fakeFetch([ok]);
  await makeClient(fetchImpl).sendButtons('1', 'Escolha', [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], { footer: 'rodapé' });
  assert.deepEqual(fetchImpl.requests[0].body.interactive, {
    type: 'button',
    body: { text: 'Escolha' },
    action: { buttons: [{ type: 'reply', reply: { id: 'a', title: 'A' } }, { type: 'reply', reply: { id: 'b', title: 'B' } }] },
    footer: { text: 'rodapé' },
  });
});

test('valida limites antes de chamar a API', () => {
  const client = makeClient(fakeFetch([]));
  const four = [1, 2, 3, 4].map((n) => ({ id: `${n}`, title: `${n}` }));
  assert.throws(() => client.sendButtons('1', 'x', four), RangeError);
  assert.throws(() => client.sendButtons('1', 'x', [{ id: 'a', title: 'um título longo demais aqui' }]), RangeError);
  assert.throws(() => client.sendButtons('1', 'x', [{ id: 'a', title: 'A' }, { id: 'a', title: 'B' }]), RangeError);
  assert.throws(() => client.sendText('1', ''), TypeError);
  const elevenRows = Array.from({ length: 11 }, (_, i) => ({ id: `${i}`, title: `${i}` }));
  assert.throws(() => client.sendList('1', 'x', 'Ver', [{ rows: elevenRows }]), RangeError);
  assert.throws(() => client.sendList('1', 'x', 'Ver', [{ rows: [{ id: 'a', title: 'A' }] }, { rows: [{ id: 'b', title: 'B' }] }]), TypeError);
});

test('tenta de novo em limite de taxa e erro temporário', async () => {
  const fetchImpl = fakeFetch([
    { status: 429, body: { error: { code: 130429, message: 'Rate limit hit' } } },
    { status: 500, body: {} },
    new Error('ECONNRESET'),
    ok,
  ]);
  const id = await makeClient(fetchImpl).sendText('1', 'oi');
  assert.equal(id, 'wamid.OK');
  assert.equal(fetchImpl.requests.length, 4);
});

test('não repete erro definitivo e explica a causa', async () => {
  const fetchImpl = fakeFetch([
    { status: 400, body: { error: { code: 131047, message: 'Re-engagement message', fbtrace_id: 'T1', error_data: { details: 'fora da janela' } } } },
  ]);
  await assert.rejects(makeClient(fetchImpl).sendText('1', 'oi'), (err) => {
    assert.ok(err instanceof WhatsAppApiError);
    assert.equal(err.code, 131047);
    assert.equal(err.retryable, false);
    assert.equal(err.traceId, 'T1');
    assert.match(err.message, /fora da janela/);
    assert.match(err.hint, /24h/);
    return true;
  });
  assert.equal(fetchImpl.requests.length, 1);
});

test('desiste após o número máximo de tentativas', async () => {
  const fetchImpl = fakeFetch(Array.from({ length: 4 }, () => ({ status: 503, body: {} })));
  await assert.rejects(makeClient(fetchImpl).sendText('1', 'oi'), (err) => err.retryable === true && err.status === 503);
  assert.equal(fetchImpl.requests.length, 4);
});

test('marca mensagem como lida', async () => {
  const fetchImpl = fakeFetch([{ status: 200, body: { success: true } }]);
  await makeClient(fetchImpl).markAsRead('wamid.IN');
  assert.deepEqual(fetchImpl.requests[0].body, { messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.IN' });
});
