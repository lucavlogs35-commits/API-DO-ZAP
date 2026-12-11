import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTable, previewPost, renderPost, renderTable, validatePost } from '../src/posts/format.js';
import { describeSchedule, dueRunKey, epochToLocalInput, zonedParts, zonedToEpoch } from '../src/posts/schedule.js';

const TZ = 'America/Sao_Paulo';

test('lista numerada com título em negrito', () => {
  assert.deepEqual(renderPost({ kind: 'list', title: 'Regras', body: 'Sem spam\n\n Respeito \n' }), { text: '*Regras*\n\n1. Sem spam\n2. Respeito' });
});

test('tabela alinhada em monoespaçado, aceitando ; | e formato markdown', () => {
  const rows = parseTable('| Nome | Pts |\n|---|---|\n| Ana | 30 |\nBruno; 5');
  assert.deepEqual(rows, [['Nome', 'Pts'], ['Ana', '30'], ['Bruno', '5']]);
  assert.equal(renderTable(rows), 'Nome  | Pts\n------+----\nAna   | 30\nBruno | 5');
  assert.equal(renderPost({ kind: 'table', title: 'Ranking', body: 'Nome;Pts\nAna;30' }).text, '*Ranking*\n```\nNome | Pts\n-----+----\nAna  | 30\n```');
});

test('enquete nativa e validações', () => {
  assert.deepEqual(renderPost({ kind: 'poll', title: 'Melhor dia?', body: 'Sábado\nDomingo' }), {
    poll: { name: 'Melhor dia?', values: ['Sábado', 'Domingo'], selectableCount: 1 },
  });
  assert.match(previewPost({ kind: 'poll', title: 'P?', body: 'a\nb' }), /📊 P\?\n◯ a\n◯ b/);
  assert.deepEqual(validatePost({ kind: 'poll', title: 'P', body: 'só uma' }).length, 1);
  assert.deepEqual(validatePost({ kind: 'poll', title: 'P', body: 'a\na' }).length, 1);
  assert.deepEqual(validatePost({ kind: 'table', title: 'T', body: 'só cabeçalho' }).length, 1);
  assert.deepEqual(validatePost({ kind: 'text', title: '', body: '' }).length, 2);
  assert.deepEqual(validatePost({ kind: 'text', title: 'Oi', body: 'Bom dia!' }), []);
});

test('fuso horário de São Paulo (UTC-3)', () => {
  const epoch = zonedToEpoch('2026-12-25T09:30', TZ);
  assert.equal(new Date(epoch).toISOString(), '2026-12-25T12:30:00.000Z');
  assert.equal(epochToLocalInput(epoch, TZ), '2026-12-25T09:30');
  assert.deepEqual(zonedParts(epoch, TZ), { date: '2026-12-25', time: '09:30', minutes: 570, weekday: 5 });
  assert.equal(zonedToEpoch('lixo', TZ), null);
});

test('agendamento semanal: sai no horário, uma vez por dia, dentro da tolerância', () => {
  const post = { active: 1, schedule_type: 'weekly', weekdays: [5], time_of_day: '09:00', last_run_key: null };
  const at = (hhmm) => zonedToEpoch(`2026-12-25T${hhmm}`, TZ); // sexta-feira
  assert.equal(dueRunKey(post, at('08:59'), TZ), null);
  assert.equal(dueRunKey(post, at('09:00'), TZ), '2026-12-25 09:00');
  assert.equal(dueRunKey(post, at('09:25'), TZ), '2026-12-25 09:00');
  assert.equal(dueRunKey(post, at('09:31'), TZ), null);
  assert.equal(dueRunKey({ ...post, last_run_key: '2026-12-25 09:00' }, at('09:05'), TZ), null);
  assert.equal(dueRunKey({ ...post, weekdays: [1] }, at('09:00'), TZ), null);
  assert.equal(dueRunKey({ ...post, active: 0 }, at('09:00'), TZ), null);
  assert.equal(describeSchedule(post, TZ), 'Sex às 09:00');
});

test('agendamento único e manual', () => {
  const runAt = zonedToEpoch('2026-12-25T09:00', TZ);
  const once = { active: 1, schedule_type: 'once', run_at: runAt, last_run_key: null };
  assert.equal(dueRunKey(once, runAt - 1000, TZ), null);
  assert.equal(dueRunKey(once, runAt + 1000, TZ), 'once');
  assert.equal(dueRunKey({ ...once, last_run_key: 'once' }, runAt + 1000, TZ), null);
  assert.equal(dueRunKey({ active: 1, schedule_type: 'manual' }, runAt, TZ), null);
});
