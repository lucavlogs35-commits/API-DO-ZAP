import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWebhook } from '../src/whatsapp/parser.js';
import { textMessage, webhookPayload } from './helpers.js';

test('extrai mensagem de texto com nome do contato', () => {
  const payload = webhookPayload({
    contacts: [{ wa_id: '5511988887777', profile: { name: 'Maria' } }],
    messages: [textMessage('Oi', { timestamp: 1700000000 })],
  });
  const { messages, statuses } = parseWebhook(payload);
  assert.equal(statuses.length, 0);
  assert.deepEqual(
    { ...messages[0], raw: undefined },
    {
      id: 'wamid.1',
      from: '5511988887777',
      name: 'Maria',
      timestamp: 1700000000,
      type: 'text',
      phoneNumberId: '111',
      text: 'Oi',
      replyId: null,
      raw: undefined,
    },
  );
});

test('extrai resposta de botão e de lista', () => {
  const payload = webhookPayload({
    messages: [
      { from: '1', id: 'a', timestamp: '1', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'menu', title: 'Voltar ao menu' } } },
      { from: '1', id: 'b', timestamp: '2', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'horario', title: 'Horário' } } },
      { from: '1', id: 'c', timestamp: '3', type: 'button', button: { payload: 'sim', text: 'Sim' } },
    ],
  });
  const { messages } = parseWebhook(payload);
  assert.deepEqual(messages.map((m) => [m.replyId, m.text]), [['menu', 'Voltar ao menu'], ['horario', 'Horário'], ['sim', 'Sim']]);
});

test('extrai status de entrega', () => {
  const payload = webhookPayload({
    statuses: [{ id: 'wamid.x', status: 'failed', recipient_id: '5511', timestamp: '10', errors: [{ code: 131047 }] }],
  });
  const { statuses } = parseWebhook(payload);
  assert.deepEqual(statuses, [{ id: 'wamid.x', status: 'failed', recipient: '5511', timestamp: 10, errors: [{ code: 131047 }] }]);
});

test('ignora payloads que não são do WhatsApp', () => {
  assert.deepEqual(parseWebhook({ object: 'page', entry: [] }), { messages: [], statuses: [] });
  assert.deepEqual(parseWebhook(null), { messages: [], statuses: [] });
});
