// Fila por chave: tarefas com a mesma chave rodam em sequência; chaves diferentes rodam em paralelo.
// Usada para processar as mensagens de um mesmo cliente na ordem em que chegaram,
// evitando condição de corrida no estado da conversa (ex.: duas mensagens seguidas).

export function createKeyedQueue() {
  const tails = new Map();

  return function enqueue(key, task) {
    const previous = tails.get(key) ?? Promise.resolve();
    const result = previous.then(task);
    const tail = result.catch(() => {}); // uma falha não trava as próximas tarefas da mesma chave
    tails.set(key, tail);
    tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  };
}
