import path from 'node:path';

function toInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function toBool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'sim', 'yes'].includes(String(value).toLowerCase());
}

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const dataDir = path.resolve(env.DATA_DIR || './data');

  return Object.freeze({
    production,
    port: toInt(env.PORT, 3000),
    dataDir,
    dbFile: path.join(dataDir, 'app.db'),
    logLevel: env.LOG_LEVEL || 'info',
    // Cookies só por HTTPS (ligado por padrão em produção)
    secureCookies: toBool(env.SECURE_COOKIES, production),
    // Atrás de proxy da hospedagem (Render, Railway, Nginx...): necessário para pegar o IP real
    trustProxy: toBool(env.TRUST_PROXY, production),
    // Permite que novos clientes se cadastrem sozinhos no site
    allowSignup: toBool(env.ALLOW_SIGNUP, true),
    // Quantos números de WhatsApp um cliente novo pode conectar
    defaultMaxConnections: toInt(env.DEFAULT_MAX_CONNECTIONS, 1),
    // Fuso horário das postagens agendadas
    timezone: env.TIMEZONE || 'America/Sao_Paulo',
    // Intervalo mínimo entre ações enviadas por um mesmo número (anti-banimento)
    sendGapMs: toInt(env.SEND_GAP_MS, 1500),
  });
}
