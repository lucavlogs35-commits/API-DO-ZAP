import makeWASocket, { Browsers, DisconnectReason, isJidGroup, jidDecode, makeCacheableSignalKeyStore } from 'baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { createKeyedQueue, createThrottle } from '../utils/queue.js';
import { createDbAuthState } from './auth-state.js';
import { deletionKey, extractText, isParticipantAdmin } from './message-utils.js';

const GROUP_META_TTL_MS = 5 * 60 * 1000;
const MAX_MESSAGE_AGE_S = 5 * 60; // ao reconectar chegam mensagens atrasadas: não moderar o passado

// Estados exibidos no painel:
// disconnected | connecting | qr | open | reconnecting | qr_expired | logged_out | conflict | banned
export function createConnectionManager({
  db,
  repos,
  moderator,
  logger,
  sendGapMs = 1500,
  baileysLogLevel = 'silent',
  makeSocket = makeWASocket,
}) {
  const baileysLogger = pino({ level: baileysLogLevel });
  const sessions = new Map();

  function session(id) {
    let s = sessions.get(id);
    if (!s) {
      s = {
        id,
        status: 'disconnected',
        qrDataUrl: null,
        pairingPhone: null,
        pairingCode: null,
        lastError: null,
        sock: null,
        auth: null,
        stopped: false,
        attempts: 0,
        reconnectTimer: null,
        groupMeta: new Map(), // jid -> { meta, at }
        throttle: createThrottle({ gapMs: sendGapMs }),
        queue: createKeyedQueue(),
      };
      sessions.set(id, s);
    }
    return s;
  }

  const log = (s) => ({ connectionId: s.id });

  function state(id) {
    const s = sessions.get(id);
    if (!s) return { status: 'disconnected', qr: null, pairingCode: null, lastError: null };
    return { status: s.status, qr: s.qrDataUrl, pairingCode: s.pairingCode, lastError: s.lastError };
  }

  // ---------- conexão ----------

  function openSocket(s) {
    clearTimeout(s.reconnectTimer);
    s.stopped = false;
    s.sawQr = false;
    s.status = 'connecting';

    const auth = createDbAuthState(db, s.id);
    const sock = makeSocket({
      auth: { creds: auth.state.creds, keys: makeCacheableSignalKeyStore(auth.state.keys, baileysLogger) },
      logger: baileysLogger,
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false, // não aparece "online" o tempo todo; o celular continua recebendo notificações
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      generateHighQualityLinkPreview: false,
      cachedGroupMetadata: async (jid) => s.groupMeta.get(jid)?.meta,
      getMessage: async () => undefined,
    });
    s.sock = sock;
    s.auth = auth;

    // Eventos de um socket antigo (substituído numa reconexão) são ignorados
    const current = () => s.sock === sock;
    const guard = (fn) => (arg) => {
      if (!current()) return;
      Promise.resolve(fn(arg)).catch((err) => logger.error('erro ao tratar evento do WhatsApp', { ...log(s), err }));
    };

    sock.ev.on('creds.update', () => auth.saveCreds().catch((err) => logger.error('falha ao salvar sessão', { ...log(s), err })));
    sock.ev.on('connection.update', guard((u) => onConnectionUpdate(s, sock, u)));
    sock.ev.on('messages.upsert', guard((u) => onMessages(s, sock, u)));
    sock.ev.on('groups.upsert', guard((list) => Promise.all(list.map((m) => refreshGroup(s, sock, m.id)))));
    sock.ev.on('groups.update', guard((list) => Promise.all(list.map((u) => refreshGroup(s, sock, u.id)))));
    sock.ev.on('group-participants.update', guard((u) => refreshGroup(s, sock, u.id)));
  }

  async function requestPairing(s) {
    try {
      const code = await s.sock.requestPairingCode(s.pairingPhone);
      s.pairingCode = code?.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
      s.lastError = null;
    } catch (err) {
      s.pairingPhone = null;
      s.lastError = 'Não foi possível gerar o código. Confira o número (com DDI e DDD) e tente de novo.';
      logger.warn('falha ao gerar código de pareamento', { ...log(s), err });
    }
  }

  async function onConnectionUpdate(s, sock, { connection, lastDisconnect, qr }) {
    if (qr) {
      s.sawQr = true;
      s.status = 'qr';
      s.qrDataUrl = await QRCode.toDataURL(qr, { margin: 1, width: 300 });
      if (s.pairingPhone && !s.pairingCode) await requestPairing(s);
    }

    if (connection === 'open') {
      Object.assign(s, { status: 'open', attempts: 0, qrDataUrl: null, pairingPhone: null, pairingCode: null, lastError: null });
      repos.connections.setPhone(s.id, jidDecode(sock.user?.id)?.user ?? null);
      logger.info('WhatsApp conectado', log(s));
      await syncGroups(s.id).catch((err) => logger.warn('falha ao buscar grupos', { ...log(s), err }));
      return;
    }

    if (connection !== 'close') return;

    const code = lastDisconnect?.error?.output?.statusCode;
    s.qrDataUrl = null;
    logger.info('conexão do WhatsApp fechada', { ...log(s), code });

    if (s.stopped) {
      s.status = 'disconnected';
      return;
    }
    if (code === DisconnectReason.loggedOut) {
      s.auth.clear();
      repos.connections.setPhone(s.id, null);
      Object.assign(s, { status: 'logged_out', lastError: 'O aparelho foi desconectado pelo celular. Conecte de novo.' });
      return;
    }
    if (code === DisconnectReason.forbidden) {
      Object.assign(s, { status: 'banned', lastError: 'O WhatsApp recusou a conexão deste número (possível bloqueio).' });
      return;
    }
    if (code === DisconnectReason.connectionReplaced) {
      Object.assign(s, { status: 'conflict', lastError: 'Esta sessão foi aberta em outro servidor. Só pode rodar em um lugar.' });
      return;
    }

    const loggedIn = Boolean(s.auth.state.creds.me?.id);
    if (!loggedIn && code !== DisconnectReason.restartRequired) {
      // Ainda não pareado: ou os códigos expiraram sem ninguém conectar, ou nem deu para falar com o WhatsApp.
      // Nos dois casos espera o cliente tentar de novo pelo painel (não fica gerando QR para sempre).
      Object.assign(s, {
        status: s.sawQr ? 'qr_expired' : 'disconnected',
        lastError: s.sawQr ? null : 'Não foi possível falar com o WhatsApp. Verifique a internet do servidor e tente de novo.',
        pairingPhone: null,
        pairingCode: null,
      });
      return;
    }

    // Queda de rede ou reinício pedido pelo WhatsApp: reconecta com espera crescente (até 1 min)
    const delay = code === DisconnectReason.restartRequired ? 0 : Math.min(60_000, 2_000 * 2 ** s.attempts);
    s.attempts += 1;
    s.status = 'reconnecting';
    s.reconnectTimer = setTimeout(() => openSocket(s), delay);
  }

  // ---------- grupos ----------

  async function groupMetadata(s, sock, jid, { fresh = false } = {}) {
    const cached = s.groupMeta.get(jid);
    if (!fresh && cached && Date.now() - cached.at < GROUP_META_TTL_MS) return cached.meta;
    const meta = await sock.groupMetadata(jid);
    s.groupMeta.set(jid, { meta, at: Date.now() });
    return meta;
  }

  const botIds = (sock) => [sock.user?.id, sock.user?.lid];

  function toGroupRow(sock, meta) {
    return {
      jid: meta.id,
      subject: meta.subject,
      size: meta.size ?? meta.participants?.length ?? 0,
      botIsAdmin: isParticipantAdmin(meta, botIds(sock)),
    };
  }

  async function refreshGroup(s, sock, jid) {
    if (!jid) return;
    try {
      const meta = await groupMetadata(s, sock, jid, { fresh: true });
      repos.groups.upsertOne(s.id, toGroupRow(sock, meta));
    } catch (err) {
      // Bot removido do grupo: o WhatsApp nega acesso aos dados
      s.groupMeta.delete(jid);
      const existing = repos.groups.get(s.id, jid);
      if (existing) repos.groups.upsertOne(s.id, { jid, subject: existing.subject, size: existing.size, botIsAdmin: false, present: false });
      logger.debug('grupo indisponível', { ...log(s), jid, err });
    }
  }

  async function syncGroups(id) {
    const s = sessions.get(id);
    if (!s?.sock || s.status !== 'open') throw new Error('Conecte o WhatsApp antes de atualizar os grupos.');
    const all = Object.values(await s.sock.groupFetchAllParticipating());
    for (const meta of all) s.groupMeta.set(meta.id, { meta, at: Date.now() });
    repos.groups.sync(id, all.map((meta) => toGroupRow(s.sock, meta)));
    return all.length;
  }

  // ---------- moderação ----------

  function onMessages(s, sock, { messages, type }) {
    if (type !== 'notify') return;
    for (const msg of messages) {
      const jid = msg.key?.remoteJid;
      if (!jid || !isJidGroup(jid) || msg.key.fromMe || !msg.message || !msg.key.participant) continue;
      if (Date.now() / 1000 - Number(msg.messageTimestamp ?? 0) > MAX_MESSAGE_AGE_S) continue;

      const group = repos.groups.get(s.id, jid);
      if (!group?.settings.enabled) continue;

      // Mensagens do mesmo grupo em ordem: a contagem de advertências fica correta mesmo em rajadas de spam
      s.queue(jid, () => moderate(s, sock, msg, group.settings)).catch((err) =>
        logger.error('erro ao moderar mensagem', { ...log(s), jid, err }),
      );
    }
  }

  async function moderate(s, sock, msg, settings) {
    const jid = msg.key.remoteJid;
    const participant = msg.key.participant;
    const meta = await groupMetadata(s, sock, jid);

    await moderator.handle(
      {
        connectionId: s.id,
        groupJid: jid,
        participant,
        mention: `@${jidDecode(participant)?.user ?? ''}`,
        text: extractText(msg.message),
        senderIsAdmin: isParticipantAdmin(meta, [msg.key.participant, msg.key.participantAlt]),
        botIsAdmin: isParticipantAdmin(meta, botIds(sock)),
        deleteMessage: () => s.throttle(() => sock.sendMessage(jid, { delete: deletionKey(msg) })),
        sendText: (text, mentions) => s.throttle(() => sock.sendMessage(jid, { text, mentions })),
        removeParticipant: () => s.throttle(() => sock.groupParticipantsUpdate(jid, [participant], 'remove')),
      },
      settings,
    );
  }

  // ---------- postagens ----------

  async function sendToGroups(id, jids, content) {
    const s = sessions.get(id);
    if (!s?.sock || s.status !== 'open') {
      throw Object.assign(new Error('O WhatsApp desta conexão está desconectado.'), { code: 'OFFLINE' });
    }
    const results = [];
    for (const jid of jids) {
      const subject = s.groupMeta.get(jid)?.meta?.subject ?? repos.groups.get(id, jid)?.subject ?? jid;
      try {
        await s.throttle(() => s.sock.sendMessage(jid, content));
        results.push({ jid, subject, ok: true });
      } catch (err) {
        results.push({ jid, subject, ok: false, error: err.message });
      }
    }
    return results;
  }

  // ---------- controle pelo painel ----------

  return {
    state,
    syncGroups,
    sendToGroups,

    // Inicia a conexão. Com pairingPhone, gera um código de 8 dígitos em vez de depender do QR code
    // (essencial para quem está no celular e não tem como escanear a própria tela).
    async start(id, { pairingPhone } = {}) {
      const s = session(id);
      if (pairingPhone) {
        s.pairingPhone = String(pairingPhone).replace(/\D/g, '');
        s.pairingCode = null;
      }
      if (s.sock && ['connecting', 'qr', 'open', 'reconnecting'].includes(s.status)) {
        if (pairingPhone && s.status === 'qr') await requestPairing(s);
        return state(id);
      }
      s.lastError = null;
      openSocket(s);
      return state(id);
    },

    // Para a conexão sem apagar a sessão (ex.: cliente bloqueado por falta de pagamento)
    async stop(id) {
      const s = sessions.get(id);
      if (!s) return;
      s.stopped = true;
      clearTimeout(s.reconnectTimer);
      await s.sock?.end(undefined).catch(() => {});
      s.status = 'disconnected';
    },

    // Desconecta o aparelho no WhatsApp e apaga a sessão salva
    async logout(id) {
      const s = sessions.get(id);
      if (s) {
        s.stopped = true;
        clearTimeout(s.reconnectTimer);
        if (s.status === 'open') await s.sock.logout().catch(() => {});
        else await s.sock?.end(undefined).catch(() => {});
        Object.assign(s, { status: 'disconnected', qrDataUrl: null, pairingCode: null, pairingPhone: null });
      }
      createDbAuthState(db, id).clear();
      repos.connections.setPhone(id, null);
    },

    async remove(id) {
      await this.logout(id);
      sessions.delete(id);
    },

    // Religa todas as conexões já pareadas (ao subir o servidor)
    startAll() {
      for (const c of repos.connections.paired()) this.start(c.id).catch((err) => logger.error('falha ao iniciar conexão', { connectionId: c.id, err }));
    },

    async stopAll() {
      await Promise.all([...sessions.keys()].map((id) => this.stop(id)));
    },
  };
}
