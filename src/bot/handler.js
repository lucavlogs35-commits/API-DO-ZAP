import { maskPhone } from '../utils/logger.js';
import { containsPhrase, normalize } from './text.js';

const MENU = 'menu';
const HUMAN = 'atendente';
const TEXT_TYPES = new Set(['text', 'interactive', 'button']);

// Descobre o que o cliente quer: clique em botão/lista > número digitado > palavra-chave.
export function detectIntent(message, content) {
  const knownIds = new Set([MENU, ...content.menuItems.map((i) => i.id)]);
  if (message.replyId && knownIds.has(message.replyId)) return message.replyId;

  const text = normalize(message.text);
  if (!text) return null;

  if (/^\d+$/.test(text)) return content.menuItems[Number(text) - 1]?.id ?? null;

  // Opções específicas vêm antes das saudações: "bom dia, qual o horário?" -> horario
  for (const item of content.menuItems) {
    if (item.keywords?.some((k) => containsPhrase(text, normalize(k)))) return item.id;
  }
  if (content.menuKeywords.some((k) => containsPhrase(text, normalize(k)))) return MENU;

  return null;
}

export function createBot({ client, sessions, content, logger, handoffMinutes = 60, onHandoff, now = Date.now }) {
  const itemsById = new Map(content.menuItems.map((item) => [item.id, item]));
  const menuRows = content.menuItems.map(({ id, title, description }) => ({ id, title, description }));

  // Cada resposta usa UMA mensagem (texto + botões/lista juntos): menos mensagens = menor custo na API oficial.
  function sendMenu(to, intro) {
    const body = intro ? `${intro}\n\n${content.menuBody}` : content.menuBody;
    return client.sendList(to, body, content.menuButton, [{ title: content.menuSectionTitle, rows: menuRows }]);
  }

  function sendAnswer(to, answer) {
    return client.sendButtons(to, `${answer}\n\n${content.afterAnswer}`, [
      { id: MENU, title: content.backToMenuButton },
      { id: HUMAN, title: content.talkToHumanButton },
    ]);
  }

  async function handleMessage(message) {
    const to = message.from;
    const log = { from: maskPhone(to), messageId: message.id };

    // Não bloqueia a resposta: se falhar, só registra.
    client.markAsRead(message.id).catch((err) => logger.warn('falha ao marcar como lida', { ...log, err }));

    const session = (await sessions.get(to)) ?? {};
    const intent = detectIntent(message, content);

    // Em atendimento humano o bot fica em silêncio, a menos que o cliente peça o menu explicitamente.
    if (session.handoffUntil > now()) {
      const wantsMenu = message.replyId === MENU || normalize(message.text) === MENU;
      if (!wantsMenu) {
        logger.info('mensagem durante atendimento humano; bot em silêncio', log);
        return;
      }
      delete session.handoffUntil;
    }

    if (!TEXT_TYPES.has(message.type)) {
      await sendMenu(to, content.unsupportedType);
    } else if (intent === HUMAN) {
      session.handoffUntil = now() + handoffMinutes * 60_000;
      await client.sendText(to, content.handoff);
      logger.warn('cliente pediu atendente humano', log);
      await onHandoff?.(message);
    } else if (intent && itemsById.get(intent)?.answer) {
      await sendAnswer(to, itemsById.get(intent).answer);
    } else if (intent === MENU) {
      await sendMenu(to, session.greeted ? null : content.greeting(message.name));
    } else {
      // Não entendeu: na primeira vez cumprimenta, depois só avisa e mostra o menu.
      await sendMenu(to, session.greeted ? content.notUnderstood : content.greeting(message.name));
    }

    session.greeted = true;
    session.lastMessageAt = now();
    await sessions.set(to, session);
    logger.info('mensagem respondida', { ...log, intent: intent ?? 'desconhecida', type: message.type });
  }

  return { handleMessage };
}
