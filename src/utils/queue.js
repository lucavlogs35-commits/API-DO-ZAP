// Fila por chave: tarefas com a mesma chave rodam em sequência; chaves diferentes em paralelo.
// Usada para moderar as mensagens de um mesmo grupo em ordem (contagem de advertências correta).
export function createKeyedQueue() {
  const tails = new Map();

  return function enqueue(key, task) {
    const previous = tails.get(key) ?? Promise.resolve();
    const result = previous.then(task);
    const tail = result.catch(() => {});
    tails.set(key, tail);
    tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  };
}

// Executa tarefas uma de cada vez, com um intervalo mínimo (mais um atraso aleatório) entre elas.
// Enviar ações em rajada é um dos principais gatilhos de banimento em conexões não oficiais.
export function createThrottle({ gapMs, jitterMs = 500, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let chain = Promise.resolve();
  let lastRun = 0;

  return function throttle(task) {
    const result = chain.then(async () => {
      const wait = lastRun + gapMs + Math.random() * jitterMs - Date.now();
      if (wait > 0) await sleep(wait);
      try {
        return await task();
      } finally {
        lastRun = Date.now();
      }
    });
    chain = result.catch(() => {});
    return result;
  };
}
