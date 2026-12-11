import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDbAuthState } from '../src/whatsapp/auth-state.js';
import { deletionKey, extractText, isParticipantAdmin } from '../src/whatsapp/message-utils.js';
import { createTestDb, seedGroup } from './helpers.js';

test('sessão do WhatsApp sobrevive a um reinício (salva no banco com Buffers)', async () => {
  const { db, repos } = createTestDb();
  const { connectionId } = seedGroup(repos);

  const first = createDbAuthState(db, connectionId);
  first.state.creds.me = { id: '5511999990000:1@s.whatsapp.net' };
  await first.saveCreds();
  await first.state.keys.set({ 'pre-key': { 1: { public: Buffer.from([1, 2, 3]), private: Buffer.from([4]) }, 2: null } });

  const second = createDbAuthState(db, connectionId);
  assert.equal(second.state.creds.me.id, '5511999990000:1@s.whatsapp.net');
  assert.ok(Buffer.isBuffer(second.state.creds.noiseKey.public));
  const keys = await second.state.keys.get('pre-key', ['1', '2']);
  assert.deepEqual([...keys['1'].public], [1, 2, 3]);
  assert.equal(keys['2'], undefined);
  assert.equal(repos.connections.paired().length, 1);

  second.clear();
  assert.equal(createDbAuthState(db, connectionId).state.creds.me, undefined);
  assert.equal(repos.connections.paired().length, 0);
});

test('extrai texto de mensagem comum, legenda, temporária, enquete e edição', () => {
  assert.equal(extractText({ conversation: 'oi' }), 'oi');
  assert.equal(extractText({ extendedTextMessage: { text: 'veja site.com' } }), 'veja site.com');
  assert.equal(extractText({ imageMessage: { caption: 'promo bit.ly/x' } }), 'promo bit.ly/x');
  assert.equal(extractText({ ephemeralMessage: { message: { conversation: 'escondida' } } }), 'escondida');
  assert.equal(extractText({ pollCreationMessage: { name: 'Vote', options: [{ optionName: 'site.com' }] } }), 'Vote\nsite.com');
  const edit = { editedMessage: { message: { protocolMessage: { type: 14, key: { id: 'ORIGINAL' }, editedMessage: { conversation: 'agora com link.com' } } } } };
  assert.equal(extractText(edit), 'agora com link.com');
  assert.equal(extractText({ stickerMessage: {} }), '');
  assert.equal(extractText(undefined), '');
});

test('numa edição, apaga a mensagem original', () => {
  const key = { remoteJid: 'g@g.us', id: 'EDIT', participant: '1@lid', fromMe: false };
  const message = { editedMessage: { message: { protocolMessage: { key: { id: 'ORIGINAL' }, editedMessage: { conversation: 'x' } } } } };
  assert.deepEqual(deletionKey({ key, message }), { remoteJid: 'g@g.us', fromMe: false, id: 'ORIGINAL', participant: '1@lid' });
  assert.equal(deletionKey({ key, message: { conversation: 'x' } }), key);
});

test('reconhece admin por número ou por LID', () => {
  const meta = {
    participants: [
      { id: '111@lid', phoneNumber: '5511911111111@s.whatsapp.net', admin: 'admin' },
      { id: '222@lid', admin: null },
      { id: '5511933333333@s.whatsapp.net', admin: 'superadmin' },
    ],
  };
  assert.equal(isParticipantAdmin(meta, ['111@lid']), true);
  assert.equal(isParticipantAdmin(meta, ['5511911111111:7@s.whatsapp.net']), true); // com número do aparelho
  assert.equal(isParticipantAdmin(meta, [undefined, '5511933333333@s.whatsapp.net']), true);
  assert.equal(isParticipantAdmin(meta, ['222@lid']), false);
  assert.equal(isParticipantAdmin(undefined, ['111@lid']), false);
});
