import { renderPost } from './format.js';
import { dueRunKey } from './schedule.js';

// Verifica a cada `intervalMs` se há postagens agendadas para sair e envia pelo número conectado.
export function createScheduler({ repos, manager, logger, timeZone, intervalMs = 20_000, now = Date.now }) {
  let timer = null;
  let running = false;

  async function runPost(post, runKey) {
    // Postagem de "uma vez" é desativada depois de sair no horário (no "Enviar agora" continua agendada)
    // "Reserva" a execução antes de enviar: evita duplicar se outra verificação começar em paralelo
    if (runKey && !repos.posts.claimRun(post.id, runKey)) return;
    try {
      const results = await manager.sendToGroups(post.connection_id, post.group_jids, renderPost(post));
      const failed = results.filter((r) => !r.ok);
      const error = failed.length ? failed.map((r) => `${r.subject || r.jid}: ${r.error}`).join('; ') : null;
      repos.posts.finishRun(post.id, error, runKey === 'once');
      logger.info('postagem enviada', { postId: post.id, groups: results.length, failed: failed.length });
      return results;
    } catch (err) {
      if (err.code === 'OFFLINE' && runKey) {
        // Número desconectado: nada foi enviado. Libera para tentar de novo na próxima verificação
        // (uma postagem "uma vez" sai assim que o WhatsApp reconectar).
        repos.posts.releaseRun(post.id, post.last_run_key, err.message);
        logger.debug('postagem adiada: WhatsApp desconectado', { postId: post.id });
      } else {
        repos.posts.finishRun(post.id, err.message, runKey === 'once');
        logger.warn('falha ao enviar postagem', { postId: post.id, err });
      }
      throw err;
    }
  }

  async function tick() {
    if (running) return; // uma verificação por vez
    running = true;
    try {
      const current = now();
      for (const post of repos.posts.scheduled()) {
        const key = dueRunKey(post, current, timeZone);
        if (key) await runPost(post, key).catch(() => {});
      }
    } finally {
      running = false;
    }
  }

  return {
    start() {
      timer = setInterval(() => tick().catch((err) => logger.error('erro no agendador', { err })), intervalMs);
      timer.unref();
    },
    stop() {
      clearInterval(timer);
    },
    tick,
    // "Enviar agora" no painel
    sendNow: (post) => runPost(post, null),
  };
}
