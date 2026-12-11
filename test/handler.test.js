import assert from 'node:assert/strict';
import { test } from 'node:test';
import { content } from '../src/bot/content.js';
import { createBot, detectIntent } from '../src/bot/handler.js';
import { createMemorySessionStore } from '../src/bot/sessions.js';
import { LIMITS } from '../src/whatsapp/client.js';
import { createFakeClient, silentLogger } from './helpers.js';

function setup() {
  let clock = 1_700_000_000_000;
  const client = createFakeClient();
  const handoffs = [];
  const bot = createBot({
    client,
    sessions: createMemorySessionStore({ now: () => clock }),
    content,
    logger: silentLogger,
    handoffMinutes: 60,
    onHandoff: async (msg) => handoffs.push(msg.from),
    now: () => clock,
  });
  let seq = 0;
  const send = (fields) => bot.handleMessage({ id: `wamid.${++seq}`, from: '5511988887777', name: 'Maria', type: 'text', text: null, replyId: null, ...fields });
  return { client, handoffs, send, advance: (ms) => (clock += ms) };
}

test('detecta intenção por botão, número e palavra-chave (sem acento e palavra inteira)', () => {
  const intent = (fields) => detectIntent({ text: null, replyId: null, ...fields }, content);
  assert.equal(intent({ replyId: 'horario' }), 'horario');
  assert.equal(intent({ text: '2' }), 'endereco');
  assert.equal(intent({ text: '99' }), null);
  assert.equal(intent({ text: 'Bom dia! Qual o HORÁRIO de vocês?' }), 'horario');
  assert.equal(intent({ text: 'Quanto custa?' }), 'servicos');
  assert.equal(intent({ text: 'quero falar com um atendente' }), 'atendente');
  assert.equal(intent({ text: 'Oi' }), 'menu');
  assert.equal(intent({ text: 'biscoito' }), null);
});

test('primeiro contato: cumprimenta pelo nome e mostra o menu em uma única mensagem', async () => {
  const { client, send } = setup();
  await send({ text: 'oi' });
  const sent = client.sent();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'sendList');
  const [to, body, button, sections] = sent[0].args;
  assert.equal(to, '5511988887777');
  assert.match(body, /Olá, Maria!/);
  assert.equal(button, content.menuButton);
  assert.equal(sections[0].rows.length, content.menuItems.length);
  assert.ok(client.calls.some((c) => c.method === 'markAsRead' && c.args[0] === 'wamid.1'));
});

test('opção do menu: responde com o texto e botões de próximo passo', async () => {
  const { client, send } = setup();
  await send({ type: 'interactive', replyId: 'horario', text: 'Horário' });
  const [call] = client.sent();
  assert.equal(call.method, 'sendButtons');
  assert.match(call.args[1], /Horário de funcionamento/);
  assert.deepEqual(call.args[2].map((b) => b.id), ['menu', 'atendente']);
});

test('texto não entendido: avisa e mostra o menu (sem repetir o cumprimento)', async () => {
  const { client, send } = setup();
  await send({ text: 'oi' });
  await send({ text: 'asdfgh' });
  const body = client.sent()[1].args[1];
  assert.match(body, /não entendi/);
  assert.doesNotMatch(body, /Olá/);
});

test('mídia: avisa que só entende texto', async () => {
  const { client, send } = setup();
  await send({ type: 'image' });
  assert.match(client.sent()[0].args[1], /só entendo mensagens de texto/);
});

test('atendente humano: bot silencia até o cliente pedir o menu ou o prazo acabar', async () => {
  const { client, handoffs, send, advance } = setup();
  await send({ text: 'quero falar com atendente' });
  assert.equal(client.sent()[0].method, 'sendText');
  assert.deepEqual(handoffs, ['5511988887777']);

  await send({ text: 'oi, tudo bem?' }); // conversa com o humano: bot não responde
  assert.equal(client.sent().length, 1);

  await send({ text: 'Menu' }); // pedido explícito reativa o bot
  assert.equal(client.sent().length, 2);
  assert.equal(client.sent()[1].method, 'sendList');

  await send({ replyId: 'atendente', type: 'interactive' });
  advance(61 * 60_000); // depois de 61 minutos o bot volta sozinho
  await send({ text: 'horario' });
  assert.equal(client.sent().at(-1).method, 'sendButtons');
});

test('conteúdo respeita os limites da Meta', () => {
  assert.ok(content.menuItems.length <= LIMITS.maxRows);
  assert.ok([...content.menuButton].length <= LIMITS.listButton);
  assert.ok([...content.backToMenuButton].length <= LIMITS.buttonTitle);
  assert.ok([...content.talkToHumanButton].length <= LIMITS.buttonTitle);
  for (const item of content.menuItems) {
    assert.ok([...item.title].length <= LIMITS.rowTitle, item.title);
    assert.ok([...(item.description ?? '')].length <= LIMITS.rowDescription, item.id);
    if (item.answer) assert.ok([...`${item.answer}\n\n${content.afterAnswer}`].length <= LIMITS.interactiveBody, item.id);
  }
});
