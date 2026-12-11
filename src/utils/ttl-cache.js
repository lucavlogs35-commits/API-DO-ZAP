// Cache em memória com expiração (TTL) e limite de tamanho. Expiração preguiçosa, sem timers.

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

  get(key) {
    const entry = this.#map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.#now()) {
      this.#map.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key, value, ttlMs = this.#ttlMs) {
    this.#map.delete(key);
    this.#map.set(key, { value, expiresAt: this.#now() + ttlMs });
    while (this.#map.size > this.#maxEntries) this.#map.delete(this.#map.keys().next().value);
    return this;
  }

  delete(key) {
    return this.#map.delete(key);
  }
}
