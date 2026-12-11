// Detecção de links em mensagens, inclusive sem "http" (ex.: "bit.ly/abc", "site.com.br").

const TLDS = [
  'com', 'net', 'org', 'br', 'io', 'me', 'ly', 'gl', 'gg', 'co', 'info', 'biz', 'xyz', 'app', 'dev', 'site', 'online',
  'store', 'shop', 'link', 'club', 'top', 'live', 'tv', 'us', 'uk', 'pt', 'es', 'fun', 'vip', 'pro', 'click', 'bet',
  'cc', 'ws', 'to', 'tk', 'ml', 'ga', 'cf', 'ai', 'so', 'in', 'eu', 'de', 'fr', 'it', 'ru', 'cn', 'li', 'be', 'is',
  'st', 'sh', 'la', 'lat', 'mx', 'ar', 'cl', 'blog', 'news', 'art', 'page', 'digital', 'space', 'website', 'tech',
  'games', 'win', 'cloud', 'one', 'social', 'bio', 'lol', 'run', 'tiktok', 'gov', 'edu', 'mobi', 'icu', 'cyou',
].join('|');

// (?<![@\w.-]) evita marcar e-mails (fulano@gmail.com) como link
const LINK_RE = new RegExp(
  String.raw`(?:https?:\/\/|www\.)[^\s<>"']+|(?<![@\w.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:${TLDS})\b(?:[\/?#][^\s<>"']*)?`,
  'gi',
);

const WHATSAPP_HOSTS = ['chat.whatsapp.com', 'wa.me', 'whatsapp.com'];

export function extractLinks(text) {
  const links = [];
  for (const match of String(text ?? '').matchAll(LINK_RE)) {
    const url = match[0].replace(/[).,!?;:]+$/, '');
    const host = url
      .replace(/^https?:\/\//i, '')
      .split(/[/?#:]/)[0]
      .toLowerCase()
      .replace(/^www\./, '');
    if (host.includes('.')) links.push({ url, host });
  }
  return links;
}

const matchesDomain = (host, domain) => host === domain || host.endsWith(`.${domain}`);

export function isWhatsAppLink(host) {
  return WHATSAPP_HOSTS.some((d) => matchesDomain(host, d));
}

// Devolve a infração encontrada ou null. mode: off | whatsapp (convites, canais, wa.me) | all
export function checkLinks(text, { antiLink = 'all', allowedDomains = [] } = {}) {
  if (antiLink === 'off') return null;
  const allowed = allowedDomains.map((d) => d.toLowerCase().trim().replace(/^www\./, '')).filter(Boolean);

  for (const { url, host } of extractLinks(text)) {
    if (antiLink === 'whatsapp' && !isWhatsAppLink(host)) continue;
    if (allowed.some((d) => matchesDomain(host, d))) continue;
    return {
      type: 'link',
      reason: isWhatsAppLink(host) ? 'divulgação de grupo/contato do WhatsApp não é permitida' : 'links não são permitidos neste grupo',
      detail: url,
    };
  }
  return null;
}
