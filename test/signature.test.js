import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isValidSignature, safeEqual } from '../src/whatsapp/signature.js';
import { sign } from './helpers.js';

const secret = 'app-secret';
const body = Buffer.from('{"object":"whatsapp_business_account"}');

test('aceita assinatura correta', () => {
  assert.equal(isValidSignature(body, sign(body, secret), secret), true);
});

test('recusa assinatura com segredo errado, corpo alterado ou formato inválido', () => {
  assert.equal(isValidSignature(body, sign(body, 'outro-segredo'), secret), false);
  assert.equal(isValidSignature(Buffer.from('{}'), sign(body, secret), secret), false);
  assert.equal(isValidSignature(body, sign(body, secret).replace('sha256=', ''), secret), false);
  assert.equal(isValidSignature(body, 'sha256=zz', secret), false);
  assert.equal(isValidSignature(body, undefined, secret), false);
  assert.equal(isValidSignature(undefined, sign(body, secret), secret), false);
});

test('safeEqual compara strings de tamanhos diferentes sem lançar erro', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abcd'), false);
});
