// Cliente da WhatsApp Cloud API (Graph API da Meta).
// Endpoint: POST https://graph.facebook.com/{versão}/{phone-number-id}/messages

const GRAPH_URL = 'https://graph.facebook.com';

// Limites documentados pela Meta. Validar antes de enviar evita erro 100 (parâmetro inválido) em produção.
export const LIMITS = Object.freeze({
  textBody: 4096,
  interactiveBody: 1024,
  header: 60,
  footer: 60,
  maxButtons: 3,
  buttonId: 256,
  buttonTitle: 20,
  listButton: 20,
  maxSections: 10,
  maxRows: 10,
  sectionTitle: 24,
  rowId: 200,
  rowTitle: 24,
  rowDescription: 72,
});

// Erros temporários (limite de taxa, instabilidade da Meta): vale tentar de novo com backoff.
const RETRYABLE_ERROR_CODES = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131056]);

// Erros comuns com explicação em português, para o log já dizer o que fazer.
const ERROR_HINTS = {
  100: 'Parâmetro inválido na requisição. Confira o formato da mensagem.',
  190: 'Token inválido ou expirado. O token temporário dura 24h; em produção use um token de System User.',
  131026: 'Mensagem não entregue: o número pode não ter WhatsApp ou o usuário não aceitou os termos atuais.',
  131030: 'Número fora da lista de destinatários de teste. Adicione-o em WhatsApp > API Setup no painel da Meta.',
  131047: 'Passaram mais de 24h desde a última mensagem do cliente. Fora dessa janela só é possível enviar template aprovado.',
  132001: 'Template inexistente ou não aprovado para esse idioma.',
};

export class WhatsAppApiError extends Error {
  constructor(message, { status = null, code = null, subcode = null, traceId = null, retryable = false, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'WhatsAppApiError';
    this.status = status;
    this.code = code;
    this.subcode = subcode;
    this.traceId = traceId;
    this.retryable = retryable;
    this.hint = ERROR_HINTS[code] ?? null;
  }
}

function assertText(value, max, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(`${field} deve ser um texto não vazio`);
  }
  const length = [...value].length; // conta emojis como 1 caractere
  if (length > max) throw new RangeError(`${field} tem ${length} caracteres (máximo ${max})`);
}

function assertUnique(values, field) {
  if (new Set(values).size !== values.length) throw new RangeError(`${field} não pode ter valores repetidos`);
}

