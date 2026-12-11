import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWordList, checkProfanity, findProfanity } from '../src/moderation/profanity.js';

const words = buildWordList();

test('pega palavrões com as burlas comuns', () => {
  for (const t of ['PORRA', 'pôrra', 'porraaaa', 'p0rr4', 'p.o.r.r.a', 'p o r r a', 'que merdas', 'vai tnc', 'f.d.p', 'foda-se', 'filho da puta']) {
    assert.ok(findProfanity(t, words), t);
  }
});

test('não bloqueia palavras inocentes que contêm um palavrão', () => {
  for (const t of ['computador', 'disputa', 'cumprimento', 'curso', 'bom dia, tudo certo?', 'a e o', 'cuidado']) {
    assert.equal(findProfanity(t, words), null, t);
  }
});

test('palavras extras e lista padrão desligada', () => {
  const settings = { antiProfanity: true, useDefaultWords: false, customWords: ['Golpista'] };
  assert.equal(checkProfanity('porra', settings), null);
  assert.equal(checkProfanity('esse cara é GOLPISTA', settings)?.type, 'profanity');
  assert.equal(checkProfanity('golpista', { ...settings, antiProfanity: false }), null);
});
