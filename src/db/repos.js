import { mergeSettings } from '../moderation/settings.js';
import { transaction } from './database.js';

const parseJson = (value, fallback) => {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

// Acesso aos dados. Todas as consultas usam parâmetros (nunca concatenação), o que impede SQL injection.
export function createRepos(db, { now = Date.now } = {}) {
  const q = (sql) => db.prepare(sql);

  const users = {
    count: () => q('SELECT COUNT(*) AS n FROM users').get().n,
    create({ name, email, passwordHash, isAdmin = false, maxConnections = 1 }) {
      const { lastInsertRowid } = q(
        'INSERT INTO users (name, email, password_hash, is_admin, max_connections, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(name, email, passwordHash, isAdmin ? 1 : 0, maxConnections, now());
      return Number(lastInsertRowid);
    },
    byEmail: (email) => q('SELECT * FROM users WHERE email = ?').get(email) ?? null,
    byId: (id) => q('SELECT * FROM users WHERE id = ?').get(id) ?? null,
    list: () =>
      q(
        `SELECT u.*, (SELECT COUNT(*) FROM connections c WHERE c.user_id = u.id) AS connection_count
         FROM users u ORDER BY u.created_at DESC`,
      ).all(),
    update(id, { active, maxConnections }) {
      q('UPDATE users SET active = ?, max_connections = ? WHERE id = ?').run(active ? 1 : 0, maxConnections, id);
    },
    setPassword: (id, hash) => q('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id),
  };

  const sessions = {
    create: (idHash, userId, expiresAt) =>
      q('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(idHash, userId, expiresAt),
    find: (idHash) =>
      q(
        `SELECT s.id AS session_id, s.expires_at, u.*
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.id = ? AND s.expires_at > ?`,
      ).get(idHash, now()) ?? null,
    delete: (idHash) => q('DELETE FROM sessions WHERE id = ?').run(idHash),
    deleteForUser: (userId) => q('DELETE FROM sessions WHERE user_id = ?').run(userId),
    deleteExpired: () => q('DELETE FROM sessions WHERE expires_at <= ?').run(now()),
  };

  const connections = {
    create(userId, name) {
      const { lastInsertRowid } = q('INSERT INTO connections (user_id, name, created_at) VALUES (?, ?, ?)').run(userId, name, now());
      return Number(lastInsertRowid);
    },
    byId: (id) => q('SELECT * FROM connections WHERE id = ?').get(id) ?? null,
    forUser: (userId) => q('SELECT * FROM connections WHERE user_id = ? ORDER BY created_at').all(userId),
    countForUser: (userId) => q('SELECT COUNT(*) AS n FROM connections WHERE user_id = ?').get(userId).n,
    // Conexões que já foram pareadas (têm credenciais salvas) e cujo dono está ativo: religam ao iniciar o servidor
    paired: () =>
      q(
        `SELECT c.* FROM connections c JOIN users u ON u.id = c.user_id
         WHERE u.active = 1 AND EXISTS (SELECT 1 FROM wa_auth a WHERE a.connection_id = c.id AND a.type = '__creds__')`,
      ).all(),
    setPhone: (id, phone) => q('UPDATE connections SET phone = ? WHERE id = ?').run(phone, id),
    rename: (id, name) => q('UPDATE connections SET name = ? WHERE id = ?').run(name, id),
    delete: (id) => q('DELETE FROM connections WHERE id = ?').run(id),
  };

  const groupRow = (row) => row && { ...row, settings: mergeSettings(parseJson(row.settings, {})) };

  const groups = {
    // Atualiza a lista de grupos após buscar no WhatsApp; grupos que sumiram ficam marcados como ausentes
    sync(connectionId, list) {
      transaction(db, () => {
        q('UPDATE groups SET present = 0 WHERE connection_id = ?').run(connectionId);
        const upsert = q(
          `INSERT INTO groups (connection_id, jid, subject, size, bot_is_admin, present, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?)
           ON CONFLICT(connection_id, jid) DO UPDATE SET
             subject = excluded.subject, size = excluded.size, bot_is_admin = excluded.bot_is_admin,
             present = 1, updated_at = excluded.updated_at`,
        );
        for (const g of list) upsert.run(connectionId, g.jid, g.subject ?? '', g.size ?? 0, g.botIsAdmin ? 1 : 0, now());
      });
    },
    upsertOne(connectionId, g) {
      q(
        `INSERT INTO groups (connection_id, jid, subject, size, bot_is_admin, present, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(connection_id, jid) DO UPDATE SET
           subject = excluded.subject, size = excluded.size, bot_is_admin = excluded.bot_is_admin,
           present = excluded.present, updated_at = excluded.updated_at`,
      ).run(connectionId, g.jid, g.subject ?? '', g.size ?? 0, g.botIsAdmin ? 1 : 0, g.present === false ? 0 : 1, now());
    },
    forConnection: (connectionId) =>
      q('SELECT * FROM groups WHERE connection_id = ? ORDER BY present DESC, subject COLLATE NOCASE').all(connectionId).map(groupRow),
    get: (connectionId, jid) => groupRow(q('SELECT * FROM groups WHERE connection_id = ? AND jid = ?').get(connectionId, jid)) ?? null,
    saveSettings: (connectionId, jid, settings) =>
      q('UPDATE groups SET settings = ?, updated_at = ? WHERE connection_id = ? AND jid = ?').run(JSON.stringify(settings), now(), connectionId, jid),
  };

  const warnings = {
    add(connectionId, groupJid, participant, reason) {
      q('INSERT INTO warnings (connection_id, group_jid, participant, reason, created_at) VALUES (?, ?, ?, ?, ?)').run(
        connectionId, groupJid, participant, reason, now(),
      );
      return q('SELECT COUNT(*) AS n FROM warnings WHERE connection_id = ? AND group_jid = ? AND participant = ?').get(connectionId, groupJid, participant).n;
    },
    clear: (connectionId, groupJid, participant) =>
      q('DELETE FROM warnings WHERE connection_id = ? AND group_jid = ? AND participant = ?').run(connectionId, groupJid, participant),
    summary: (connectionId, groupJid) =>
      q(
        `SELECT participant, COUNT(*) AS total, MAX(created_at) AS last_at FROM warnings
         WHERE connection_id = ? AND group_jid = ? GROUP BY participant ORDER BY total DESC, last_at DESC`,
      ).all(connectionId, groupJid),
  };

  const modLog = {
    add: (connectionId, groupJid, participant, action, reason, excerpt = '') =>
      q('INSERT INTO mod_log (connection_id, group_jid, participant, action, reason, excerpt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        connectionId, groupJid, participant, action, reason, excerpt.slice(0, 120), now(),
      ),
    recent: (connectionId, groupJid, limit = 30) =>
      q('SELECT * FROM mod_log WHERE connection_id = ? AND group_jid = ? ORDER BY created_at DESC LIMIT ?').all(connectionId, groupJid, limit),
    // Guarda só 30 dias de histórico (dados pessoais dos membros: guardar o mínimo necessário)
    prune: (maxAgeMs = 30 * 24 * 60 * 60 * 1000) => q('DELETE FROM mod_log WHERE created_at < ?').run(now() - maxAgeMs),
  };

  const postRow = (row) => row && { ...row, group_jids: parseJson(row.group_jids, []), weekdays: parseJson(row.weekdays, []) };
  const postParams = (p) => [p.title, p.kind, p.body, JSON.stringify(p.groupJids), p.scheduleType, p.runAt ?? null, JSON.stringify(p.weekdays ?? []), p.timeOfDay ?? null, p.active ? 1 : 0];

  const posts = {
    create(connectionId, p) {
      const { lastInsertRowid } = q(
        `INSERT INTO posts (title, kind, body, group_jids, schedule_type, run_at, weekdays, time_of_day, active, connection_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(...postParams(p), connectionId, now());
      return Number(lastInsertRowid);
    },
    // Ao editar o agendamento, zera o controle de "já enviado" para valer o novo horário
    update: (id, p) =>
      q(
        `UPDATE posts SET title = ?, kind = ?, body = ?, group_jids = ?, schedule_type = ?, run_at = ?, weekdays = ?,
         time_of_day = ?, active = ?, last_run_key = NULL WHERE id = ?`,
      ).run(...postParams(p), id),
    get: (connectionId, id) => postRow(q('SELECT * FROM posts WHERE connection_id = ? AND id = ?').get(connectionId, id)) ?? null,
    forConnection: (connectionId) => q('SELECT * FROM posts WHERE connection_id = ? ORDER BY created_at DESC').all(connectionId).map(postRow),
    scheduled: () =>
      q(
        `SELECT p.* FROM posts p JOIN connections c ON c.id = p.connection_id JOIN users u ON u.id = c.user_id
         WHERE p.active = 1 AND p.schedule_type != 'manual' AND u.active = 1`,
      ).all().map(postRow),
    // Marca a execução ANTES de enviar: se o servidor cair no meio, não posta duas vezes
    claimRun(id, runKey) {
      const { changes } = q('UPDATE posts SET last_run_key = ? WHERE id = ? AND (last_run_key IS NULL OR last_run_key != ?)').run(runKey, id, runKey);
      return changes === 1;
    },
    releaseRun: (id, previousKey, error) =>
      q('UPDATE posts SET last_run_key = ?, last_error = ? WHERE id = ?').run(previousKey ?? null, error ?? null, id),
    finishRun: (id, error, deactivate = false) =>
      q(`UPDATE posts SET last_run_at = ?, last_error = ?, active = CASE WHEN ? THEN 0 ELSE active END WHERE id = ?`).run(now(), error ?? null, deactivate ? 1 : 0, id),
    delete: (connectionId, id) => q('DELETE FROM posts WHERE connection_id = ? AND id = ?').run(connectionId, id),
  };

  return { users, sessions, connections, groups, warnings, modLog, posts };
}
