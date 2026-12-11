// Logger mínimo em JSON (uma linha por evento).

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: Infinity };

function serializeError(err) {
  if (!(err instanceof Error)) return err;
  return {
    name: err.name,
    message: err.message,
    ...(err.code != null && { code: err.code }),
    ...(err.output?.statusCode != null && { statusCode: err.output.statusCode }),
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
