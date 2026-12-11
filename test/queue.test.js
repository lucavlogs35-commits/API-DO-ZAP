import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createKeyedQueue, createThrottle } from '../src/utils/queue.js';

test('fila por chave mantém a ordem e uma falha não trava as próximas', async () => {
  const enqueue = createKeyedQueue();
  const order = [];
  const slow = (v, ms) => () => new Promise((r) => setTimeout(() => { order.push(v); r(v); }, ms));
  const a = enqueue('g1', slow('a', 20));
  const b = enqueue('g1', () => Promise.reject(new Error('x')));
  const c = enqueue('g1', slow('c', 1));
  await Promise.allSettled([a, b, c]);
  assert.deepEqual(order, ['a', 'c']);
  await assert.rejects(b);
});

test('throttle espaça as ações', async () => {
  const waits = [];
  const throttle = createThrottle({ gapMs: 1000, jitterMs: 0, sleep: async (ms) => waits.push(Math.round(ms / 100) * 100) });
  await Promise.all([throttle(async () => 1), throttle(async () => 2), throttle(async () => 3)]);
  assert.equal(waits.length, 2); // a primeira sai na hora, as outras esperam o intervalo
  assert.ok(waits.every((ms) => ms >= 900 && ms <= 1000));
});
