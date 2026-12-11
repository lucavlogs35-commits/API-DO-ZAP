import express from 'express';
import { maskPhone } from './utils/logger.js';
import { createKeyedQueue } from './utils/keyed-queue.js';
import { TtlCache } from './utils/ttl-cache.js';
import { parseWebhook } from './whatsapp/parser.js';
import { isValidSignature, safeEqual } from './whatsapp/signature.js';

export function createApp({
  config,
  bot,
  logger,
  // A Meta pode entregar o mesmo evento mais de uma vez: guardamos os ids já processados por 24h.
  dedupe = new TtlCache({ ttlMs: 24 * 60 * 60 * 1000, maxEntries: 50_000 }),
  queue = createKeyedQueue(),
  now = Date.now,
}) {
  const app = express();
  app.disable('x-powered-by');

  // Processamentos em andamento: permite esperar todos terminarem no desligamento (e nos testes).
  const pending = new Set();
  app.locals.drain = () => Promise.allSettled([...pending]);

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));

  // Verificação do webhook: a Meta chama uma vez ao cadastrar a URL no painel.
  app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && typeof token === 'string' && typeof challenge === 'string' && safeEqual(token, config.verifyToken)) {
      logger.info('webhook verificado pela Meta');
      return res.status(200).type('text/plain').send(challenge);
    }
    logger.warn('falha na verificação do webhook (confira WHATSAPP_VERIFY_TOKEN)');
    return res.sendStatus(403);
  });

  // Recebimento de eventos: mensagens dos clientes e status das mensagens enviadas.
  app.post(
    '/webhook',
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf; // corpo bruto, necessário para validar a assinatura
      },
    }),
    (req, res) => {
      if (!isValidSignature(req.rawBody, req.get('x-hub-signature-256'), config.appSecret)) {
        logger.warn('assinatura do webhook inválida; requisição recusada (confira WHATSAPP_APP_SECRET)');
        return res.sendStatus(401);
      }

      // Responde 200 na hora e processa depois: se a resposta demorar, a Meta reenvia o evento.
      res.sendStatus(200);

      const job = processPayload(req.body)
        .catch((err) => logger.error('erro ao processar webhook', { err }))
        .finally(() => pending.delete(job));
      pending.add(job);
    },
  );

  // Erros do parser de JSON (corpo inválido ou grande demais) e quaisquer outros: sem vazar stack trace.
  app.use((err, _req, res, _next) => {
    const status = err.status ?? err.statusCode ?? 500;
    logger[status >= 500 ? 'error' : 'warn']('erro na requisição', { status, err });
    res.sendStatus(status);
  });

  async function processPayload(payload) {
    const { messages, statuses } = parseWebhook(payload);

    for (const st of statuses) {
      const fields = { messageId: st.id, status: st.status, to: maskPhone(st.recipient) };
      if (st.status === 'failed') logger.warn('mensagem não entregue', { ...fields, errors: st.errors });
      else logger.debug('status de mensagem', fields);
    }

    await Promise.all(
      messages.map((msg) => {
        const log = { from: maskPhone(msg.from), messageId: msg.id };

        if (msg.phoneNumberId && msg.phoneNumberId !== config.phoneNumberId) {
          logger.debug('mensagem para outro número da conta; ignorada', log);
          return null;
        }
        if (dedupe.has(msg.id)) {
          logger.debug('mensagem duplicada; ignorada', log);
          return null;
        }
        dedupe.set(msg.id, true);

        const ageSeconds = now() / 1000 - msg.timestamp;
        if (config.messageMaxAgeSeconds > 0 && ageSeconds > config.messageMaxAgeSeconds) {
          logger.info('mensagem antiga ignorada', { ...log, ageSeconds: Math.round(ageSeconds) });
          return null;
        }

        // Mensagens do mesmo cliente são tratadas em ordem; clientes diferentes em paralelo.
        return queue(msg.from, () => bot.handleMessage(msg)).catch((err) =>
          logger.error('erro ao responder mensagem', { ...log, err }),
        );
      }),
    );
  }

  return app;
}