function addHeaderAndFooter(interactive, { header, footer } = {}) {
  if (header) {
    assertText(header, LIMITS.header, 'header');
    interactive.header = { type: 'text', text: header };
  }
  if (footer) {
    assertText(footer, LIMITS.footer, 'footer');
    interactive.footer = { text: footer };
  }
  return interactive;
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createWhatsAppClient({
  token,
  phoneNumberId,
  apiVersion,
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  maxRetries = 3,
  baseDelayMs = 1000,
  timeoutMs = 15_000,
}) {
  const url = `${GRAPH_URL}/${apiVersion}/${phoneNumberId}/messages`;

  const backoff = (attempt) => Math.min(baseDelayMs * 2 ** attempt, 15_000) + Math.random() * 250;

  async function post(body) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        // Falha de rede ou timeout. Observação: em timeout a Meta pode ter recebido o pedido,
        // então repetir pode (raramente) duplicar a mensagem. Preferimos isso a perder a resposta.
        if (attempt < maxRetries) {
          await sleep(backoff(attempt));
          continue;
        }
        throw new WhatsAppApiError(`Falha de rede ao chamar a API do WhatsApp: ${err.message}`, {
          retryable: true,
          cause: err,
        });
      }

      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;

      const e = data.error ?? {};
      const retryable = res.status === 429 || res.status >= 500 || RETRYABLE_ERROR_CODES.has(e.code);
      if (retryable && attempt < maxRetries) {
        await sleep(backoff(attempt));
        continue;
      }

      const details = e.error_data?.details ? ` (${e.error_data.details})` : '';
      throw new WhatsAppApiError(`${e.message ?? `HTTP ${res.status}`}${details}`, {
        status: res.status,
        code: e.code ?? null,
        subcode: e.error_subcode ?? null,
        traceId: e.fbtrace_id ?? null,
        retryable,
      });
    }
  }

  // Envia uma mensagem e devolve o id dela (wamid...), útil para rastrear status de entrega.
  async function send(to, type, payload) {
    const data = await post({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type,
      [type]: payload,
    });
    return data.messages?.[0]?.id ?? null;
  }

  return {
    sendText(to, body, { previewUrl = false } = {}) {
      assertText(body, LIMITS.textBody, 'body');
      return send(to, 'text', { body, preview_url: previewUrl });
    },

    // Até 3 botões de resposta rápida. buttons: [{ id, title }]
    sendButtons(to, body, buttons, options) {
      assertText(body, LIMITS.interactiveBody, 'body');
      if (!Array.isArray(buttons) || buttons.length < 1 || buttons.length > LIMITS.maxButtons) {
        throw new RangeError(`buttons deve ter de 1 a ${LIMITS.maxButtons} itens`);
      }
      for (const b of buttons) {
        assertText(b.id, LIMITS.buttonId, 'button.id');
        assertText(b.title, LIMITS.buttonTitle, 'button.title');
      }
      assertUnique(buttons.map((b) => b.id), 'button.id');
      assertUnique(buttons.map((b) => b.title), 'button.title');

      const interactive = addHeaderAndFooter(
        {
          type: 'button',
          body: { text: body },
          action: { buttons: buttons.map(({ id, title }) => ({ type: 'reply', reply: { id, title } })) },
        },
        options,
      );
      return send(to, 'interactive', interactive);
    },

    // Lista com até 10 opções no total. sections: [{ title?, rows: [{ id, title, description? }] }]
    sendList(to, body, buttonText, sections, options) {
      assertText(body, LIMITS.interactiveBody, 'body');
      assertText(buttonText, LIMITS.listButton, 'buttonText');
      if (!Array.isArray(sections) || sections.length < 1 || sections.length > LIMITS.maxSections) {
        throw new RangeError(`sections deve ter de 1 a ${LIMITS.maxSections} itens`);
      }

      const rows = sections.flatMap((s) => s.rows ?? []);
      if (rows.length < 1 || rows.length > LIMITS.maxRows) {
        throw new RangeError(`a lista deve ter de 1 a ${LIMITS.maxRows} opções no total`);
      }
      for (const s of sections) {
        // com mais de uma seção, o título de cada seção é obrigatório
        if (sections.length > 1 || s.title) assertText(s.title, LIMITS.sectionTitle, 'section.title');
      }
      for (const r of rows) {
        assertText(r.id, LIMITS.rowId, 'row.id');
        assertText(r.title, LIMITS.rowTitle, 'row.title');
        if (r.description) assertText(r.description, LIMITS.rowDescription, 'row.description');
      }
      assertUnique(rows.map((r) => r.id), 'row.id');

      const interactive = addHeaderAndFooter(
        {
          type: 'list',
          body: { text: body },
          action: {
            button: buttonText,
            sections: sections.map((s) => ({
              ...(s.title && { title: s.title }),
              rows: s.rows.map(({ id, title, description }) => ({ id, title, ...(description && { description }) })),
            })),
          },
        },
        options,
      );
      return send(to, 'interactive', interactive);
    },

    // Templates são obrigatórios para iniciar conversa ou responder fora da janela de 24h.
    // Precisam ser criados e aprovados antes no WhatsApp Manager.
    sendTemplate(to, name, languageCode = 'pt_BR', components = []) {
      assertText(name, 512, 'template name');
      return send(to, 'template', {
        name,
        language: { code: languageCode },
        ...(components.length > 0 && { components }),
      });
    },

    // Marca a mensagem recebida como lida (os dois tiques azuis aparecem para o cliente).
    async markAsRead(messageId) {
      await post({ messaging_product: 'whatsapp', status: 'read', message_id: messageId });
    },
  };
}
