import crypto from 'node:crypto';
import { createLogger } from '../src/utils/logger.js';

export const silentLogger = createLogger('silent');

export function sign(body, secret) {
  return `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
}

// Cliente falso: registra as chamadas em vez de chamar a Meta.
export function createFakeClient() {
  const calls = [];
  const record = (method) => async (...args) => {
    calls.push({ method, args });
    return `wamid.fake${calls.length}`;
  };
  return {
    calls,
    sent: () => calls.filter((c) => c.method !== 'markAsRead'),
    sendText: record('sendText'),
    sendButtons: record('sendButtons'),
    sendList: record('sendList'),
    sendTemplate: record('sendTemplate'),
    markAsRead: record('markAsRead'),
  };
}

export function webhookPayload({ messages = [], statuses = [], contacts = [], phoneNumberId = '111' } = {}) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA_ID',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '5511999990000', phone_number_id: phoneNumberId },
              contacts,
              messages,
              statuses,
            },
          },
        ],
      },
    ],
  };
}

export function textMessage(body, { id = 'wamid.1', from = '5511988887777', timestamp = Math.floor(Date.now() / 1000) } = {}) {
  return { from, id, timestamp: String(timestamp), type: 'text', text: { body } };
}
