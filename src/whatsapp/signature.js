import crypto from 'node:crypto';

// A Meta assina cada POST do webhook com HMAC-SHA256 do corpo bruto, usando o App Secret,
// e envia no header X-Hub-Signature-256 ("sha256=<hex>").
// Validar isso impede que qualquer pessoa que descubra a URL envie mensagens falsas para o bot.
export function isValidSignature(rawBody, signatureHeader, appSecret) {
  if (!Buffer.isBuffer(rawBody) || typeof signatureHeader !== 'string') return false;
  if (!signatureHeader.startsWith('sha256=')) return false;

  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest();
  const received = Buffer.from(signatureHeader.slice('sha256='.length), 'hex');

  // timingSafeEqual exige tamanhos iguais; hex inválido gera buffer menor e cai aqui
  if (received.length !== expected.length) return false;
  return crypto.timingSafeEqual(expected, received);
}

// Comparação de strings em tempo constante (para o verify token do webhook).
export function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
