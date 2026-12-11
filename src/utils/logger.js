// Logger mínimo em JSON (uma linha por evento), fácil de ler em qualquer plataforma de hospedagem.

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: Infinity };

function serializeError(err) {
  if (!(err instanceof Error)) return err;
  return {
    name: err.name,
    message: err.message,
    ...(err.code != null && { code: err.code }),
    ...(err.status != null && { status: err.status }),
    ...(err.hint && { hint: err.hint }),
    stack: err.stack,
  };
}

export function createLogger(level = 'info', sink = console) {
  const min = LEVELS[level] ?? LEVELS.info;

  const write = (lvl) => (msg, fields = {}) => {
    if (LEVELS[lvl] < min) return;
    const { err, ...rest } = fields;
    const line = JSON.stringify({
      time: new Date().toISOString(),
      level: lvl,
      msg,
      ...rest,
      ...(err && { err: serializeError(err) }),
    });
    (lvl === 'warn' || lvl === 'error' ? sink.error : sink.log)(line);
  };

  return { debug: write('debug'), info: write('info'), warn: write('warn'), error: write('error') };
}

// Mascara o telefone nos logs (LGPD): 5511987654321 -> 5511****21
export function maskPhone(phone) {
  const s = String(phone ?? '');
  if (s.length <= 6) return '***';
  return `${s.slice(0, 4)}****${s.slice(-2)}`;
}
