// Cache em memória com expiração (TTL) e limite de tamanho.
// A expiração é preguiçosa (verificada na leitura), então não há timers rodando em segundo plano.
// O limite de entradas evita crescimento infinito de memória: ao estourar, remove as mais antigas.

export class TtlCache {
  #map = new Map();
  #ttlMs;
  #maxEntries;
  #now;

  constructor({ ttlMs, maxEntries = 10_000, now = Date.now } = {}) {
    if (!(ttlMs > 0)) throw new RangeError('ttlMs deve ser maior que zero');
    this.#ttlMs = ttlMs;
    this.#maxEntries = maxEntries;
    this.#now = now;
  }

  #entry(key) {
    const entry = this.#map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.#now()) {
      this.#map.delete(key);
      return undefined;
    }
    return entry;
  }

  get(key) {
    return this.#entry(key)?.value;
  }

  has(key) {
    return this.#entry(key) !== undefined;
  }

  set(key, value, ttlMs = this.#ttlMs) {
    // delete + set move a chave para o fim do Map (ordem de inserção = mais recente por último)
    this.#map.delete(key);
    this.#map.set(key, { value, expiresAt: this.#now() + ttlMs });
    while (this.#map.size > this.#maxEntries) {
      this.#map.delete(this.#map.keys().next().value);
    }
    return this;
  }

  delete(key) {
    return this.#map.delete(key);
  }

  get size() {
    return this.#map.size;
  }
}
