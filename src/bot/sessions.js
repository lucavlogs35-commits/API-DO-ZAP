import { TtlCache } from '../utils/ttl-cache.js';

// Estado da conversa por cliente, guardado em memória.
// A interface é assíncrona de propósito: para rodar mais de uma instância do servidor,
// troque por uma implementação com Redis (mesmos métodos get/set/delete) sem mexer no bot.
export function createMemorySessionStore({ ttlMs = 24 * 60 * 60 * 1000, maxEntries = 50_000, now } = {}) {
  const cache = new TtlCache({ ttlMs, maxEntries, now });

  return {
    async get(userId) {
      return cache.get(userId) ?? null;
    },
    async set(userId, session) {
      cache.set(userId, session);
    },
    async delete(userId) {
      cache.delete(userId);
    },
  };
}
