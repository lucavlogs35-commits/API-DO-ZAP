import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLinks, extractLinks } from '../src/moderation/links.js';

test('detecta links com e sem http', () => {
  const hosts = (t) => extractLinks(t).map((l) => l.host);
  assert.deepEqual(hosts('veja https://www.Exemplo.com/promo?x=1 agora'), ['exemplo.com']);
  assert.deepEqual(hosts('entra aí: chat.whatsapp.com/AbCdEf123'), ['chat.whatsapp.com']);
  assert.deepEqual(hosts('bit.ly/3abc e loja.com.br'), ['bit.ly', 'loja.com.br']);
  assert.deepEqual(hosts('www.site.net.'), ['site.net']);
});

test('não confunde texto comum, números e e-mails com link', () => {
  for (const t of ['bom dia pessoal', 'custa R$ 10.50', 'meu email é fulano@gmail.com', 'versão 2.0.1', 'ok.vamos lá']) {
    assert.deepEqual(extractLinks(t), [], t);
  }
});

test('modos: tudo, só WhatsApp e desligado', () => {
  const invite = 'https://chat.whatsapp.com/ABC';
  const normal = 'olha esse site.com';
  assert.equal(checkLinks(normal, { antiLink: 'all' })?.type, 'link');
  assert.equal(checkLinks(normal, { antiLink: 'whatsapp' }), null);
  assert.match(checkLinks(invite, { antiLink: 'whatsapp' }).reason, /WhatsApp/);
  assert.equal(checkLinks('wa.me/5511999999999', { antiLink: 'whatsapp' })?.type, 'link');
  assert.equal(checkLinks(invite, { antiLink: 'off' }), null);
});

test('sites liberados (inclui subdomínios)', () => {
  const settings = { antiLink: 'all', allowedDomains: ['youtube.com', 'www.instagram.com'] };
  assert.equal(checkLinks('https://www.youtube.com/watch?v=1', settings), null);
  assert.equal(checkLinks('https://m.youtube.com/x', settings), null);
  assert.equal(checkLinks('instagram.com/perfil', settings), null);
  assert.equal(checkLinks('youtube.com.golpe.xyz', settings)?.type, 'link');
});
