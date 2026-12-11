import { BufferJSON, initAuthCreds, proto } from 'baileys';
import { transaction } from '../db/database.js';

const CREDS = '__creds__';

// Guarda a sessão do WhatsApp (credenciais e chaves de criptografia) no SQLite, uma por conexão.
// Substitui o useMultiFileAuthState, que a própria Baileys não recomenda para produção.
export function createDbAuthState(db, connectionId) {
  const select = db.prepare('SELECT value FROM wa_auth WHERE connection_id = ? AND type = ? AND id = ?');
  const upsert = db.prepare(
    `INSERT INTO wa_auth (connection_id, type, id, value) VALUES (?, ?, ?, ?)
     ON CONFLICT(connection_id, type, id) DO UPDATE SET value = excluded.value`,
  );
  const remove = db.prepare('DELETE FROM wa_auth WHERE connection_id = ? AND type = ? AND id = ?');
  const removeKeys = db.prepare('DELETE FROM wa_auth WHERE connection_id = ? AND type != ?');
  const removeAll = db.prepare('DELETE FROM wa_auth WHERE connection_id = ?');

  const read = (type, id) => {
    const row = select.get(connectionId, type, id);
    if (!row) return null;
    const value = JSON.parse(row.value, BufferJSON.reviver);
    return type === 'app-state-sync-key' && value ? proto.Message.AppStateSyncKeyData.fromObject(value) : value;
  };

  const creds = read(CREDS, CREDS) ?? initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const out = {};
          for (const id of ids) {
            const value = read(type, id);
            if (value) out[id] = value;
          }
          return out;
        },
        set: async (data) => {
          transaction(db, () => {
            for (const type of Object.keys(data)) {
              for (const [id, value] of Object.entries(data[type] ?? {})) {
                if (value === null || value === undefined) remove.run(connectionId, type, id);
                else upsert.run(connectionId, type, id, JSON.stringify(value, BufferJSON.replacer));
              }
            }
          });
        },
        clear: async () => {
          removeKeys.run(connectionId, CREDS);
        },
      },
    },
    saveCreds: async () => {
      upsert.run(connectionId, CREDS, CREDS, JSON.stringify(creds, BufferJSON.replacer));
    },
    // Apaga a sessão inteira (depois de desconectar, é preciso parear de novo)
    clear: () => removeAll.run(connectionId),
  };
}
