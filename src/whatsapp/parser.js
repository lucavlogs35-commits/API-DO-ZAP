// Converte o payload do webhook da Meta (bem aninhado) em listas simples de mensagens e status.
// Formato de entrada: { object, entry: [{ changes: [{ field: 'messages', value: { metadata, contacts, messages, statuses } }] }] }

function normalizeMessage(msg, contactNames, metadata) {
  const message = {
    id: msg.id,
    from: msg.from,
    name: contactNames.get(msg.from) ?? null,
    timestamp: Number(msg.timestamp),
    type: msg.type,
    phoneNumberId: metadata?.phone_number_id ?? null,
    text: null, // texto digitado ou título do botão/item escolhido
    replyId: null, // id do botão/item de lista escolhido (definido por nós no envio)
    raw: msg,
  };

  switch (msg.type) {
    case 'text':
      message.text = msg.text?.body ?? '';
      break;
    case 'interactive': {
      const reply = msg.interactive?.button_reply ?? msg.interactive?.list_reply;
      if (reply) {
        message.replyId = reply.id;
        message.text = reply.title;
      }
      break;
    }
    case 'button': // botão de resposta rápida de um template
      message.replyId = msg.button?.payload ?? null;
      message.text = msg.button?.text ?? null;
      break;
    default:
      // image, audio, video, document, sticker, location, contacts, reaction...: o bot decide o que fazer
      break;
  }

  return message;
}

export function parseWebhook(payload) {
  const messages = [];
  const statuses = [];

  if (payload?.object !== 'whatsapp_business_account') return { messages, statuses };

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue;
      const value = change.value ?? {};
      const contactNames = new Map((value.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? null]));

      for (const msg of value.messages ?? []) {
        messages.push(normalizeMessage(msg, contactNames, value.metadata));
      }

      for (const st of value.statuses ?? []) {
        statuses.push({
          id: st.id,
          status: st.status, // sent | delivered | read | failed
          recipient: st.recipient_id,
          timestamp: Number(st.timestamp),
          errors: st.errors ?? [],
        });
      }
    }
  }

  return { messages, statuses };
}
