import { getContentType, jidNormalizedUser, normalizeMessageContent } from 'baileys';

// Extrai todo texto visível de uma mensagem: texto, legenda de mídia, enquete, e mensagens editadas
// (quem manda uma mensagem normal e depois edita para pôr um link também é pego).
export function extractText(message) {
  const content = normalizeMessageContent(message);
  if (!content) return '';
  const type = getContentType(content);
  const value = content[type];

  if (type === 'conversation') return value ?? '';
  if (type === 'protocolMessage') return value?.editedMessage ? extractText(value.editedMessage) : '';
  if (!value || typeof value !== 'object') return '';

  const options = (value.options ?? []).map((o) => o.optionName); // enquetes
  return [value.text, value.caption, value.title, value.description, value.name, ...options]
    .filter((s) => typeof s === 'string' && s.length > 0)
    .join('\n');
}

// Chave da mensagem a apagar. Numa edição, apaga a mensagem original (a edição aponta para ela).
export function deletionKey(msg) {
  const content = normalizeMessageContent(msg.message);
  const edited = content?.protocolMessage?.editedMessage ? content.protocolMessage.key : null;
  if (edited?.id) {
    return { remoteJid: msg.key.remoteJid, fromMe: false, id: edited.id, participant: msg.key.participant };
  }
  return msg.key;
}

// O WhatsApp identifica pessoas por número (@s.whatsapp.net) ou por LID (@lid, identificador anônimo).
// Compara todas as formas conhecidas para saber se alguém é admin do grupo.
export function isParticipantAdmin(metadata, ids) {
  const targets = new Set(ids.filter(Boolean).map(jidNormalizedUser));
  if (!metadata?.participants || targets.size === 0) return false;
  return metadata.participants.some(
    (p) => Boolean(p.admin) && [p.id, p.lid, p.phoneNumber].filter(Boolean).some((id) => targets.has(jidNormalizedUser(id))),
  );
}
