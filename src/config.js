// Carrega e valida as variáveis de ambiente.
// Falha cedo (na inicialização) com uma mensagem clara, em vez de quebrar na primeira mensagem recebida.

const REQUIRED = {
  WHATSAPP_TOKEN: 'token de acesso da Graph API (em produção, token permanente de System User)',
  WHATSAPP_PHONE_NUMBER_ID: 'ID do número na Meta (não é o número de telefone)',
  WHATSAPP_VERIFY_TOKEN: 'frase secreta que você inventa para validar o webhook',
  WHATSAPP_APP_SECRET: 'chave secreta do app (Configurações do app > Básico)',
};

const DEFAULT_API_VERSION = 'v26.0';

function toInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function loadConfig(env = process.env) {
  const missing = Object.keys(REQUIRED).filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    const lines = missing.map((key) => `  - ${key}: ${REQUIRED[key]}`).join('\n');
    throw new Error(
      `Variáveis de ambiente obrigatórias ausentes:\n${lines}\n` +
        'Copie .env.example para .env e preencha os valores.',
    );
  }

  const apiVersion = env.GRAPH_API_VERSION?.trim() || DEFAULT_API_VERSION;
  if (!/^v\d+\.\d+$/.test(apiVersion)) {
    throw new Error(`GRAPH_API_VERSION inválida: "${apiVersion}" (formato esperado: v26.0)`);
  }

  return Object.freeze({
    token: env.WHATSAPP_TOKEN.trim(),
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID.trim(),
    verifyToken: env.WHATSAPP_VERIFY_TOKEN.trim(),
    appSecret: env.WHATSAPP_APP_SECRET.trim(),
    apiVersion,
    port: toInt(env.PORT, 3000),
    logLevel: env.LOG_LEVEL?.trim() || 'info',
    // Por quantos minutos o bot fica em silêncio depois que o cliente pede um atendente humano.
    humanHandoffMinutes: toInt(env.HUMAN_HANDOFF_MINUTES, 60),
    // Mensagens mais antigas que isso são ignoradas (ex.: reentregas da Meta após o servidor ficar fora do ar).
    // 0 desativa o filtro.
    messageMaxAgeSeconds: toInt(env.MESSAGE_MAX_AGE_SECONDS, 600),
  });
}
